import { redirect } from 'next/navigation';
import { requireServerSession } from '@/auth0-hooks/server/getServerSession';

export const dynamic = 'force-dynamic';

/**
 * The Classic page that lived here is gone. An old bookmark goes where Home's New service button goes:
 * Services, which offers New service to people who may plan and shows everyone else their list.
 */
export default async function CreateRedirect() {
  await requireServerSession();
  redirect('/services?new=1');
}
