import React, { useEffect, useRef } from 'react';

export type DitherPreset =
  | 'vermilion-horizon'
  | 'monochrome-paper'
  | 'monochrome-ink'
  | 'cover-print'
  | 'dramatic-portal';

interface DitherSurfaceProps {
  preset?: DitherPreset;
  seed?: number;
  animated?: boolean;
  pixelScale?: number;
  /** Live animation speed multiplier (default 1.25 for visibly flowing print grain) */
  speed?: number;
  /** Accent tint strength 0.25..1.0 */
  intensity?: number;
  /** Enable subtle pointer-driven field parallax for full-bleed portal backdrops */
  interactive?: boolean;
  /** Force continuous canvas animation even when OS prefers-reduced-motion is active */
  forceAnimate?: boolean;
  className?: string;
}

// Authentic 4×4 Bayer ordered-dither threshold matrix (0..15)
const BAYER_4X4 = [
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5,
];

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function hashSeed(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

function readAccentRgb(isDark: boolean): [number, number, number] {
  if (typeof window === 'undefined') return isDark ? [242, 92, 59] : [217, 65, 30];
  const raw = getComputedStyle(document.documentElement).getPropertyValue('--accent-rgb').trim();
  const parts = raw.split(',').map((n) => Number(n.trim()));
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
    return [parts[0], parts[1], parts[2]];
  }
  return isDark ? [242, 92, 59] : [217, 65, 30];
}

/**
 * Procedural Bayer 4×4 Ordered-Dither Gradient Surface (inspired by Grainient Dither #15
 * and flowing halftone ridge contours).
 * Renders crisp tactile print-grain motion in Monochrome Ink & active Studio Accent
 * with automatic offscreen pausing, tab-hidden pausing, and `prefers-reduced-motion` safety.
 */
export const DitherSurface: React.FC<DitherSurfaceProps> = ({
  preset = 'vermilion-horizon',
  seed = 15,
  animated = true,
  pixelScale = 3,
  speed = 1.25,
  intensity = 0.8,
  interactive = false,
  forceAnimate = false,
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const reducedMotion =
      !forceAnimate &&
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const shouldAnimate = animated && !reducedMotion;

    let rafId = 0;
    let width = 0;
    let height = 0;
    let imgData: ImageData | null = null;
    let isVisible = true;

    // Smooth pointer parallax target & eased current position
    let targetPx = 0.62;
    let targetPy = 0.42;
    let smoothPx = 0.62;
    let smoothPy = 0.42;

    const handlePointerMove = (e: PointerEvent) => {
      if (!interactive || reducedMotion) return;
      targetPx = clamp01(e.clientX / Math.max(1, window.innerWidth));
      targetPy = clamp01(e.clientY / Math.max(1, window.innerHeight));
    };

    if (interactive && !reducedMotion) {
      window.addEventListener('pointermove', handlePointerMove, { passive: true });
    }

    const s1 = hashSeed(seed) * Math.PI * 2;
    const s2 = hashSeed(seed + 41) * Math.PI * 2;
    const s3 = hashSeed(seed + 89) * 0.45 + 0.28;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const targetW = Math.max(56, Math.round(rect.width / pixelScale));
      const targetH = Math.max(36, Math.round(rect.height / pixelScale));
      if (targetW !== width || targetH !== height) {
        width = targetW;
        height = targetH;
        canvas.width = width;
        canvas.height = height;
        imgData = ctx.createImageData(width, height);
      }
    };

    const getPalette = (isDark: boolean): [number, number, number][] => {
      const accent = readAccentRgb(isDark);

      if (preset === 'dramatic-portal') {
        // High-contrast 5-stop cinematic Inkpress print palette (Obsidian -> Charcoal -> Ember -> Accent -> Warm Paper)
        return isDark
          ? [
              [10, 9, 9],
              [22, 20, 19],
              [44, 38, 35],
              [
                Math.round(lerp(56, accent[0], 0.58)),
                Math.round(lerp(42, accent[1], 0.58)),
                Math.round(lerp(36, accent[2], 0.58)),
              ],
              accent,
            ]
          : [
              [248, 244, 236],
              [228, 220, 207],
              [142, 132, 120],
              [34, 31, 29],
              accent,
            ];
      }

      if (preset === 'monochrome-paper') {
        return isDark
          ? [
              [17, 16, 16],
              [28, 26, 25],
              [48, 45, 42],
              [84, 79, 74],
            ]
          : [
              [253, 251, 247],
              [238, 233, 224],
              [210, 203, 190],
              [42, 39, 36],
            ];
      }

      if (preset === 'monochrome-ink') {
        return isDark
          ? [
              [14, 13, 13],
              [27, 25, 24],
              [66, 61, 57],
              accent,
            ]
          : [
              [246, 243, 236],
              [224, 217, 205],
              [56, 53, 49],
              [20, 19, 18],
            ];
      }

      if (preset === 'cover-print') {
        return isDark
          ? [
              [17, 16, 16],
              [34, 31, 29],
              [
                Math.round(lerp(34, accent[0], 0.45)),
                Math.round(lerp(31, accent[1], 0.45)),
                Math.round(lerp(29, accent[2], 0.45)),
              ],
              accent,
            ]
          : [
              [246, 243, 236],
              [214, 207, 194],
              [38, 35, 32],
              accent,
            ];
      }

      // Default: vermilion-horizon (Living atmospheric contour + active studio accent)
      return isDark
        ? [
            [17, 16, 16],
            [30, 28, 26],
            [
              Math.round(lerp(34, accent[0], 0.42)),
              Math.round(lerp(31, accent[1], 0.42)),
              Math.round(lerp(29, accent[2], 0.42)),
            ],
            accent,
          ]
        : [
            [253, 251, 247],
            [236, 230, 219],
            [48, 45, 42],
            accent,
          ];
    };

    const drawFrame = (timeMs: number) => {
      if (!imgData || width === 0 || height === 0) return;
      const isDark = document.documentElement.classList.contains('dark');
      const palette = getPalette(isDark);
      const maxLevel = palette.length - 1;
      // Visibly alive organic flow velocity (driven by Visual Studio speed control)
      const t = timeMs * 0.0011 * speed;
      const gain = clamp01(intensity);
      const data = imgData.data;

      if (interactive) {
        smoothPx = lerp(smoothPx, targetPx, 0.06);
        smoothPy = lerp(smoothPy, targetPy, 0.06);
      }

      const parallaxX = interactive ? (smoothPx - 0.5) * 0.24 : 0;
      const parallaxY = interactive ? (smoothPy - 0.5) * 0.22 : 0;

      const cx = (preset === 'dramatic-portal' ? 0.64 : 0.72) + Math.sin(t * 0.55 + s1) * 0.16 + parallaxX;
      const cy = s3 + Math.cos(t * 0.48 + s2) * 0.16 + parallaxY;
      const cx2 = 0.24 + Math.cos(t * 0.42 + s2) * 0.14 - parallaxX * 0.6;
      const cy2 = 0.74 + Math.sin(t * 0.37 + s1) * 0.14 - parallaxY * 0.6;

      for (let y = 0; y < height; y++) {
        const ny = y / height;
        const bayerRow = (y & 3) << 2;
        for (let x = 0; x < width; x++) {
          const nx = x / width;

          // Layered organic ridge & wave drift inspired by halftone terrain contours
          const ridge =
            Math.sin(nx * 4.2 + t * 0.85 + Math.cos(ny * 2.4 - t * 0.55) * 1.15 + s1) * 0.5 + 0.5;
          const drift =
            Math.cos(nx * 2.6 - ny * 3.1 - t * 0.72 + s2) * 0.5 + 0.5;
          const dx = nx - cx;
          const dy = ny - cy;
          const radial = clamp01(1 - Math.sqrt(dx * dx * 1.05 + dy * dy * 1.35));

          let rawField: number;
          if (preset === 'dramatic-portal') {
            const dx2 = nx - cx2;
            const dy2 = ny - cy2;
            const radial2 = clamp01(1 - Math.sqrt(dx2 * dx2 * 1.2 + dy2 * dy2 * 1.2));
            const contourWave =
              Math.sin((nx * 5.8 - ny * 3.4) + t * 0.95 + Math.sin(ny * 4.1 + t * 0.6) * 0.85) * 0.5 + 0.5;
            const sweeper = Math.sin((nx + ny) * 3.1 - t * 0.65 + s1) * 0.5 + 0.5;
            rawField = clamp01(
              radial * 0.38 +
                radial2 * 0.24 +
                contourWave * 0.22 +
                ridge * 0.1 +
                sweeper * 0.06
            );
          } else if (preset === 'monochrome-paper') {
            rawField = clamp01((1 - ny) * 0.3 + radial * 0.38 + ridge * 0.22 + drift * 0.1);
          } else if (preset === 'cover-print') {
            rawField = clamp01(nx * 0.22 + radial * 0.48 + ridge * 0.2 + drift * 0.1);
          } else {
            rawField = clamp01(radial * 0.46 + ridge * 0.34 + drift * 0.2);
          }

          // Scale contrast gently with Visual Studio intensity setting
          const field = clamp01(rawField * (0.55 + gain * 0.52));

          // Ordered Bayer 4×4 quantization
          const threshold = (BAYER_4X4[bayerRow + (x & 3)] + 0.5) / 16 - 0.5;
          const scaled = clamp01(field + threshold * (1 / maxLevel)) * maxLevel;
          const idx = Math.min(maxLevel, Math.max(0, Math.round(scaled)));
          const color = palette[idx];

          const nextIdx = Math.min(maxLevel, idx + 1);
          const mixAmt =
            preset === 'dramatic-portal' ? 0.03 : preset === 'monochrome-paper' ? 0.08 : 0.05;
          const r = lerp(color[0], palette[nextIdx][0], mixAmt);
          const g = lerp(color[1], palette[nextIdx][1], mixAmt);
          const b = lerp(color[2], palette[nextIdx][2], mixAmt);

          const p = (y * width + x) << 2;
          data[p] = r;
          data[p + 1] = g;
          data[p + 2] = b;
          data[p + 3] = 255;
        }
      }

      ctx.putImageData(imgData, 0, 0);
    };

    resize();
    drawFrame(0);

    const ro = new ResizeObserver(() => {
      resize();
      drawFrame(performance.now());
    });
    ro.observe(canvas);

    const mo = new MutationObserver(() => {
      drawFrame(performance.now());
    });
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'style'],
    });

    const io = !forceAnimate
      ? new IntersectionObserver(
          (entries) => {
            isVisible = entries[0]?.isIntersecting ?? true;
          },
          { threshold: 0.01 }
        )
      : null;
    if (io) io.observe(canvas);

    let lastTick = 0;
    const loop = (now: number) => {
      if ((forceAnimate || isVisible) && !document.hidden && now - lastTick >= 38) {
        lastTick = now;
        drawFrame(now);
      }
      rafId = window.requestAnimationFrame(loop);
    };

    if (shouldAnimate) {
      rafId = window.requestAnimationFrame(loop);
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      if (interactive && !reducedMotion) {
        window.removeEventListener('pointermove', handlePointerMove);
      }
      ro.disconnect();
      mo.disconnect();
      if (io) io.disconnect();
    };
  }, [preset, seed, animated, pixelScale, speed, intensity, interactive, forceAnimate]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`block w-full h-full pointer-events-none select-none ${className}`}
      style={{ imageRendering: 'pixelated' }}
    />
  );
};
