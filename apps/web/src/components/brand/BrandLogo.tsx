import React from 'react';
import { BRAND } from '@mmp/shared';

export type BrandLogoSize = 'sm' | 'md' | 'lg';

/** Logo height in px. The width follows the image (auto). */
export const BRAND_LOGO_HEIGHT: Record<BrandLogoSize, number> = { sm: 24, md: 32, lg: 48 };
/** The compact logo has no padding or tagline, so it is shorter for the same visual weight. */
export const BRAND_COMPACT_HEIGHT: Record<BrandLogoSize, number> = { sm: 18, md: 22, lg: 28 };

interface BrandLogoProps {
  size?: BrandLogoSize;
  /** 'full': the logo with the tagline. 'compact': one line, for the app header. 'mark': the square H icon, for narrow headers. */
  variant?: 'full' | 'compact' | 'mark';
  /** Light logo for dark surfaces. */
  invert?: boolean;
  className?: string;
}

/** The product logo. The only place the logo file and its alt text are used. */
export const BrandLogo: React.FC<BrandLogoProps> = ({ size = 'md', variant = 'full', invert = false, className = '' }) => {
  const height = BRAND_LOGO_HEIGHT[size];
  const tone = invert ? ' invert' : '';
  if (variant === 'mark') {
    return (
      <span className={`inline-flex shrink-0 ${className}`.trim()} data-testid="brand-logo-mark">
        <img src="/favicon.svg" alt="" aria-hidden="true" width={height} height={height} className={`block${tone}`} style={{ width: height, height }} />
        <span className="sr-only">{BRAND.name}</span>
      </span>
    );
  }
  if (variant === 'compact') {
    const compactHeight = BRAND_COMPACT_HEIGHT[size];
    return (
      <img
        src={BRAND.logoCompact}
        alt={BRAND.logoAlt}
        height={compactHeight}
        data-testid="brand-logo-compact"
        className={`block w-auto max-w-full object-contain${tone} ${className}`.trim()}
        style={{ height: compactHeight }}
      />
    );
  }
  return (
    <img
      src={BRAND.logo}
      alt={BRAND.logoAlt}
      height={height}
      data-testid="brand-logo-full"
      // max-w-full + object-contain: on a narrow screen it scales down instead of overflowing.
      className={`block w-auto max-w-full object-contain${tone} ${className}`.trim()}
      style={{ height }}
    />
  );
};
