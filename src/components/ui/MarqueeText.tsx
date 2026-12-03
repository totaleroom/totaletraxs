import React, { useEffect, useRef, useState } from 'react';
import { useVisualStudio } from '../../context/VisualStudioContext';

interface MarqueeTextProps {
  children: React.ReactNode;
  className?: string;
  /** Optional explicit text string for title tooltip fallback when truncated */
  title?: string;
}

/**
 * Overflow-aware running text (hover / focus marquee).
 * Measures whether content exceeds its container width via ResizeObserver;
 * when overflowing, hovering or focusing glides the clipped label smoothly
 * with soft edge masks. Labels that already fit remain completely static.
 */
export const MarqueeText: React.FC<MarqueeTextProps> = ({
  children,
  className = '',
  title,
}) => {
  const { settings } = useVisualStudio();
  const containerRef = useRef<HTMLSpanElement | null>(null);
  const contentRef = useRef<HTMLSpanElement | null>(null);
  const [overflowPx, setOverflowPx] = useState(0);

  useEffect(() => {
    const container = containerRef.current;
    const content = contentRef.current;
    if (!container || !content) return;

    const measure = () => {
      const diff = Math.ceil(content.scrollWidth - container.clientWidth);
      setOverflowPx(diff > 3 ? diff : 0);
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(container);
    ro.observe(content);
    const mo = new MutationObserver(measure);
    mo.observe(content, { childList: true, characterData: true, subtree: true });
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }, []);

  const isOverflowing = overflowPx > 0 && settings.marqueeEnabled;
  const pxPerSec =
    settings.marqueeSpeed === 'slow'
      ? 26
      : settings.marqueeSpeed === 'brisk'
      ? 56
      : 38;
  const travelPx = overflowPx + 18;
  const durationSec = Math.max(2.6, Math.min(12, travelPx / pxPerSec));

  return (
    <span
      ref={containerRef}
      title={overflowPx > 0 ? title || (typeof children === 'string' ? children : undefined) : undefined}
      className={`marquee-shell ${isOverflowing ? 'is-overflowing' : ''} ${className}`}
      style={
        isOverflowing
          ? ({
              '--marquee-shift': `-${travelPx}px`,
              '--marquee-duration': `${durationSec.toFixed(2)}s`,
            } as React.CSSProperties)
          : undefined
      }
    >
      <span ref={contentRef} className="marquee-track">
        {children}
      </span>
    </span>
  );
};
