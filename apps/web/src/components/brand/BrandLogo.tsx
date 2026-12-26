import React from 'react';
import { BRAND } from '@mmp/shared';

export type BrandLogoSize = 'xs' | 'sm' | 'md' | 'lg';

/** Logo height in px. The width follows the image. */
/** xs: the lockup in the desktop header (about 188 x 20). */
export const BRAND_LOGO_HEIGHT: Record<BrandLogoSize, number> = { xs: 20, sm: 24, md: 32, lg: 48 };

/** Width the lockup takes at a height, from the file's aspect ratio. */
export const lockupWidth = (height: number) => Math.round(height * BRAND.lockupAspect);

interface BrandLogoProps {
  size?: BrandLogoSize;
  /** 'full': the lockup (Tile H mark + wordmark). 'mark': the square Tile H, for narrow headers. */
  variant?: 'full' | 'mark';
  /** For dark surfaces: the white lockup or the inverted mark. */
  invert?: boolean;
  className?: string;
}

/** The product logo. The only place the logo files and their alt text are used in the web app. */
export const BrandLogo: React.FC<BrandLogoProps> = ({ size = 'md', variant = 'full', invert = false, className = '' }) => {
  const height = BRAND_LOGO_HEIGHT[size];
  if (variant === 'mark') {
    return (
      <span className={`inline-flex shrink-0 ${className}`.trim()} data-testid="brand-logo-mark">
        <img
          src={invert ? BRAND.markInverted : BRAND.mark}
          alt=""
          aria-hidden="true"
          width={height}
          height={height}
          className="block"
          style={{ width: height, height }}
        />
        <span className="sr-only">{BRAND.name}</span>
      </span>
    );
  }
  return (
    <img
      src={invert ? BRAND.lockupWhite : BRAND.lockup}
      alt={BRAND.logoAlt}
      // width + height reserve the box before the file loads (no layout shift).
      width={lockupWidth(height)}
      height={height}
      data-testid="brand-logo-full"
      // max-w-full + object-contain: on a narrow screen it scales down instead of overflowing.
      className={`block w-auto max-w-full object-contain ${className}`.trim()}
      style={{ height }}
    />
  );
};
