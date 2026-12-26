import { useEffect } from 'react';
import { BRAND } from '@mmp/shared';
import { isStandalone } from './useInstallApp';

/**
 * In a browser tab: "<Page> · HACA Team-Space", or the full product name when there is no page name.
 * In the installed app (no browser bar): "<Page> · Team-Space", or just "Team-Space".
 */
export function pageTitle(page?: string | null, installed: boolean = isStandalone()): string {
  const name = String(page ?? '').trim();
  if (installed) return name ? `${name} · ${BRAND.appName}` : BRAND.appName;
  return name ? `${name} · ${BRAND.name}` : BRAND.fullName;
}

/** Sets the window title for the current page. */
export function usePageTitle(page?: string | null): void {
  useEffect(() => {
    document.title = pageTitle(page);
  }, [page]);
}
