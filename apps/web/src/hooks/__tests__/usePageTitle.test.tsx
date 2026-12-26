import { describe, it, expect, afterEach, vi } from 'vitest';
import { render } from '@testing-library/react';
import { BRAND } from '@mmp/shared';
import { pageTitle, usePageTitle } from '../usePageTitle';

const Page = ({ name }: { name?: string }) => {
  usePageTitle(name);
  return null;
};

/** display-mode: standalone matches (the installed app) or not (a browser tab). */
const setInstalled = (installed: boolean) => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: installed && query === '(display-mode: standalone)',
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
};

afterEach(() => {
  vi.unstubAllGlobals();
  document.title = '';
});

describe('usePageTitle', () => {
  it('in a browser tab: "<Page> · HACA Team-Space"', () => {
    setInstalled(false);
    render(<Page name="Dashboard" />);
    expect(document.title).toBe('Dashboard · HACA Team-Space');
    expect(document.title).toBe(`Dashboard · ${BRAND.name}`);
  });

  it('in the installed app: "<Page> · Team-Space"', () => {
    setInstalled(true);
    render(<Page name="Dashboard" />);
    expect(document.title).toBe('Dashboard · Team-Space');
  });

  it('with no page name: the full product name in a tab, "Team-Space" when installed', () => {
    expect(pageTitle(null, false)).toBe(BRAND.fullName);
    expect(pageTitle('  ', true)).toBe('Team-Space');
  });

  it('iOS home-screen app (navigator.standalone) counts as installed', () => {
    setInstalled(false);
    vi.stubGlobal('navigator', { ...navigator, standalone: true });
    render(<Page name="My Work" />);
    expect(document.title).toBe('My Work · Team-Space');
  });
});
