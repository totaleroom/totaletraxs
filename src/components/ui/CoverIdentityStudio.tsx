import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { Droplets, Eraser, ImagePlus, RotateCcw, Trash2, Upload } from 'lucide-react';
import { AppLanguage } from '../../types/project';

interface InkPoint {
  x: number; // 0..CANVAS_W
  y: number; // 0..CANVAS_H
  r: number;
}

interface InkStroke {
  color: string;
  size: number;
  points: InkPoint[];
}

export interface CoverIdentityStudioHandle {
  /** Returns uploaded image dataUrl, rendered liquid-ink WebP/PNG dataUrl (if drawn), or existing initialUrl */
  exportCoverDataUrl: () => string;
  hasCustomArtwork: () => boolean;
}

interface CoverIdentityStudioProps {
  initialCoverUrl?: string;
  lang?: AppLanguage;
  onCoverChange?: (coverUrl: string) => void;
  /** Optional compact height override for smaller containers */
  canvasHeightClass?: string;
}

const CANVAS_W = 800;
const CANVAS_H = 420;
const PIXEL_COUNT = CANVAS_W * CANVAS_H;

/**
 * Number of evenly-spaced stroke steps before a single continuous stroke
 * looping back on itself counts as a fresh overlapping ink pass (enabling
 * self-crossing stipple bleed while keeping single lines cleanly solid).
 */
const SELF_CROSS_GAP = 14;
const STROKE_INDEX_STRIDE = 1000;

const INK_SWATCHES_LIGHT = [
  { hex: '#9E1437', label: 'Crimson Ink' },
  { hex: '#141312', label: 'Sumi Black' },
  { hex: '#C82829', label: 'Vermilion' },
  { hex: '#1D4ED8', label: 'Cobalt' },
  { hex: '#15803D', label: 'Pine' },
  { hex: '#7E22CE', label: 'Plum' },
];

const INK_SWATCHES_DARK = [
  { hex: '#F43F5E', label: 'Crimson' },
  { hex: '#F3EFE6', label: 'Chalk' },
  { hex: '#60A5FA', label: 'Sky' },
  { hex: '#34D399', label: 'Jade' },
  { hex: '#FBBF24', label: 'Amber' },
  { hex: '#C084FC', label: 'Orchid' },
];

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return [r || 0, g || 0, b || 0];
  }
  const num = parseInt(clean.slice(0, 6), 16);
  if (Number.isNaN(num)) return [20, 19, 18];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function readIsDarkTheme(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.classList.contains('dark');
}

function getThemeCanvasBase(isDark: boolean): {
  bg: string;
  bgRgb: [number, number, number];
  dotColor: string;
} {
  return isDark
    ? { bg: '#161514', bgRgb: [22, 21, 20], dotColor: 'rgba(255,255,255,0.055)' }
    : { bg: '#F7F5F0', bgRgb: [247, 245, 240], dotColor: 'rgba(20,19,18,0.065)' };
}

/**
 * Deterministic spatial stipple noise combining Interleaved Gradient Noise
 * with a fine integer hash to produce crisp, flicker-free risograph/ink dots.
 */
function stippleThreshold(x: number, y: number): number {
  const ign = (52.9829189 * (((0.06711056 * x + 0.00583715 * y) % 1 + 1) % 1)) % 1;
  let h = (x * 374761393 + y * 668265263) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  const white = ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  return ign * 0.52 + white * 0.48;
}

/** Subtle deterministic low-frequency paper-fiber wobble for organic capillary rims */
function paperGrain(x: number, y: number): number {
  const sx = x * 0.095;
  const sy = y * 0.095;
  return (Math.sin(sx * 1.7 + Math.cos(sy * 1.3)) + Math.cos(sy * 1.9 - Math.sin(sx * 1.1))) * 0.022;
}

async function compressImageFileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('error', () => reject(new Error('Failed to read image file')));
    reader.addEventListener('load', () => {
      const src = String(reader.result || '');
      const img = new Image();
      img.addEventListener('error', () => reject(new Error('Invalid image file')));
      img.addEventListener('load', () => {
        const maxW = 1280;
        const maxH = 720;
        let w = img.naturalWidth || maxW;
        let h = img.naturalHeight || maxH;
        const ratio = Math.min(1, maxW / w, maxH / h);
        w = Math.max(1, Math.round(w * ratio));
        h = Math.max(1, Math.round(h * ratio));
        const off = document.createElement('canvas');
        off.width = w;
        off.height = h;
        const ctx = off.getContext('2d');
        if (!ctx) {
          resolve(src);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const webp = off.toDataURL('image/webp', 0.86);
        if (webp.startsWith('data:image/webp')) {
          resolve(webp);
        } else {
          resolve(off.toDataURL('image/jpeg', 0.86));
        }
      });
      img.src = src;
    });
    reader.readAsDataURL(file);
  });
}

interface FieldBuffers {
  totalField: Float32Array;
  passPeak: Float32Array;
  passLastIdx: Int32Array;
  colorR: Float32Array;
  colorG: Float32Array;
  colorB: Float32Array;
}

function createFieldBuffers(): FieldBuffers {
  const passLastIdx = new Int32Array(PIXEL_COUNT);
  passLastIdx.fill(-1);
  return {
    totalField: new Float32Array(PIXEL_COUNT),
    passPeak: new Float32Array(PIXEL_COUNT),
    passLastIdx,
    colorR: new Float32Array(PIXEL_COUNT),
    colorG: new Float32Array(PIXEL_COUNT),
    colorB: new Float32Array(PIXEL_COUNT),
  };
}

export const CoverIdentityStudio = forwardRef<CoverIdentityStudioHandle, CoverIdentityStudioProps>(
  (
    {
      initialCoverUrl = '',
      lang = 'en',
      onCoverChange,
      canvasHeightClass = 'h-[260px] sm:h-[310px]',
    },
    ref
  ) => {
    const [isDark, setIsDark] = useState<boolean>(() => readIsDarkTheme());
    const [uploadedUrl, setUploadedUrl] = useState<string>(initialCoverUrl);
    const [brushSize, setBrushSize] = useState<number>(20);
    const [inkColor, setInkColor] = useState<string>(() =>
      readIsDarkTheme() ? '#F43F5E' : '#9E1437'
    );
    const [strokeCount, setStrokeCount] = useState<number>(0);
    const [isDragOverFile, setIsDragOverFile] = useState<boolean>(false);
    const [uploadError, setUploadError] = useState<string | null>(null);
    const [cursorPos, setCursorPos] = useState<{
      x: number;
      y: number;
      diameter: number;
    } | null>(null);

    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const buffersRef = useRef<FieldBuffers | null>(null);
    const strokesRef = useRef<InkStroke[]>([]);
    const activeStrokeRef = useRef<InkStroke | null>(null);
    const lastPtRef = useRef<{ x: number; y: number; t: number } | null>(null);
    const fileInputRef = useRef<HTMLInputElement | null>(null);
    const rafPendingRef = useRef<number | null>(null);

    // Sync canvas base color automatically with Light / Dark theme changes
    useEffect(() => {
      if (typeof document === 'undefined') return;
      const root = document.documentElement;
      const sync = () => {
        const nextDark = root.classList.contains('dark');
        setIsDark((prev) => {
          if (prev !== nextDark) {
            setInkColor((cur) => {
              const lower = cur.toLowerCase();
              if (nextDark && lower === '#141312') return '#F3EFE6';
              if (!nextDark && lower === '#f3efe6') return '#141312';
              if (nextDark && lower === '#9e1437') return '#F43F5E';
              if (!nextDark && lower === '#f43f5e') return '#9E1437';
              return cur;
            });
          }
          return nextDark;
        });
      };
      sync();
      const observer = new MutationObserver(sync);
      observer.observe(root, { attributes: true, attributeFilter: ['class'] });
      return () => observer.disconnect();
    }, []);

    /**
     * Stipple-Bleed Liquid Ink Engine:
     * - Accumulates a continuous scalar ink potential field F(x, y) per stroke pass.
     * - Single stroke peaks at F = 1.0 -> solid saturated ink core with delicate stippled rim.
     * - When 2+ strokes touch/cross (or a single stroke loops over itself), F sums > 1.08:
     *   - Outer capillary fillet widens into an organic liquid meniscus (0.58 <= F <= 1.06).
     *   - Overlap interior (F > 1.06) erodes into airy non-solid stipple dot grain revealing
     *     the theme paper beneath, matching hand-inked stipple-bleed physics.
     */
    const renderLiquidInk = useCallback(
      (targetCanvas?: HTMLCanvasElement | null, includeGuideGrid = true) => {
        const display = targetCanvas || canvasRef.current;
        if (!display) return;
        const ctx = display.getContext('2d');
        if (!ctx) return;

        const { bg, bgRgb, dotColor } = getThemeCanvasBase(isDark);
        ctx.save();
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, display.width, display.height);

        if (includeGuideGrid) {
          ctx.fillStyle = dotColor;
          const step = 20;
          for (let y = step; y < display.height; y += step) {
            for (let x = step; x < display.width; x += step) {
              ctx.fillRect(x, y, 1.5, 1.5);
            }
          }
        }

        const allStrokes: InkStroke[] = activeStrokeRef.current
          ? [...strokesRef.current, activeStrokeRef.current]
          : strokesRef.current;

        if (allStrokes.length === 0) {
          ctx.restore();
          return;
        }

        if (!buffersRef.current) {
          buffersRef.current = createFieldBuffers();
        }
        const { totalField, passPeak, passLastIdx, colorR, colorG, colorB } = buffersRef.current;
        totalField.fill(0);
        passPeak.fill(0);
        passLastIdx.fill(-1);
        colorR.fill(0);
        colorG.fill(0);
        colorB.fill(0);

        let dirtyMinX = CANVAS_W;
        let dirtyMinY = CANVAS_H;
        let dirtyMaxX = 0;
        let dirtyMaxY = 0;

        let globalIdx = 0;

        for (let s = 0; s < allStrokes.length; s++) {
          const stroke = allStrokes[s];
          const [cr, cg, cb] = hexToRgb(stroke.color);
          const pts = stroke.points;

          // Jump global index between distinct strokes so crossing strokes always sum cleanly
          globalIdx += STROKE_INDEX_STRIDE;

          for (let i = 0; i < pts.length; i++) {
            const p = pts[i];
            globalIdx += 1;

            const coreR = Math.max(2.6, p.r);
            const innerFlat = coreR * 0.56;
            const outerR = coreR * 2.18;
            const outerRSq = outerR * outerR;
            const invFalloff = 1 / Math.max(0.001, outerR - innerFlat);

            const x0 = Math.max(0, Math.floor(p.x - outerR));
            const x1 = Math.min(CANVAS_W - 1, Math.ceil(p.x + outerR));
            const y0 = Math.max(0, Math.floor(p.y - outerR));
            const y1 = Math.min(CANVAS_H - 1, Math.ceil(p.y + outerR));

            if (x0 < dirtyMinX) dirtyMinX = x0;
            if (y0 < dirtyMinY) dirtyMinY = y0;
            if (x1 > dirtyMaxX) dirtyMaxX = x1;
            if (y1 > dirtyMaxY) dirtyMaxY = y1;

            for (let y = y0; y <= y1; y++) {
              const dy = y - p.y;
              const dySq = dy * dy;
              const rowOffset = y * CANVAS_W;

              for (let x = x0; x <= x1; x++) {
                const dx = x - p.x;
                const dSq = dx * dx + dySq;
                if (dSq >= outerRSq) continue;

                let v: number;
                if (dSq <= innerFlat * innerFlat) {
                  v = 1.0;
                } else {
                  const d = Math.sqrt(dSq);
                  const u = (d - innerFlat) * invFalloff; // 0..1
                  const k = 1 - u;
                  // Smooth organic capillary kernel
                  v = k * k * (1 + 0.55 * u);
                }

                const pix = rowOffset + x;
                const prevIdx = passLastIdx[pix];

                if (prevIdx === -1) {
                  totalField[pix] = v;
                  passPeak[pix] = v;
                  passLastIdx[pix] = globalIdx;
                  colorR[pix] = cr * v;
                  colorG[pix] = cg * v;
                  colorB[pix] = cb * v;
                } else if (globalIdx - prevIdx > SELF_CROSS_GAP) {
                  // Distinct stroke or self-crossing loop: sum potential to trigger bleed & stipple erosion
                  totalField[pix] += v;
                  passPeak[pix] = v;
                  passLastIdx[pix] = globalIdx;
                  colorR[pix] += cr * v;
                  colorG[pix] += cg * v;
                  colorB[pix] += cb * v;
                } else {
                  // Same continuous stroke ribbon: max-combine so single lines stay cleanly solid
                  const curPeak = passPeak[pix];
                  if (v > curPeak) {
                    const delta = v - curPeak;
                    totalField[pix] += delta;
                    passPeak[pix] = v;
                    colorR[pix] += cr * delta;
                    colorG[pix] += cg * delta;
                    colorB[pix] += cb * delta;
                  }
                  if (v > 0.14) {
                    passLastIdx[pix] = globalIdx;
                  }
                }
              }
            }
          }
        }

        if (dirtyMaxX < dirtyMinX || dirtyMaxY < dirtyMinY) {
          ctx.restore();
          return;
        }

        const bw = dirtyMaxX - dirtyMinX + 1;
        const bh = dirtyMaxY - dirtyMinY + 1;
        const imgData = ctx.getImageData(dirtyMinX, dirtyMinY, bw, bh);
        const data = imgData.data;
        const [bgR, bgG, bgB] = bgRgb;

        // Transfer scalar field F(x, y) into tactile stipple-bleed ink pixels
        for (let ly = 0; ly < bh; ly++) {
          const y = dirtyMinY + ly;
          const fieldRow = y * CANVAS_W;
          const imgRow = ly * bw;

          for (let lx = 0; lx < bw; lx++) {
            const x = dirtyMinX + lx;
            const pix = fieldRow + x;
            const rawF = totalField[pix];
            if (rawF <= 0.12) continue;

            const f = rawF + paperGrain(x, y);
            if (f <= 0.13) continue;

            let coverage: number;
            if (f < 0.62) {
              // Outer capillary stipple edge & widened webbing between nearby strokes
              const t = (f - 0.13) / (0.62 - 0.13);
              coverage = t * t * (3 - 2 * t);
            } else if (f <= 1.07) {
              // Solid single-stroke ink core & outer bleed meniscus
              coverage = 1.0;
            } else {
              // Overlapping / touching lines (F > 1.07):
              // Widened bleed interior dissolves into airy non-solid stipple dot grain
              const excess = Math.min(1.0, (f - 1.07) / 0.72);
              const eased = Math.pow(excess, 0.72);
              coverage = Math.max(0.14, 0.96 - eased * 0.8);
            }

            const noise = stippleThreshold(x, y);
            if (noise >= coverage) continue;

            // Crisp printmaking dot with subtle anti-aliased tip
            const edgeDiff = coverage - noise;
            const alpha = edgeDiff >= 0.055 ? 1 : edgeDiff / 0.055;

            const invF = 1 / rawF;
            const inkR = colorR[pix] * invF;
            const inkG = colorG[pix] * invF;
            const inkB = colorB[pix] * invF;

            const idx = (imgRow + lx) * 4;
            if (alpha >= 0.99) {
              data[idx] = Math.round(inkR);
              data[idx + 1] = Math.round(inkG);
              data[idx + 2] = Math.round(inkB);
              data[idx + 3] = 255;
            } else {
              // Blend directly onto existing paper/grid pixel for crisp anti-aliased grain
              const curR = data[idx] || bgR;
              const curG = data[idx + 1] || bgG;
              const curB = data[idx + 2] || bgB;
              data[idx] = Math.round(curR + (inkR - curR) * alpha);
              data[idx + 1] = Math.round(curG + (inkG - curG) * alpha);
              data[idx + 2] = Math.round(curB + (inkB - curB) * alpha);
              data[idx + 3] = 255;
            }
          }
        }

        ctx.putImageData(imgData, dirtyMinX, dirtyMinY);
        ctx.restore();
      },
      [isDark]
    );

    const scheduleRender = useCallback(() => {
      if (rafPendingRef.current !== null) return;
      rafPendingRef.current = window.requestAnimationFrame(() => {
        rafPendingRef.current = null;
        renderLiquidInk(canvasRef.current, true);
      });
    }, [renderLiquidInk]);

    useEffect(() => {
      if (!uploadedUrl) {
        renderLiquidInk(canvasRef.current, true);
      }
    }, [isDark, uploadedUrl, strokeCount, renderLiquidInk]);

    useEffect(() => {
      return () => {
        if (rafPendingRef.current !== null) {
          window.cancelAnimationFrame(rafPendingRef.current);
        }
      };
    }, []);

    const exportCanvasDataUrl = useCallback((): string => {
      if (uploadedUrl) return uploadedUrl;
      if (strokesRef.current.length === 0) return '';
      const exportCanvas = document.createElement('canvas');
      exportCanvas.width = CANVAS_W;
      exportCanvas.height = CANVAS_H;
      renderLiquidInk(exportCanvas, false);
      const webp = exportCanvas.toDataURL('image/webp', 0.92);
      return webp.startsWith('data:image/webp')
        ? webp
        : exportCanvas.toDataURL('image/png');
    }, [uploadedUrl, renderLiquidInk]);

    useImperativeHandle(
      ref,
      () => ({
        exportCoverDataUrl: exportCanvasDataUrl,
        hasCustomArtwork: () => Boolean(uploadedUrl) || strokesRef.current.length > 0,
      }),
      [exportCanvasDataUrl, uploadedUrl]
    );

    const getCanvasCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      if (!canvas) return { x: 0, y: 0, displayScale: 1, localX: 0, localY: 0 };
      const rect = canvas.getBoundingClientRect();
      const localX = e.clientX - rect.left;
      const localY = e.clientY - rect.top;
      const displayScale = rect.width / CANVAS_W;
      return {
        x: (localX / Math.max(1, rect.width)) * CANVAS_W,
        y: (localY / Math.max(1, rect.height)) * CANVAS_H,
        displayScale,
        localX,
        localY,
      };
    };

    const updateReticle = (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (e.pointerType === 'touch') {
        setCursorPos(null);
        return;
      }
      const { localX, localY, displayScale } = getCanvasCoords(e);
      setCursorPos({
        x: localX,
        y: localY,
        diameter: Math.max(12, brushSize * 1.15 * displayScale),
      });
    };

    const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      updateReticle(e);
      const { x, y } = getCanvasCoords(e);
      const initialRadius = brushSize * 0.56;
      const stroke: InkStroke = {
        color: inkColor,
        size: brushSize,
        points: [{ x, y, r: initialRadius }],
      };
      activeStrokeRef.current = stroke;
      lastPtRef.current = { x, y, t: performance.now() };
      scheduleRender();
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
      updateReticle(e);
      const active = activeStrokeRef.current;
      const last = lastPtRef.current;
      if (!active || !last) return;

      const { x, y } = getCanvasCoords(e);
      const now = performance.now();
      const dx = x - last.x;
      const dy = y - last.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 1.8) return;

      const dt = Math.max(1, now - last.t);
      const speed = dist / dt; // px per ms
      // Slower movement -> slightly fuller ink deposit; brisk motion -> sleeker taper
      const velocityFactor = Math.max(0.56, Math.min(1.22, 1.12 - speed * 0.28));
      const targetR = active.size * 0.52 * velocityFactor;
      const stepSize = Math.max(2.4, active.size * 0.24);
      const steps = Math.max(1, Math.ceil(dist / stepSize));
      const prevR = active.points[active.points.length - 1]?.r ?? targetR;

      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const ix = last.x + dx * t;
        const iy = last.y + dy * t;
        const ir = prevR + (targetR - prevR) * t;
        active.points.push({ x: ix, y: iy, r: ir });
      }

      lastPtRef.current = { x, y, t: now };
      scheduleRender();
    };

    const finishStroke = () => {
      const active = activeStrokeRef.current;
      if (!active) return;
      strokesRef.current = [...strokesRef.current, active];
      activeStrokeRef.current = null;
      lastPtRef.current = null;
      setStrokeCount(strokesRef.current.length);
      renderLiquidInk(canvasRef.current, true);
      if (onCoverChange) {
        onCoverChange(exportCanvasDataUrl());
      }
    };

    const handleUndoStroke = () => {
      if (strokesRef.current.length === 0) return;
      strokesRef.current = strokesRef.current.slice(0, -1);
      setStrokeCount(strokesRef.current.length);
      renderLiquidInk(canvasRef.current, true);
      if (onCoverChange) {
        onCoverChange(strokesRef.current.length > 0 ? exportCanvasDataUrl() : '');
      }
    };

    const handleClearCanvas = () => {
      strokesRef.current = [];
      activeStrokeRef.current = null;
      setStrokeCount(0);
      renderLiquidInk(canvasRef.current, true);
      if (onCoverChange) onCoverChange('');
    };

    const handleImageFile = async (file: File | undefined | null) => {
      if (!file) return;
      if (!file.type.startsWith('image/')) {
        setUploadError(
          lang === 'id'
            ? 'Pilih file gambar (PNG, JPG, WebP, atau GIF).'
            : 'Please select an image file (PNG, JPG, WebP, or GIF).'
        );
        return;
      }
      setUploadError(null);
      try {
        const dataUrl = await compressImageFileToDataUrl(file);
        setUploadedUrl(dataUrl);
        if (onCoverChange) onCoverChange(dataUrl);
      } catch {
        setUploadError(
          lang === 'id' ? 'Gagal memproses gambar. Coba file lain.' : 'Could not process image.'
        );
      }
    };

    const handleSwitchToDraw = () => {
      setUploadedUrl('');
      setUploadError(null);
      if (onCoverChange) {
        onCoverChange(strokesRef.current.length > 0 ? exportCanvasDataUrl() : '');
      }
    };

    const swatches = isDark ? INK_SWATCHES_DARK : INK_SWATCHES_LIGHT;

    return (
      <div className="flex flex-col gap-2.5 h-full">
        {/* Top Studio Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Droplets className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
            <span className="text-xs font-semibold text-[var(--text-primary)] whitespace-nowrap">
              {uploadedUrl
                ? lang === 'id'
                  ? 'Cover Gambar Terunggah'
                  : 'Uploaded Cover Image'
                : 'Liquid Ink Draw'}
            </span>
            <span className="text-[11px] text-[var(--text-tertiary)] hidden sm:inline truncate">
              {uploadedUrl
                ? lang === 'id'
                  ? '· Siap dipakai sebagai cover'
                  : '· Ready as project cover'
                : lang === 'id'
                ? '· Garis bersentuhan otomatis melebar & berbintik'
                : '· Touching strokes bleed & stipple organically'}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                void handleImageFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            {uploadedUrl ? (
              <>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 h-[28px] px-2.5 rounded-[6px] text-[11px] font-medium tactile-btn-secondary whitespace-nowrap"
                >
                  <Upload className="w-3 h-3" />
                  <span>{lang === 'id' ? 'Ganti Gambar' : 'Replace'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleSwitchToDraw}
                  className="inline-flex items-center gap-1.5 h-[28px] px-2.5 rounded-[6px] text-[11px] font-medium tactile-btn-secondary text-[var(--accent-primary)] whitespace-nowrap"
                >
                  <Droplets className="w-3 h-3" />
                  <span>{lang === 'id' ? 'Gambar Ink' : 'Ink Draw'}</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 h-[28px] px-2.5 rounded-[6px] text-[11px] font-medium tactile-btn-secondary whitespace-nowrap"
              >
                <ImagePlus className="w-3.5 h-3.5" />
                <span>{lang === 'id' ? 'Upload Gambar' : 'Upload Image'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Main Wide Interactive Viewport */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragOverFile(true);
          }}
          onDragLeave={() => setIsDragOverFile(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragOverFile(false);
            const file = e.dataTransfer.files?.[0];
            if (file) void handleImageFile(file);
          }}
          className={`relative w-full ${canvasHeightClass} rounded-[10px] overflow-hidden border transition-colors ${
            isDragOverFile
              ? 'border-[var(--accent-primary)] ring-2 ring-[var(--accent-primary)]/30'
              : 'border-[var(--border-subtle)]'
          } bg-[var(--bg-surface-subtle)]`}
        >
          {uploadedUrl ? (
            <div className="relative w-full h-full group">
              <img
                src={uploadedUrl}
                alt="Project cover preview"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
              <button
                type="button"
                onClick={handleSwitchToDraw}
                title={lang === 'id' ? 'Hapus gambar & gambar ulang' : 'Remove image & draw'}
                className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] text-[11px] font-medium bg-black/70 text-white hover:bg-black/85 transition-colors"
              >
                <Trash2 className="w-3 h-3" />
                <span>{lang === 'id' ? 'Hapus' : 'Remove'}</span>
              </button>
            </div>
          ) : (
            <>
              <canvas
                ref={canvasRef}
                width={CANVAS_W}
                height={CANVAS_H}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={finishStroke}
                onPointerCancel={finishStroke}
                onPointerLeave={() => setCursorPos(null)}
                style={{ touchAction: 'none' }}
                className="w-full h-full block cursor-none select-none"
              />

              {/* Precision Ink Reticle Cursor (scaled to active brush size) */}
              {cursorPos && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute top-0 left-0 rounded-full flex items-center justify-center"
                  style={{
                    width: `${cursorPos.diameter}px`,
                    height: `${cursorPos.diameter}px`,
                    transform: `translate(${cursorPos.x - cursorPos.diameter / 2}px, ${
                      cursorPos.y - cursorPos.diameter / 2
                    }px)`,
                    border: `1.25px solid ${inkColor}`,
                  }}
                >
                  <span
                    className="block rounded-full"
                    style={{
                      width: '2.5px',
                      height: '2.5px',
                      backgroundColor: inkColor,
                    }}
                  />
                </div>
              )}

              {strokeCount === 0 && (
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-6">
                  <p className="text-xs font-medium text-[var(--text-secondary)]">
                    {lang === 'id'
                      ? 'Gores di sini dengan Liquid Ink atau jatuhkan file gambar'
                      : 'Sketch here with Liquid Ink or drop an image file'}
                  </p>
                  <p className="text-[11px] text-[var(--text-tertiary)] mt-1">
                    {lang === 'id'
                      ? 'Pertemuan 2 garis otomatis melebar & berbintik berongga · Dasar ikut tema'
                      : 'Intersecting lines bleed & erode into stipple grain · Base follows theme'}
                  </p>
                </div>
              )}
            </>
          )}
        </div>

        {uploadError && (
          <p className="text-[11px] text-red-600 dark:text-red-400">{uploadError}</p>
        )}

        {/* Bottom Ink Controls (Only when in Liquid Ink Draw mode) */}
        {!uploadedUrl && (
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-0.5">
            {/* Free Color Palette + Native Color Picker */}
            <div className="flex items-center gap-1.5 flex-wrap">
              {swatches.map((sw) => {
                const active = inkColor.toLowerCase() === sw.hex.toLowerCase();
                return (
                  <button
                    key={sw.hex}
                    type="button"
                    title={sw.label}
                    aria-label={sw.label}
                    onClick={() => setInkColor(sw.hex)}
                    style={{ backgroundColor: sw.hex }}
                    className={`w-5 h-5 rounded-full border transition-transform ${
                      active
                        ? 'scale-115 ring-2 ring-[var(--accent-primary)] ring-offset-1 ring-offset-[var(--bg-surface)] border-transparent'
                        : 'border-[var(--border-strong)] hover:scale-110'
                    }`}
                  />
                );
              })}

              {/* Custom Free Color Picker */}
              <label
                title={lang === 'id' ? 'Pilih warna tinta bebas' : 'Pick any ink color'}
                className="inline-flex items-center gap-1.5 h-[26px] pl-1.5 pr-2 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <input
                  type="color"
                  value={inkColor}
                  onChange={(e) => setInkColor(e.target.value)}
                  aria-label={lang === 'id' ? 'Warna tinta bebas' : 'Custom ink color'}
                  className="w-4 h-4 rounded border-0 p-0 bg-transparent cursor-pointer"
                />
                <span className="font-mono text-[10px] uppercase">{inkColor}</span>
              </label>
            </div>

            {/* Brush Size + Undo / Clear */}
            <div className="flex items-center gap-2">
              <label className="inline-flex items-center gap-2 text-[11px] text-[var(--text-secondary)]">
                <span className="whitespace-nowrap">{lang === 'id' ? 'Kuas' : 'Size'}</span>
                <input
                  type="range"
                  min={8}
                  max={44}
                  value={brushSize}
                  onChange={(e) => setBrushSize(Number(e.target.value))}
                  className="w-20 sm:w-24 tactile-range"
                />
                <span className="font-mono text-[10px] tabular-nums w-6 text-right">
                  {brushSize}
                </span>
              </label>

              <button
                type="button"
                disabled={strokeCount === 0}
                onClick={handleUndoStroke}
                title={lang === 'id' ? 'Urungkan goresan terakhir' : 'Undo last stroke'}
                className="inline-flex items-center gap-1 h-[26px] px-2 rounded-[6px] text-[11px] font-medium tactile-btn-secondary disabled:opacity-40"
              >
                <RotateCcw className="w-3 h-3" />
                <span className="hidden sm:inline">Undo</span>
              </button>

              <button
                type="button"
                disabled={strokeCount === 0}
                onClick={handleClearCanvas}
                title={lang === 'id' ? 'Bersihkan kanvas' : 'Clear canvas'}
                className="inline-flex items-center gap-1 h-[26px] px-2 rounded-[6px] text-[11px] font-medium tactile-btn-secondary disabled:opacity-40"
              >
                <Eraser className="w-3 h-3" />
                <span className="hidden sm:inline">{lang === 'id' ? 'Bersih' : 'Clear'}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }
);

CoverIdentityStudio.displayName = 'CoverIdentityStudio';
