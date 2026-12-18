import { useEffect } from 'react';
import { BRAND } from '@mmp/shared';

/** "<Page> · HACA Team-Space", or the full product name when there is no page name. */
export function pageTitle(page?: string | null): string {
  const name = String(page ?? '').trim();
  return name ? `${name} · ${BRAND.name}` : BRAND.fullName;
}

/** Sets the browser tab title for the current page. */
export function usePageTitle(page?: string | null): void {
  useEffect(() => {
    document.title = pageTitle(page);
  }, [page]);
}
