import localFont from 'next/font/local';

/**
 * Favor Sans 400/700 for all UI text (including the rail wordmark) and Favorvetica Bold for h1
 * page titles and date numerals only. Files are copied unchanged from the stamped prototype into public/fonts/favor.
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

/** Class names that define both font variables; put them on the V3 root element. */
export const v3FontVariables = `${favorSans.variable} ${favorvetica.variable}`;
