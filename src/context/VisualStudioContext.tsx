import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

export type FontPairId =
  | 'timeless-bobby'
  | 'timeless-evil'
  | 'editorial-print'
  | 'studio-grotesk'
  | 'custom';

export type UiDensity = 'compact' | 'balanced' | 'spacious';
export type CornerRadiusPreset = 'sharp' | 'tactile' | 'soft';
export type NavHighlightStyle = 'liquid-dither' | 'minimal-ink';
export type MarqueeSpeed = 'slow' | 'normal' | 'brisk';

export interface CustomFontRecord {
  slot: 'display' | 'body';
  familyName: string;
  fileName: string;
  mimeType: string;
}

export interface VisualStudioSettings {
  fontPair: FontPairId;
  customDisplayFont: CustomFontRecord | null;
  customBodyFont: CustomFontRecord | null;
  accentPresetId: string;
  customAccentHex: string | null;
  uiDensity: UiDensity;
  baseFontSize: number; // 12..15 px
  cornerRadius: CornerRadiusPreset;
  ditherEnabled: boolean;
  ditherSpeed: number; // 0.4..2.5
  ditherIntensity: number; // 0.25..1.0
  navHighlightStyle: NavHighlightStyle;
  marqueeEnabled: boolean;
  marqueeSpeed: MarqueeSpeed;
}

export interface AccentPreset {
  id: string;
  name: string;
  lightHex: string;
  darkHex: string;
}

export const ACCENT_PRESETS: AccentPreset[] = [
  { id: 'vermilion', name: 'Vermilion Press', lightHex: '#d9411e', darkHex: '#f25c3b' },
  { id: 'cobalt', name: 'Cobalt Draft', lightHex: '#2563eb', darkHex: '#60a5fa' },
  { id: 'forest', name: 'Forest Ink', lightHex: '#15803d', darkHex: '#4ade80' },
  { id: 'ochre', name: 'Ochre Proof', lightHex: '#b45309', darkHex: '#f59e0b' },
  { id: 'violet', name: 'Risograph Violet', lightHex: '#6d28d9', darkHex: '#a78bfa' },
  { id: 'carbon', name: 'Monochrome Ink', lightHex: '#141312', darkHex: '#e7e2d8' },
];

export interface FontPairDefinition {
  id: Exclude<FontPairId, 'custom'>;
  name: string;
  subtitle: string;
  displayStack: string;
  bodyStack: string;
  previewDisplay: string;
  previewBody: string;
}

export const FONT_PAIRS: FontPairDefinition[] = [
  {
    id: 'timeless-bobby',
    name: 'Timeless Sans + Bobby Jones Soft',
    subtitle: 'Default studio pair · Warm geometric UI + friendly rounded display',
    displayStack: '"Bobby Jones Soft", "Fredoka", "Plus Jakarta Sans", sans-serif',
    bodyStack:
      '"Timeless Sans", "DM Sans", "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif',
    previewDisplay: 'Totale Traxs Studio',
    previewBody: 'Timeless Sans clarity for schedules, WBS codes, and daily focus.',
  },
  {
    id: 'timeless-evil',
    name: 'Timeless Sans + CC Evil Doings',
    subtitle: 'Expressive studio pair · Sharp sans body + bold hand-inked display',
    displayStack: '"CC Evil Doings", "Bangers", "Fredoka", cursive, sans-serif',
    bodyStack:
      '"Timeless Sans", "DM Sans", "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif',
    previewDisplay: 'Totale Traxs Studio',
    previewBody: 'Punchy comic-ink display paired with clean Timeless Sans body.',
  },
  {
    id: 'editorial-print',
    name: 'Plus Jakarta + Fraunces Serif',
    subtitle: 'Archival editorial print · High-contrast serif + crisp sans',
    displayStack: '"Fraunces", Georgia, "Times New Roman", serif',
    bodyStack: '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif',
    previewDisplay: 'Totale Traxs Studio',
    previewBody: 'Classic editorial print hierarchy for long-form studio planning.',
  },
  {
    id: 'studio-grotesk',
    name: 'DM Sans + Space Grotesk',
    subtitle: 'Precision architectural drafting · Technical geometric clarity',
    displayStack: '"Space Grotesk", "DM Sans", sans-serif',
    bodyStack: '"DM Sans", "Plus Jakarta Sans", sans-serif',
    previewDisplay: 'Totale Traxs Studio',
    previewBody: 'Architectural precision for dense Gantt charts and engineering logs.',
  },
];

export const DEFAULT_VISUAL_STUDIO: VisualStudioSettings = {
  fontPair: 'timeless-bobby',
  customDisplayFont: null,
  customBodyFont: null,
  accentPresetId: 'vermilion',
  customAccentHex: null,
  uiDensity: 'balanced',
  baseFontSize: 13,
  cornerRadius: 'tactile',
  ditherEnabled: true,
  ditherSpeed: 1.3,
  ditherIntensity: 0.78,
  navHighlightStyle: 'liquid-dither',
  marqueeEnabled: true,
  marqueeSpeed: 'normal',
};

const STORAGE_KEY = 'totale_traxs_visual_studio_v1';
const FONT_DB_NAME = 'totale_traxs_custom_fonts_db';
const FONT_STORE_NAME = 'fonts';

interface StoredFontBlob {
  slot: 'display' | 'body';
  familyName: string;
  fileName: string;
  mimeType: string;
  buffer: ArrayBuffer;
}

function openFontDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    try {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB unavailable'));
        return;
      }
      const req = indexedDB.open(FONT_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(FONT_STORE_NAME)) {
          db.createObjectStore(FONT_STORE_NAME, { keyPath: 'slot' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onblocked = () => reject(new Error('Custom fonts database open blocked'));
      req.addEventListener('error', () => reject(req.error));
    } catch (err) {
      reject(err instanceof Error ? err : new Error('IndexedDB access denied'));
    }
  });
}

async function saveFontBinary(record: StoredFontBlob): Promise<void> {
  const db = await openFontDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(FONT_STORE_NAME, 'readwrite');
    tx.objectStore(FONT_STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.addEventListener('error', () => reject(tx.error));
  });
  db.close();
}

async function loadFontBinary(slot: 'display' | 'body'): Promise<StoredFontBlob | null> {
  try {
    const db = await openFontDb();
    const result = await new Promise<StoredFontBlob | null>((resolve, reject) => {
      const tx = db.transaction(FONT_STORE_NAME, 'readonly');
      const req = tx.objectStore(FONT_STORE_NAME).get(slot);
      req.onsuccess = () => resolve((req.result as StoredFontBlob) || null);
      req.addEventListener('error', () => reject(req.error));
    });
    db.close();
    return result;
  } catch {
    return null;
  }
}

async function removeFontBinary(slot: 'display' | 'body'): Promise<void> {
  try {
    const db = await openFontDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(FONT_STORE_NAME, 'readwrite');
      tx.objectStore(FONT_STORE_NAME).delete(slot);
      tx.oncomplete = () => resolve();
      tx.addEventListener('error', () => reject(tx.error));
    });
    db.close();
  } catch {
    // ignore cleanup failures
  }
}

async function registerFontFaceBuffer(familyName: string, buffer: ArrayBuffer): Promise<void> {
  if (typeof window === 'undefined' || !('FontFace' in window)) return;
  const face = new FontFace(familyName, buffer);
  const loaded = await face.load();
  document.fonts.add(loaded);
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return [217, 65, 30];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function adjustHexBrightness(hex: string, factor: number): string {
  const [r, g, b] = hexToRgb(hex);
  const nr = factor > 1 ? clampByte(r + (255 - r) * (factor - 1)) : clampByte(r * factor);
  const ng = factor > 1 ? clampByte(g + (255 - g) * (factor - 1)) : clampByte(g * factor);
  const nb = factor > 1 ? clampByte(b + (255 - b) * (factor - 1)) : clampByte(b * factor);
  return `#${((1 << 24) + (nr << 16) + (ng << 8) + nb).toString(16).slice(1)}`;
}

function loadInitialSettings(): VisualStudioSettings {
  if (typeof window === 'undefined') return DEFAULT_VISUAL_STUDIO;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_VISUAL_STUDIO;
    const parsed = JSON.parse(raw) as Partial<VisualStudioSettings>;
    return {
      ...DEFAULT_VISUAL_STUDIO,
      ...parsed,
      baseFontSize:
        typeof parsed.baseFontSize === 'number'
          ? Math.min(15, Math.max(12, parsed.baseFontSize))
          : DEFAULT_VISUAL_STUDIO.baseFontSize,
      ditherSpeed:
        typeof parsed.ditherSpeed === 'number'
          ? Math.min(2.5, Math.max(0.4, parsed.ditherSpeed))
          : DEFAULT_VISUAL_STUDIO.ditherSpeed,
      ditherIntensity:
        typeof parsed.ditherIntensity === 'number'
          ? Math.min(1, Math.max(0.25, parsed.ditherIntensity))
          : DEFAULT_VISUAL_STUDIO.ditherIntensity,
    };
  } catch {
    return DEFAULT_VISUAL_STUDIO;
  }
}

interface VisualStudioContextValue {
  settings: VisualStudioSettings;
  updateSettings: (patch: Partial<VisualStudioSettings>) => void;
  uploadCustomFont: (slot: 'display' | 'body', file: File) => Promise<CustomFontRecord>;
  clearCustomFont: (slot: 'display' | 'body') => Promise<void>;
  resetVisualStudio: () => Promise<void>;
}

const VisualStudioContext = createContext<VisualStudioContextValue | null>(null);

export const VisualStudioProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [settings, setSettings] = useState<VisualStudioSettings>(loadInitialSettings);

  // Hydrate previously uploaded custom fonts from IndexedDB on boot
  useEffect(() => {
    let active = true;
    const hydrate = async () => {
      for (const slot of ['display', 'body'] as const) {
        const stored = await loadFontBinary(slot);
        if (stored && active) {
          try {
            await registerFontFaceBuffer(stored.familyName, stored.buffer);
          } catch {
            // ignore corrupted cached font binary
          }
        }
      }
    };
    void hydrate();
    return () => {
      active = false;
    };
  }, []);

  // Persist visual tokens locally
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // ignore storage quota errors
    }
  }, [settings]);

  // Apply live CSS custom properties onto :root (and re-sync when .dark class toggles)
  useEffect(() => {
    const applyTokens = () => {
      const root = document.documentElement;
      const isDark = root.classList.contains('dark');

      // 1. Typography tokens
      const basePair = FONT_PAIRS.find((p) => p.id === settings.fontPair) || FONT_PAIRS[0];
      const displayStack = settings.customDisplayFont
        ? `"${settings.customDisplayFont.familyName}", ${basePair.displayStack}`
        : basePair.displayStack;
      const bodyStack = settings.customBodyFont
        ? `"${settings.customBodyFont.familyName}", ${basePair.bodyStack}`
        : basePair.bodyStack;

      root.style.setProperty('--font-display', displayStack);
      root.style.setProperty('--font-ui', bodyStack);

      // 2. Accent color tokens
      const preset =
        ACCENT_PRESETS.find((p) => p.id === settings.accentPresetId) || ACCENT_PRESETS[0];
      const activeAccentHex = settings.customAccentHex
        ? settings.customAccentHex
        : isDark
          ? preset.darkHex
          : preset.lightHex;
      const [r, g, b] = hexToRgb(activeAccentHex);
      const hoverHex = isDark
        ? adjustHexBrightness(activeAccentHex, 1.15)
        : adjustHexBrightness(activeAccentHex, 0.88);
      const deepHex = isDark
        ? adjustHexBrightness(activeAccentHex, 1.28)
        : adjustHexBrightness(activeAccentHex, 0.74);

      root.style.setProperty('--accent-9', activeAccentHex);
      root.style.setProperty('--accent-10', hoverHex);
      root.style.setProperty('--accent-11', deepHex);
      root.style.setProperty('--accent-3', `rgba(${r}, ${g}, ${b}, ${isDark ? 0.16 : 0.09})`);
      root.style.setProperty('--accent-6', `rgba(${r}, ${g}, ${b}, ${isDark ? 0.42 : 0.34})`);
      root.style.setProperty('--accent-primary', activeAccentHex);
      root.style.setProperty('--accent-hover', hoverHex);
      root.style.setProperty('--accent-tint', `rgba(${r}, ${g}, ${b}, ${isDark ? 0.16 : 0.09})`);
      root.style.setProperty('--focus-ring', `rgba(${r}, ${g}, ${b}, ${isDark ? 0.34 : 0.24})`);
      root.style.setProperty('--accent-rgb', `${r}, ${g}, ${b}`);

      // 3. UI Scale & Density
      const densityScale =
        settings.uiDensity === 'compact' ? 0.94 : settings.uiDensity === 'spacious' ? 1.05 : 1;
      root.style.setProperty('--text-body', `${settings.baseFontSize}px`);
      root.style.setProperty('--ui-density-scale', String(densityScale));
      root.dataset.density = settings.uiDensity;

      // 4. Corner Radius Ladder
      if (settings.cornerRadius === 'sharp') {
        root.style.setProperty('--radius-sm', '2px');
        root.style.setProperty('--radius-control', '4px');
        root.style.setProperty('--radius-container', '5px');
        root.style.setProperty('--radius-feature', '8px');
      } else if (settings.cornerRadius === 'soft') {
        root.style.setProperty('--radius-sm', '6px');
        root.style.setProperty('--radius-control', '10px');
        root.style.setProperty('--radius-container', '14px');
        root.style.setProperty('--radius-feature', '18px');
      } else {
        root.style.setProperty('--radius-sm', '4px');
        root.style.setProperty('--radius-control', '6px');
        root.style.setProperty('--radius-container', '8px');
        root.style.setProperty('--radius-feature', '14px');
      }

      // 5. Marquee & Nav highlight attributes
      root.dataset.navHighlight = settings.navHighlightStyle;
    };

    applyTokens();

    const mo = new MutationObserver(applyTokens);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => mo.disconnect();
  }, [settings]);

  const updateSettings = useCallback((patch: Partial<VisualStudioSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const uploadCustomFont = useCallback(
    async (slot: 'display' | 'body', file: File): Promise<CustomFontRecord> => {
      const ext = file.name.split('.').pop()?.toLowerCase() || '';
      if (!['woff2', 'woff', 'ttf', 'otf'].includes(ext)) {
        throw new Error('Please upload a .woff2, .woff, .ttf, or .otf font file.');
      }
      const buffer = await file.arrayBuffer();
      const familyName = slot === 'display' ? 'TotaleCustomDisplay' : 'TotaleCustomBody';
      await registerFontFaceBuffer(familyName, buffer);
      await saveFontBinary({
        slot,
        familyName,
        fileName: file.name,
        mimeType: file.type || `font/${ext}`,
        buffer,
      });

      const meta: CustomFontRecord = {
        slot,
        familyName,
        fileName: file.name,
        mimeType: file.type || `font/${ext}`,
      };

      setSettings((prev) => ({
        ...prev,
        ...(slot === 'display' ? { customDisplayFont: meta } : { customBodyFont: meta }),
      }));

      return meta;
    },
    []
  );

  const clearCustomFont = useCallback(async (slot: 'display' | 'body') => {
    await removeFontBinary(slot);
    setSettings((prev) => ({
      ...prev,
      ...(slot === 'display' ? { customDisplayFont: null } : { customBodyFont: null }),
    }));
  }, []);

  const resetVisualStudio = useCallback(async () => {
    await removeFontBinary('display');
    await removeFontBinary('body');
    setSettings(DEFAULT_VISUAL_STUDIO);
  }, []);

  const value = useMemo<VisualStudioContextValue>(
    () => ({
      settings,
      updateSettings,
      uploadCustomFont,
      clearCustomFont,
      resetVisualStudio,
    }),
    [settings, updateSettings, uploadCustomFont, clearCustomFont, resetVisualStudio]
  );

  return <VisualStudioContext.Provider value={value}>{children}</VisualStudioContext.Provider>;
};

export function useVisualStudio(): VisualStudioContextValue {
  const ctx = useContext(VisualStudioContext);
  if (!ctx) {
    throw new Error('useVisualStudio must be used inside VisualStudioProvider');
  }
  return ctx;
}
