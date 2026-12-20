import localFont from 'next/font/local';

/**
 * Favor Sans 400/700 for all UI text and Favorvetica Bold for page titles, date numerals and the
 * brand wordmark. Files are copied unchanged from the stamped prototype into public/fonts/favor.
 * tokens.css reads the variables in --f-ui and --f-display.
 */
export const favorSans = localFont({
  src: [
    { path: '../../../public/fonts/favor/FavorSans.otf', weight: '400', style: 'normal' },
    { path: '../../../public/fonts/favor/FavorSans-Bold.otf', weight: '700', style: 'normal' },
  ],
  variable: '--font-favor-sans',
  display: 'swap',
  fallback: ['Arial', 'sans-serif'],
});

export const favorvetica = localFont({
  src: [{ path: '../../../public/fonts/favor/Favorvetica-Bold.otf', weight: '700', style: 'normal' }],
  variable: '--font-favorvetica',
  display: 'swap',
  fallback: ['Arial', 'sans-serif'],
});

/**
 * Inter for the text people type in the activity editor, the grid and compare table by default, and
 * the Timeline when someone picks it with the Font button (issue 322): Inter Medium stands in for
 * regular so it reads as black beside Favor Sans, Inter Bold for bold. Not preloaded: the Timeline,
 * the first screen, keeps the Favor type unless Inter is picked.
 */
export const inter = localFont({
  src: [
    { path: '../../../public/fonts/inter/Inter-Medium.woff2', weight: '400', style: 'normal' },
    { path: '../../../public/fonts/inter/Inter-Bold.woff2', weight: '700', style: 'normal' },
  ],
  variable: '--font-inter',
  display: 'swap',
  preload: false,
  fallback: ['Arial', 'sans-serif'],
});

/** Class names that define the font variables; put them on the V3 root element. */
export const v3FontVariables = `${favorSans.variable} ${favorvetica.variable} ${inter.variable}`;
