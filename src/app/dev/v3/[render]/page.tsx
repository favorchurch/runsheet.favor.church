import { notFound } from 'next/navigation';
import { isFixtureGalleryEnabled } from '@/v3/fixtures/gallery/guard';
import { fixtureRegistry } from '@/v3/fixtures/registry';

// Read the guard per request, never from a build-time snapshot.
export const dynamic = 'force-dynamic';

export default async function FixtureRenderPage({ params }: { params: Promise<{ render: string }> }) {
  if (!isFixtureGalleryEnabled()) notFound();
  const { render } = await params;
  const Fixture = Object.hasOwn(fixtureRegistry, render) ? fixtureRegistry[render] : undefined;
  if (!Fixture) notFound();
  return <Fixture />;
}
