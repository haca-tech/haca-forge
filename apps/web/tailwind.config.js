/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      // Plus Jakarta Sans is loaded by the Google Fonts link in index.html (300–800).
      // Before this, `font-sans` on <body> resolved to Tailwind's system stack and the
      // `body { font-family }` rule in index.css never applied.
      fontFamily: {
        sans: [
          '"Plus Jakarta Sans"',
          'ui-sans-serif',
          'system-ui',
          'sans-serif',
          '"Apple Color Emoji"',
          '"Segoe UI Emoji"',
          '"Segoe UI Symbol"',
          '"Noto Color Emoji"',
        ],
      },
      colors: {
        canvas: {
          start: '#f3f5f9',
          mid: '#eef1f8',
          end: '#e8ecf4',
        },
        brand: {
          purple: '#7a6af6',
          indigo: '#4f46e5',
          dark: '#0d0e12',
          light: '#f8fafc',
        },
        text: {
          primary: '#111827',
          secondary: '#6b7280',
          muted: '#9ca3af',
        },
        // Retheme tokens (defined in src/index.css :root)
        ui: {
          canvas: 'rgb(var(--ui-canvas-rgb) / <alpha-value>)',
          'canvas-deep': 'rgb(var(--ui-canvas-deep-rgb) / <alpha-value>)',
          panel: 'var(--ui-panel)',
          'panel-border': 'var(--ui-panel-border)',
          card: 'rgb(var(--ui-card-rgb) / <alpha-value>)',
          'card-hover': 'rgb(var(--ui-card-hover-rgb) / <alpha-value>)',
          inset: 'rgb(var(--ui-inset-rgb) / <alpha-value>)',
          line: 'var(--ui-line)',
          'line-mid': 'var(--ui-line-mid)',
          'line-strong': 'var(--ui-line-strong)',
          ink: 'rgb(var(--ui-ink-rgb) / <alpha-value>)',
          text: 'rgb(var(--ui-text-rgb) / <alpha-value>)',
          muted: 'rgb(var(--ui-muted-rgb) / <alpha-value>)',
          blue: 'rgb(var(--ui-blue-rgb) / <alpha-value>)',
          'blue-soft': 'rgb(var(--ui-blue-soft-rgb) / <alpha-value>)',
          coral: 'rgb(var(--ui-coral-rgb) / <alpha-value>)',
          'coral-soft': 'rgb(var(--ui-coral-soft-rgb) / <alpha-value>)',
          accent: 'rgb(var(--ui-accent-rgb) / <alpha-value>)',
          'accent-ink': 'rgb(var(--ui-accent-ink-rgb) / <alpha-value>)',
          rail: 'rgb(var(--ui-rail-rgb) / <alpha-value>)',
          'rail-icon': 'rgb(var(--ui-rail-icon-rgb) / <alpha-value>)',
        },
        // Dashboard Planned work (docs/design): the Planned work calendar reads these.
        ds: {
          soft: 'var(--ds-soft)',
          quiet: 'var(--ds-quiet)',
          ink: 'var(--ds-ink)',
          muted: 'var(--ds-muted)',
          line: 'var(--ds-line)',
          violet: 'var(--ds-violet)',
          done: 'var(--ds-done)',
          progress: 'var(--ds-progress)',
          notdone: 'var(--ds-notdone)',
        },
      },
      fontSize: {
        // Dashboard Planned work: its section title (18/700, as other section titles).
        'ds-section': ['18px', { lineHeight: '1.3', fontWeight: '700', letterSpacing: '-0.01em' }],
      },
      // Phase UI-S: every radius and shadow reads a token in src/index.css. The legacy names
      // (card, modal, glass, glass-hover, modal-glass, pill) point at the matching token.
      borderRadius: {
        card: 'var(--ui-radius-card)',
        modal: 'var(--ui-radius-panel)',
        'ui-panel': 'var(--ui-radius-panel)',
        'ui-card': 'var(--ui-radius-card)',
        'ui-inner': 'var(--ui-radius-inner)',
        'ui-control': 'var(--ui-radius-control)',
        'ui-pill': 'var(--ui-radius-pill)',
        // Dashboard Planned work radii: the app's ui radii (tags and chips round; tiles as controls; grid days inner; the panel 20px).
        'ds-tag': 'var(--ui-radius-pill)',
        'ds-tile': 'var(--ui-radius-control)',
        'ds-cell': 'var(--ui-radius-inner)',
        'ds-chip': 'var(--ui-radius-pill)',
        'ds-panel': 'var(--ui-radius-panel)',
      },
      boxShadow: {
        'ui-panel': 'var(--ui-shadow-panel)',
        'ui-card': 'var(--ui-shadow-card)',
        'ui-raised': 'var(--ui-shadow-raised)',
        'ui-modal': 'var(--ui-shadow-modal)',
        glass: 'var(--ui-shadow-card)',
        'glass-hover': 'var(--ui-shadow-card)',
        'modal-glass': 'var(--ui-shadow-raised)',
        pill: 'var(--ui-shadow-card)',
        'ds-card': 'var(--ds-shadow-card)',
        'ds-selected': '0 0 0 2px var(--ds-ink)', // the selected day column
      },
    },
  },
  plugins: [],
};
