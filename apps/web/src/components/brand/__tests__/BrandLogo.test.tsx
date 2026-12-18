import '@testing-library/jest-dom';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { BRAND } from '@mmp/shared';
import { BrandLogo } from '../BrandLogo';

describe('BrandLogo', () => {
  it("'full' shows the logo file with the brand alt text and the size's height", () => {
    render(<BrandLogo size="lg" />);
    const img = screen.getByRole('img', { name: BRAND.logoAlt });
    expect(img).toHaveAttribute('src', BRAND.logo);
    expect(img).toHaveStyle({ height: '48px' });
    expect(img).not.toHaveClass('invert');
  });

  it("'mark' shows the square icon with the name for screen readers only", () => {
    render(<BrandLogo variant="mark" size="sm" />);
    const mark = screen.getByTestId('brand-logo-mark');
    expect(mark.querySelector('img')).toHaveAttribute('src', '/favicon.svg');
    expect(mark.querySelector('img')).toHaveAttribute('aria-hidden', 'true');
    const label = screen.getByText(BRAND.name);
    expect(label).toHaveClass('sr-only');
  });

  it('invert adds the invert class on both variants', () => {
    const { rerender } = render(<BrandLogo invert />);
    expect(screen.getByTestId('brand-logo-full')).toHaveClass('invert');
    rerender(<BrandLogo variant="mark" invert />);
    expect(screen.getByTestId('brand-logo-mark').querySelector('img')).toHaveClass('invert');
  });
});
