// The product name and brand files, in one place. Web and API import it; never hardcode the name or a brand path.
// The mark is "Tile H": seven white rounded tiles forming an H on a black rounded square.
// The files live in apps/web/public; never edit or regenerate them in code.
export const BRAND = {
  name: 'HACA Team-Space',
  fullName: 'HACA Team-Space | Marketing OS',
  tagline: 'Marketing OS',
  /** The installed app's name (manifest name and short_name, iOS home screen, installed window title). */
  appName: 'Team-Space',
  /** The Tile H on its own (black square, white tiles). Same file as /favicon.svg. */
  mark: '/brand/mark.svg',
  /** The Tile H for dark surfaces (white square, black tiles). */
  markInverted: '/brand/mark-inverted.svg',
  /** Mark + wordmark, for light surfaces: header, sign-in, print, emails. 1203 x 128 px. */
  lockup: '/brand/haca-teamspace-lockup.png',
  /** The lockup for dark surfaces. */
  lockupWhite: '/brand/haca-teamspace-lockup-white.png',
  /** Wordmark only, without the mark. 1035 x 128 px. */
  logo: '/brand/haca-teamspace-logo.png',
  logoWhite: '/brand/haca-teamspace-logo-white.png',
  /** Width / height of the lockup file, so its box can be reserved before it loads. */
  lockupAspect: 1203 / 128,
  logoAlt: 'HACA Team-Space — Marketing OS',
} as const;
