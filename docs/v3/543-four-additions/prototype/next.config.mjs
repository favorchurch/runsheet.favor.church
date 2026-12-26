import path from 'node:path';
import { fileURLToPath } from 'node:url';
// Dependencies come from the repo's own node_modules, found by walking up from here.
export default { experimental: { externalDir: true }, devIndicators: false, distDir: process.env.DIST || '.next', outputFileTracingRoot: process.env.REPO_ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../../..'), typescript: { ignoreBuildErrors: true }, eslint: { ignoreDuringBuilds: true } };
