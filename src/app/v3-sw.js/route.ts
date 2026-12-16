import packageJson from '../../../package.json';
import { renderServiceWorker, serviceWorkerRelease } from '@/v3/offline/serviceWorkerSource';

// Built once per deploy, so the release in the cache names is the one this deploy shipped with.
export const dynamic = 'force-static';

export function GET() {
  const release = serviceWorkerRelease(packageJson.version, process.env.VERCEL_GIT_COMMIT_SHA);
  return new Response(renderServiceWorker(release), {
    headers: {
      'Content-Type': 'text/javascript; charset=utf-8',
      // The browser must re-check the worker on every start to see a new release.
      'Cache-Control': 'public, max-age=0, must-revalidate',
      'Service-Worker-Allowed': '/',
    },
  });
}
