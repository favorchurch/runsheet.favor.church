// Runsheet V3 tokens (SPEC section 3). Values live in src/v3/styles/tokens.css; the theme only
// points at those CSS variables, so the two cannot drift. src/v3/ui/__tests__/tokens.test.ts checks both.
const v3Var = (names) => Object.fromEntries(names.map(([key, cssVar]) => [key, `var(--${cssVar})`]));

const V3_COLORS = v3Var(
  [
    'bg', 'sunk', 'surface', 'ink', 'muted', 'rule', 'rule-2', 'accent', 'accent-text', 'accent-soft', 'link',
    'focus', 'focus-on-dark', 'ok', 'warn', 'bad', 'ok-soft', 'warn-soft', 'bad-soft', 'nav-bg', 'nav-ink',
    'nav-muted', 'nav-cur', 'nav-rule', 'p-hover', 'warn-on-dark', 'bad-on-dark', 'link-on-dark',
  ].map((name) => [name, name]),
);
const V3_FONT_SIZE = v3Var(['xs', 's', 'm', 'b', 'l', 'xl', '2xl', '3xl'].map((k) => [`v3-${k}`, `t-${k}`]));
const V3_SPACING = v3Var(['1', '2', '3', '4', '5', '6', '7'].map((k) => [`v3-${k}`, `s${k}`]));

/** @type {import('tailwindcss').Config} */
module.exports = {
  mode: 'jit',
  important: true,
  content: ['./public/**/*.html', './src/**/*.{js,jsx,ts,tsx,mdx}'],
  theme: {
    fontFamily: {
      display: [
        '"Alte Haas Grotesk"',
        'Helvetica',
        'Arial',
        'system-ui',
        'sans-serif',
      ],
      ui: ['Manrope', 'system-ui', 'sans-serif'],
      micro: ['Inter', 'sans-serif'],
      inter: ['Inter', 'sans-serif'],
      sans: ['Manrope', 'Helvetica', 'Arial', 'system-ui', 'sans-serif'],
    },
    extend: {
      fontFamily: {
        'v3-display': 'var(--f-display)',
        'v3-ui': 'var(--f-ui)',
      },
      fontSize: V3_FONT_SIZE,
      spacing: { ...V3_SPACING, 'v3-touch': 'var(--touch)' },
      borderRadius: { 'v3-control': 'var(--r1)', 'v3-surface': 'var(--r2)', 'v3-round': 'var(--r-round)' },
      outlineWidth: { 'v3-ring': 'var(--ring)' },
      outlineOffset: { 'v3-ring': 'var(--ring-offset)' },
      boxShadow: { v3: 'var(--shadow)' },
      colors: {
        v3: V3_COLORS,
        // Standard Design System Nomenclature
        indigo: { DEFAULT: '#4036d2', light: '#646cff' },
        steel: { DEFAULT: '#525252' },
        hairline: { DEFAULT: '#E0E0E0' },
        graphite: { DEFAULT: '#303030' },
        status: {
          blue: { bg: '#E0E7FF', fg: '#4036d2' },
          green: { bg: '#E6FAEB', fg: '#007C00' },
          yellow: { bg: '#FFF6D6', fg: '#8A6A00' },
          red: { bg: '#FFE2E2', fg: '#C0212B' },
          orange: { bg: '#FFE7D2', fg: '#B0530A' },
          gray: { bg: '#E5E7EB', fg: '#525252' },
        },
        
        // Legacy Aliases
        blue: { DEFAULT: '#4036d2' },
        lightblue: { DEFAULT: '#646cff' },
        lightgray: { DEFAULT: '#525252' },
        white: { DEFAULT: '#FFFFFF' },
        whitish: { DEFAULT: '#E0E0E0' },
        gray: {
          DEFAULT: '#6A6A6A',
          50: '#f9f9f9',
          100: '#f2f2f2',
          200: '#e0e0e0',
          300: '#c6c6c6',
          400: '#8d8d8d',
          500: '#6A6A6A',
          600: '#515151',
          700: '#3b3b3b',
          800: '#262626',
          900: '#121212',
        },
        dark: { DEFAULT: '#303030' },
        black: { DEFAULT: '#000000' },
        orange: {
          DEFAULT: '#F57C13'
        },
        rock: {
          DEFAULT: '#ee7725'
        },
        teal: { DEFAULT: '#14B8A6' },
        red: { DEFAULT: '#FF0000' },
      },
    },
  },
  plugins: [require('@tailwindcss/aspect-ratio')],
};
