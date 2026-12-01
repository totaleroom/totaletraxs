import React from 'react';
import { motion } from 'motion/react';
import { useVisualStudio } from '../../context/VisualStudioContext';

interface LiquidDitherNavHighlightProps {
  layoutId: string;
  roundedClass?: string;
}

/**
 * Liquid Glass + Thin Internal Dither Ink active navigation highlight.
 * Inspired by frosted translucent lens surfaces with a delicate micro-halftone
 * ink veil nestled softly inside the capsule. Falls back cleanly to a subtle
 * minimal ink surface when configured in Settings → Visual Studio.
 */
export const LiquidDitherNavHighlight: React.FC<LiquidDitherNavHighlightProps> = ({
  layoutId,
  roundedClass = 'rounded-[8px]',
}) => {
  const { settings } = useVisualStudio();
  const isGlassDither = settings.navHighlightStyle === 'liquid-dither';

  return (
    <motion.span
      layoutId={layoutId}
      transition={{ type: 'spring', stiffness: 460, damping: 34, mass: 0.72 }}
      aria-hidden="true"
      className={`absolute inset-0 pointer-events-none overflow-hidden ${roundedClass} ${
        isGlassDither ? 'nav-liquid-dither' : 'nav-minimal-ink'
      }`}
    >
      {isGlassDither && (
        <>
          {/* Fine internal Bayer halftone dither ink wash concentrated gently on the trailing/leading glass edge */}
          <span className="nav-liquid-dither-grain" />
          {/* Crisp top specular refraction edge */}
          <span className="nav-liquid-dither-specular" />
        </>
      )}
    </motion.span>
  );
};
