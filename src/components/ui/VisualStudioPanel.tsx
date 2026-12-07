import React, { useRef, useState } from 'react';
import { Check, RotateCcw, Sparkles, Trash2, Type, Upload } from 'lucide-react';
import {
  ACCENT_PRESETS,
  CornerRadiusPreset,
  FONT_PAIRS,
  MarqueeSpeed,
  NavHighlightStyle,
  UiDensity,
  useVisualStudio,
} from '../../context/VisualStudioContext';
import { TactileSegmented } from './TactileUI';
import { DitherSurface } from './DitherSurface';
import { TotaleTraxsLogo } from './TotaleTraxsLogo';

interface VisualStudioPanelProps {
  lang: 'en' | 'id';
  onNotify: (title: string, detail: string, tone?: 'neutral' | 'accent' | 'warning') => void;
}

export const VisualStudioPanel: React.FC<VisualStudioPanelProps> = ({ lang, onNotify }) => {
  const { settings, updateSettings, uploadCustomFont, clearCustomFont, resetVisualStudio } =
    useVisualStudio();

  const displayInputRef = useRef<HTMLInputElement | null>(null);
  const bodyInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadingSlot, setUploadingSlot] = useState<'display' | 'body' | null>(null);

  const handleFontFile = async (
    slot: 'display' | 'body',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingSlot(slot);
    try {
      const record = await uploadCustomFont(slot, file);
      onNotify(
        lang === 'id' ? 'Font kustom aktif' : 'Custom font loaded',
        lang === 'id'
          ? `${record.fileName} diterapkan ke ${slot === 'display' ? 'Judul (Display)' : 'Teks Utama (UI)'}.`
          : `${record.fileName} applied to ${slot === 'display' ? 'Display headlines' : 'UI body text'}.`,
        'accent'
      );
    } catch (err) {
      onNotify(
        lang === 'id' ? 'Format font tidak didukung' : 'Unsupported font file',
        err instanceof Error ? err.message : 'Upload .woff2, .woff, .ttf, or .otf.',
        'warning'
      );
    } finally {
      setUploadingSlot(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header + One-Click Reset */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
            <span>
              {lang === 'id' ? 'Studio Visual & Tipografi' : 'Visual & Typography Studio'}
            </span>
          </h3>
          <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
            {lang === 'id'
              ? 'Sesuaikan font, warna aksen, skala, radius sudut, dither hidup, dan sorotan navigasi secara langsung.'
              : 'Customize font pairs, custom font files, accent color, scale, corner radius, living dither, and navigation glass live.'}
          </p>
        </div>
        <button
          type="button"
          onClick={async () => {
            await resetVisualStudio();
            onNotify(
              lang === 'id' ? 'Visual Studio direset' : 'Visual Studio reset',
              lang === 'id'
                ? 'Semua gaya visual kembali ke setelan bawaan Totale.Traxs.'
                : 'All visual tokens restored to Totale.Traxs defaults.'
            );
          }}
          className="tactile-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium"
        >
          <RotateCcw className="w-3 h-3" />
          <span>{lang === 'id' ? 'Reset Visual' : 'Reset Visuals'}</span>
        </button>
      </div>

      {/* Live Specimen Preview Card */}
      <div className="relative overflow-hidden rounded-[var(--radius-container)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        {settings.ditherEnabled && (
          <div
            className="absolute inset-0 pointer-events-none"
            style={{ opacity: Math.min(0.95, 0.4 + settings.ditherIntensity * 0.5) }}
          >
            <DitherSurface
              preset="vermilion-horizon"
              seed={15}
              animated
              pixelScale={3}
              speed={settings.ditherSpeed}
              intensity={settings.ditherIntensity}
            />
          </div>
        )}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background: settings.ditherEnabled
              ? 'linear-gradient(102deg, color-mix(in srgb, var(--bg-surface) 94%, transparent) 0%, color-mix(in srgb, var(--bg-surface) 76%, transparent) 52%, color-mix(in srgb, var(--bg-surface) 18%, transparent) 100%)'
              : 'var(--bg-surface)',
          }}
          aria-hidden="true"
        />
        <div className="relative z-10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <TotaleTraxsLogo height={14} className="text-[var(--text-primary)] opacity-85" />
            <p className="font-editorial text-xl font-medium text-[var(--text-primary)] leading-tight">
              {lang === 'id' ? 'Pratinjau Tipografi & Atmosfer' : 'Live Typography & Surface Proof'}
            </p>
            <p className="text-[var(--text-secondary)] max-w-md">
              {lang === 'id'
                ? 'Timeless Sans menjaga jadwal dan angka tetap tajam saat bekerja cepat.'
                : 'Body text, WBS labels, and living dither update across the entire workspace instantly.'}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span
              className={`relative overflow-hidden px-3 py-1.5 rounded-[var(--radius-control)] text-xs font-semibold text-[var(--text-primary)] ${
                settings.navHighlightStyle === 'liquid-dither'
                  ? 'nav-liquid-dither'
                  : 'nav-minimal-ink'
              }`}
            >
              {settings.navHighlightStyle === 'liquid-dither' && (
                <>
                  <span className="nav-liquid-dither-grain" />
                  <span className="nav-liquid-dither-specular" />
                </>
              )}
              <span className="relative z-10">Active Nav</span>
            </span>
            <span className="px-3 py-1.5 text-xs font-semibold tactile-btn-primary">
              Primary CTA
            </span>
          </div>
        </div>
      </div>

      {/* 1. Font Pairing Selector + Custom Font Uploader (.woff2 / .ttf / .otf) */}
      <div className="p-4 rounded-[var(--radius-container)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
              <Type className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
              <span>
                {lang === 'id'
                  ? 'Pasangan Font & Unggah Font Kustom'
                  : 'Font Pairing & Custom Font Files'}
              </span>
            </p>
            <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
              {lang === 'id'
                ? 'Pilih pasangan bawaan atau unggah file .woff2, .ttf, atau .otf milik Anda (mis. Timeless Sans, Bobby Jones Soft, CC Evil Doings).'
                : 'Choose a studio pairing or load your own .woff2, .ttf, or .otf font files (Timeless Sans, Bobby Jones Soft, CC Evil Doings).'}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {FONT_PAIRS.map((pair) => {
            const isSelected = settings.fontPair === pair.id;
            return (
              <button
                key={pair.id}
                type="button"
                onClick={() => updateSettings({ fontPair: pair.id })}
                className={`p-3 rounded-[var(--radius-container)] text-left border transition-all tactile-press ${
                  isSelected
                    ? 'border-[var(--accent-6)] bg-[var(--accent-tint)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                    {pair.name}
                  </span>
                  {isSelected && (
                    <Check className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
                  )}
                </div>
                <p
                  className="text-base text-[var(--text-primary)] mt-1.5 truncate"
                  style={{ fontFamily: pair.displayStack }}
                >
                  {pair.previewDisplay}
                </p>
                <p
                  className="text-[11px] text-[var(--text-secondary)] mt-0.5 line-clamp-1"
                  style={{ fontFamily: pair.bodyStack }}
                >
                  {pair.subtitle}
                </p>
              </button>
            );
          })}
        </div>

        {/* Custom Font Uploader (.woff2 / .ttf / .otf) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
          {/* Body / UI Font Slot */}
          <div className="p-3 rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-[var(--text-primary)]">
                {lang === 'id'
                  ? 'Font UI / Body (Timeless Sans)'
                  : 'UI / Body Font (Timeless Sans)'}
              </p>
              <p className="text-[10px] text-[var(--text-secondary)] truncate mt-0.5">
                {settings.customBodyFont
                  ? settings.customBodyFont.fileName
                  : lang === 'id'
                    ? 'Belum ada file — mendukung .woff2, .ttf, .otf'
                    : 'No file loaded — accepts .woff2, .ttf, .otf'}
              </p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <input
                ref={bodyInputRef}
                type="file"
                accept=".woff2,.woff,.ttf,.otf"
                onChange={(e) => handleFontFile('body', e)}
                className="hidden"
              />
              <button
                type="button"
                disabled={uploadingSlot === 'body'}
                onClick={() => bodyInputRef.current?.click()}
                className="tactile-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium"
              >
                <Upload className="w-3 h-3" />
                <span>{uploadingSlot === 'body' ? '…' : lang === 'id' ? 'Unggah' : 'Load'}</span>
              </button>
              {settings.customBodyFont && (
                <button
                  type="button"
                  onClick={() => clearCustomFont('body')}
                  aria-label="Remove custom body font"
                  className="p-1.5 rounded-[var(--radius-sm)] text-[var(--text-tertiary)] hover:text-red-600 hover:bg-[var(--bg-surface-hover)]"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Display / Headline Font Slot */}
          <div className="p-3 rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-[var(--text-primary)]">
                {lang === 'id'
                  ? 'Font Judul (Bobby Jones / Evil Doings)'
                  : 'Display Font (Bobby Jones / Evil Doings)'}
              </p>
              <p className="text-[10px] text-[var(--text-secondary)] truncate mt-0.5">
                {settings.customDisplayFont
                  ? settings.customDisplayFont.fileName
                  : lang === 'id'
                    ? 'Belum ada file — mendukung .woff2, .ttf, .otf'
                    : 'No file loaded — accepts .woff2, .ttf, .otf'}
              </p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <input
                ref={displayInputRef}
                type="file"
                accept=".woff2,.woff,.ttf,.otf"
                onChange={(e) => handleFontFile('display', e)}
                className="hidden"
              />
              <button
                type="button"
                disabled={uploadingSlot === 'display'}
                onClick={() => displayInputRef.current?.click()}
                className="tactile-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium"
              >
                <Upload className="w-3 h-3" />
                <span>{uploadingSlot === 'display' ? '…' : lang === 'id' ? 'Unggah' : 'Load'}</span>
              </button>
              {settings.customDisplayFont && (
                <button
                  type="button"
                  onClick={() => clearCustomFont('display')}
                  aria-label="Remove custom display font"
                  className="p-1.5 rounded-[var(--radius-sm)] text-[var(--text-tertiary)] hover:text-red-600 hover:bg-[var(--bg-surface-hover)]"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 2. Studio Accent Color Presets + Custom Hex */}
      <div className="p-4 rounded-[var(--radius-container)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold text-[var(--text-primary)]">
              {lang === 'id' ? 'Warna Aksen Utama' : 'Studio Accent Color'}
            </p>
            <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
              {lang === 'id'
                ? 'Mengatur titik fokus, dither hidup, dan kilau ink pada navigasi.'
                : 'Drives focus accents, living dither tones, and navigation ink sheen.'}
            </p>
          </div>
          <label className="inline-flex items-center gap-2 px-2.5 py-1 rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px] cursor-pointer">
            <span className="text-[var(--text-secondary)]">Custom</span>
            <input
              type="color"
              value={
                settings.customAccentHex ||
                ACCENT_PRESETS.find((p) => p.id === settings.accentPresetId)?.lightHex ||
                '#d9411e'
              }
              onChange={(e) => updateSettings({ customAccentHex: e.target.value })}
              className="w-5 h-5 border-0 bg-transparent cursor-pointer p-0"
            />
          </label>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2">
          {ACCENT_PRESETS.map((preset) => {
            const active = !settings.customAccentHex && settings.accentPresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => updateSettings({ accentPresetId: preset.id, customAccentHex: null })}
                className={`p-2 rounded-[var(--radius-control)] border text-left transition-all tactile-press flex items-center gap-2 ${
                  active
                    ? 'border-[var(--accent-6)] bg-[var(--accent-tint)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)]'
                }`}
              >
                <span
                  className="w-4 h-4 rounded-full shrink-0 border border-black/15"
                  style={{ backgroundColor: preset.lightHex }}
                />
                <span className="text-[11px] font-medium text-[var(--text-primary)] truncate">
                  {preset.name.split(' ')[0]}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. Scale, Density & Surface Corner Radius */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        <div className="p-4 rounded-[var(--radius-container)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] space-y-3">
          <div>
            <p className="text-xs font-semibold text-[var(--text-primary)]">
              {lang === 'id' ? 'Skala Teks & Kepadatan UI' : 'Text Size & UI Density'}
            </p>
            <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
              {lang === 'id'
                ? 'Atur ukuran huruf dasar agar nyaman di layar kecil maupun monitor lebar.'
                : 'Tune base typography size and spatial breathing room.'}
            </p>
          </div>
          <TactileSegmented<UiDensity>
            layoutId="visual-studio-density"
            size="xs"
            fullWidth
            value={settings.uiDensity}
            onChange={(uiDensity) => updateSettings({ uiDensity })}
            options={[
              { value: 'compact', label: lang === 'id' ? 'Ringkas' : 'Compact' },
              { value: 'balanced', label: lang === 'id' ? 'Seimbang' : 'Balanced' },
              { value: 'spacious', label: lang === 'id' ? 'Lega' : 'Spacious' },
            ]}
          />
          <div className="space-y-1.5 pt-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[var(--text-secondary)]">
                {lang === 'id' ? 'Ukuran Font Dasar' : 'Base Font Size'}
              </span>
              <span className="font-mono font-semibold text-[var(--text-primary)] tabular-nums">
                {settings.baseFontSize}px
              </span>
            </div>
            <input
              type="range"
              min={12}
              max={15}
              step={0.5}
              value={settings.baseFontSize}
              onChange={(e) => updateSettings({ baseFontSize: Number(e.target.value) })}
              className="w-full tactile-range"
            />
          </div>
        </div>

        <div className="p-4 rounded-[var(--radius-container)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] space-y-3">
          <div>
            <p className="text-xs font-semibold text-[var(--text-primary)]">
              {lang === 'id' ? 'Radius Sudut & Sorotan Navigasi' : 'Corner Radius & Nav Highlight'}
            </p>
            <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
              {lang === 'id'
                ? 'Ubah ketajaman kartu serta gaya kaca cair pada menu aktif.'
                : 'Control surface geometry and active sidebar glass styling.'}
            </p>
          </div>
          <TactileSegmented<CornerRadiusPreset>
            layoutId="visual-studio-radius"
            size="xs"
            fullWidth
            value={settings.cornerRadius}
            onChange={(cornerRadius) => updateSettings({ cornerRadius })}
            options={[
              { value: 'sharp', label: lang === 'id' ? 'Tajam' : 'Sharp' },
              { value: 'tactile', label: 'Tactile' },
              { value: 'soft', label: lang === 'id' ? 'Halus' : 'Soft' },
            ]}
          />
          <TactileSegmented<NavHighlightStyle>
            layoutId="visual-studio-nav-style"
            size="xs"
            fullWidth
            value={settings.navHighlightStyle}
            onChange={(navHighlightStyle) => updateSettings({ navHighlightStyle })}
            options={[
              { value: 'liquid-dither', label: 'Liquid Glass + Dither' },
              { value: 'minimal-ink', label: 'Minimal Ink' },
            ]}
          />
        </div>
      </div>

      {/* 4. Living Overview Dither & Hover Marquee Running Text */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        <div className="p-4 rounded-[var(--radius-container)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-[var(--text-primary)]">
                {lang === 'id' ? 'Dither Hidup di Overview' : 'Living Overview Dither'}
              </p>
              <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                {lang === 'id'
                  ? 'Tekstur halftone Bayer bergerak lembut di header Overview.'
                  : 'Animated Bayer 4×4 halftone ridges flowing across Overview.'}
              </p>
            </div>
            <input
              type="checkbox"
              checked={settings.ditherEnabled}
              onChange={(e) => updateSettings({ ditherEnabled: e.target.checked })}
              className="w-4 h-4 accent-[var(--accent-primary)]"
            />
          </div>

          <div
            className={`space-y-2.5 ${!settings.ditherEnabled ? 'opacity-45 pointer-events-none' : ''}`}
          >
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-[var(--text-secondary)]">
                  {lang === 'id' ? 'Kecepatan Gerak' : 'Motion Speed'}
                </span>
                <span className="font-mono text-[var(--text-primary)] tabular-nums">
                  {settings.ditherSpeed.toFixed(1)}×
                </span>
              </div>
              <input
                type="range"
                min={0.4}
                max={2.5}
                step={0.1}
                value={settings.ditherSpeed}
                onChange={(e) => updateSettings({ ditherSpeed: Number(e.target.value) })}
                className="w-full tactile-range"
              />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-[var(--text-secondary)]">
                  {lang === 'id' ? 'Intensitas Grain' : 'Grain Intensity'}
                </span>
                <span className="font-mono text-[var(--text-primary)] tabular-nums">
                  {Math.round(settings.ditherIntensity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.25}
                max={1.0}
                step={0.05}
                value={settings.ditherIntensity}
                onChange={(e) => updateSettings({ ditherIntensity: Number(e.target.value) })}
                className="w-full tactile-range"
              />
            </div>
          </div>
        </div>

        <div className="p-4 rounded-[var(--radius-container)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-[var(--text-primary)]">
                {lang === 'id' ? 'Running Text saat Hover' : 'Hover Running Text (Marquee)'}
              </p>
              <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                {lang === 'id'
                  ? 'Judul proyek atau menu yang terpotong otomatis berjalan saat diarahkan kursor.'
                  : 'Clipped sidebar items and headers scroll smoothly on hover or focus.'}
              </p>
            </div>
            <input
              type="checkbox"
              checked={settings.marqueeEnabled}
              onChange={(e) => updateSettings({ marqueeEnabled: e.target.checked })}
              className="w-4 h-4 accent-[var(--accent-primary)]"
            />
          </div>

          <div className={!settings.marqueeEnabled ? 'opacity-45 pointer-events-none' : ''}>
            <p className="text-[11px] text-[var(--text-secondary)] mb-1.5">
              {lang === 'id' ? 'Kecepatan Geser' : 'Glide Speed'}
            </p>
            <TactileSegmented<MarqueeSpeed>
              layoutId="visual-studio-marquee-speed"
              size="xs"
              fullWidth
              value={settings.marqueeSpeed}
              onChange={(marqueeSpeed) => updateSettings({ marqueeSpeed })}
              options={[
                { value: 'slow', label: lang === 'id' ? 'Santai' : 'Slow' },
                { value: 'normal', label: 'Normal' },
                { value: 'brisk', label: lang === 'id' ? 'Cepat' : 'Brisk' },
              ]}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
