import '@testing-library/jest-dom';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { BRAND } from '@mmp/shared';
import { BrandLogo, lockupWidth } from '../BrandLogo';

describe('BrandLogo', () => {
  it("'full' shows the lockup with the brand alt text, the size's height and a reserved width", () => {
    render(<BrandLogo size="lg" />);
    const img = screen.getByRole('img', { name: BRAND.logoAlt });
    expect(img).toHaveAttribute('src', BRAND.lockup);
    expect(img).toHaveStyle({ height: '48px' });
    expect(img).toHaveAttribute('height', '48');
    expect(img).toHaveAttribute('width', String(lockupWidth(48)));
  });

  it.each([
    ['xs', 20],
    ['sm', 24],
    ['md', 32],
    ['lg', 48],
  ] as const)("'full' size %s is %ipx tall", (size, px) => {
    render(<BrandLogo size={size} />);
    expect(screen.getByTestId('brand-logo-full')).toHaveStyle({ height: `${px}px` });
  });

  it("'mark' shows mark.svg, square, with the name for screen readers only", () => {
    render(<BrandLogo variant="mark" size="sm" />);
    const img = screen.getByTestId('brand-logo-mark').querySelector('img')!;
    expect(img).toHaveAttribute('src', BRAND.mark);
    expect(img).toHaveAttribute('aria-hidden', 'true');
    expect(img).toHaveAttribute('width', '24');
    expect(img).toHaveAttribute('height', '24');
    expect(screen.getByText(BRAND.name)).toHaveClass('sr-only');
  });

  it('invert switches to the white lockup and the inverted mark, with no CSS filter', () => {
    const { rerender, container } = render(<BrandLogo invert />);
    expect(screen.getByTestId('brand-logo-full')).toHaveAttribute('src', BRAND.lockupWhite);
    rerender(<BrandLogo variant="mark" invert />);
    expect(screen.getByTestId('brand-logo-mark').querySelector('img')).toHaveAttribute('src', BRAND.markInverted);
    for (const el of Array.from(container.querySelectorAll('*'))) {
      expect(el.className.toString()).not.toMatch(/\binvert\b|filter/);
      expect((el as HTMLElement).style.filter).toBe('');
    }
  });

  it('without invert, no white or inverted file and no filter', () => {
    const { container } = render(<BrandLogo />);
    expect(container.innerHTML).not.toMatch(/white|inverted|invert|filter/);
  });
});
