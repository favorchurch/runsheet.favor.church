export default {
  experimental: { externalDir: true },
  devIndicators: false,
  distDir: process.env.R5_DIST || ".next",
  typescript: { ignoreBuildErrors: true },
  eslint: { ignoreDuringBuilds: true },
};
