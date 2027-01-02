/* eslint-disable @typescript-eslint/no-var-requires */
const { entries } = require('lodash');

const PDF_EXPORT_TRACE_INCLUDES = [
  './public/fonts/**/*',
  './node_modules/.pnpm/pdfkit@*/node_modules/pdfkit/js/standard-fonts/**/*',
  './node_modules/.pnpm/pdfkit@*/node_modules/pdfkit/js/data/**/*',
];

// `next dev` needs eval for Fast Refresh and its source maps. Production code never calls eval or
// new Function, so the production policy leaves 'unsafe-eval' out. 'unsafe-inline' stays: Next
// injects inline scripts for hydration and there is no nonce setup.
const SCRIPT_SRC = [
  "'self'",
  "'unsafe-inline'",
  ...(process.env.NODE_ENV === 'production' ? [] : ["'unsafe-eval'"]),
  'https://www.googletagmanager.com',
].join(' ');

/** The addresses that answer with their own policy, framing and referrer headers. */
const OWN_HEADERS_PATHS = 'connect-ai/allow|connect-ai/confirm/[^/]+|api/mcp-auth/authorize';

const SITE_HEADERS = [
  // security headers
  {
    key: 'Referrer-Policy',
    value: 'no-referrer-when-downgrade',
  },
  {
    key: 'X-Content-Type-Options',
    value: 'nosniff',
  },
  {
    key: 'X-Frame-Options',
    value: 'sameorigin',
  },
  {
    key: 'X-XSS-Protection',
    value: '1; mode=block',
  },
  {
    key: 'X-Robots-Tag',
    value: 'noindex',
  },
  {
    key: 'Permissions-Policy',
    value: 'geolocation=(self "https://*.favor.church"), microphone=()',
  },
  {
    key: 'Strict-Transport-Security',
    value: 'max-age=31536000; includeSubdomains; preload',
  },
  {
    key: 'Content-Security-Policy',
    value: `default-src 'self'; img-src 'self' data: https:; script-src ${SCRIPT_SRC}; style-src 'self' 'unsafe-inline'; font-src 'self' data:; connect-src 'self' https:; frame-ancestors 'self'; frame-src 'self' https://www.youtube-nocookie.com https://www.youtube.com https://youtube.com https://calendar.google.com https://connectsignups.favor.church https://preview.connectsignups.favor.church https://connect-signups--preview.rico-favor.deno.net`,
  },
];

// Only on the preview branch: this host can be open without Vercel's login, so its build stops unless
// both Rock addresses name preview Rock.
if (process.env.VERCEL_GIT_COMMIT_REF === 'preview') {
  const hosts = [process.env.NEXT_PUBLIC_ROCK_API_URL, process.env.ROCK_API_URL].filter(Boolean).map((url) => {
    try {
      return new URL(url.trim()).host;
    } catch {
      return 'not an address';
    }
  });
  if (hosts.length === 0 || hosts.some((host) => host !== 'rock-preview.favor.church')) {
    throw new Error('The preview branch must use preview Rock.');
  }
  console.log(`Rock address check: ${hosts.length} of ${hosts.length} name preview Rock.`);
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  env: {
    AUTH0_BASE_URL:
      process.env.VERCEL_URL && !process.env.AUTH0_BASE_URL
        ? `https://${process.env.VERCEL_URL}`
        : process.env.AUTH0_BASE_URL,
  },
  reactStrictMode: true,
  outputFileTracingIncludes: {
    // pdfkit loads its built-in fonts via a dynamic `require('#standard-fonts/…')` that
    // file tracing cannot follow, so without these the Vercel function throws MODULE_NOT_FOUND.
    '/api/runsheet-export/**/*': PDF_EXPORT_TRACE_INCLUDES,
    '/api/runsheet-export': PDF_EXPORT_TRACE_INCLUDES,
    // V3 renders the PDF in the exportServicePdf server action, which runs in the function of the
    // page that bundles it. Without the fonts there, an export kills that function's process and
    // every request it is serving fails, which the browser shows as a client-side exception.
    '/services/**/*': PDF_EXPORT_TRACE_INCLUDES,
    // Next matches these keys unanchored, so '/runsheet' also adds the fonts to /api/runsheet-notes*.
    // No glob can match /runsheet without matching inside those routes; the cost is bundle size only.
    '/runsheet': PDF_EXPORT_TRACE_INCLUDES,
    '/dev/v3/**/*': PDF_EXPORT_TRACE_INCLUDES,
  },
  experimental: {
    // A tab revisited within 2 minutes renders from the client router cache. Own edits
    // are invalidated by the server actions that write (revalidatePath), so they show at once.
    // `static` is how long a full prefetch (the Runsheet tab's) is used: kept at 2 minutes too, so a
    // prefetched tab never opens the service that was current more than 2 minutes ago.
    staleTimes: { dynamic: 120, static: 120 },
    optimizePackageImports: [
      'lodash',
      'react-icons'
    ]
  },
  logging: {
    fetches: {
      fullUrl: true,
    },
  },
  compiler: {
    removeConsole: process.env.NODE_ENV === 'production' ? { exclude: ['error', 'warn', 'info'] } : false,
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'picsum.photos',
        port: '',
        pathname: '/**',
      },
      /*
      {
        protocol: 'https',
        hostname: '**.vercel-storage.com', // Vercel blob host
      }
      */
    ],
  },
  // add security headers etc
  async headers() {
    return [
      {
        // Favor App sign-in sheet (iOS webcredentials). The file has no extension, so
        // without this Next serves it as application/octet-stream and Apple ignores it.
        source: '/.well-known/apple-app-site-association',
        headers: [{ key: 'Content-Type', value: 'application/json' }],
      },
      // The consent and confirm pages, and the address that leads to the first, send their own policy, framing and referrer headers. A
      // header set here would take the place of theirs, so these three are left off them.
      { source: `/((?!(?:${OWN_HEADERS_PATHS})/?$).*)`, headers: SITE_HEADERS },
      {
        source: `/:page(${OWN_HEADERS_PATHS})`,
        headers: SITE_HEADERS.filter(({ key }) => !['Content-Security-Policy', 'Referrer-Policy', 'X-Frame-Options'].includes(key)),
      },
    ];
  },
};

const withBundleAnalyzer = require('@next/bundle-analyzer')({
  enabled: process.env.ANALYZE === 'true',
});

module.exports = withBundleAnalyzer(nextConfig);
