import { NextResponse } from 'next/server';
import { CallerRefused } from '@/auth0-hooks/server/callerSession';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import {
  getPreacherNotesAttributeValue,
  mutatePreacherNotesAttribute,
} from '@/server-actions/internal/rockPreacherNotesAttribute';
import { WriteLockBusyError } from '@/server-actions/internal/writeLock';
import { assertRunsheetEditAccess } from '@/server-actions/runsheetAuthorization';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const channelIdParam = searchParams.get('channelId');

    if (!channelIdParam || !/^[1-9]\d*$/.test(channelIdParam)) {
      return NextResponse.json({ error: 'Invalid channel id.' }, { status: 400 });
    }

    const channelId = Number(channelIdParam);
    if (!Number.isSafeInteger(channelId)) {
      return NextResponse.json({ error: 'Invalid channel id.' }, { status: 400 });
    }

    let session;
    try {
      session = await getRockSession();
    } catch {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }

    const access = await assertRunsheetEditAccess(session, channelId);
    if (!access.allowed) {
      return NextResponse.json({ error: access.error }, { status: access.notFound ? 404 : 403 });
    }

    const notes = await getPreacherNotesAttributeValue(channelId);
    return NextResponse.json({ success: true, notes });
  } catch (error) {
    console.error('Failed to list preacher notes:', error);
    return NextResponse.json({ error: 'An unexpected error occurred.' }, { status: 500 });
  }
}

/**
 * Takes one note off this runsheet's list. The stored file stays in Rock; only the link to this
 * service is removed. Same edit check as the list, upload and file routes.
 */
export async function DELETE(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const channelIdParam = searchParams.get('channelId');
    const path = searchParams.get('path');

    if (!channelIdParam || !/^[1-9]\d*$/.test(channelIdParam)) {
      return NextResponse.json({ error: 'Invalid channel id.' }, { status: 400 });
    }
    const channelId = Number(channelIdParam);
    if (!Number.isSafeInteger(channelId)) {
      return NextResponse.json({ error: 'Invalid channel id.' }, { status: 400 });
    }
    if (!path) {
      return NextResponse.json({ error: 'Missing note path.' }, { status: 400 });
    }

    let session;
    try {
      session = await getRockSession();
    } catch {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }

    const access = await assertRunsheetEditAccess(session, channelId);
    if (!access.allowed) {
      return NextResponse.json({ error: access.error }, { status: access.notFound ? 404 : 403 });
    }

    const notes = await mutatePreacherNotesAttribute(channelId, (current) => current.filter((note) => note.path !== path));
    return NextResponse.json({ success: true, notes });
  } catch (error) {
    if (error instanceof CallerRefused) return NextResponse.json({ error: error.message }, { status: 403 });
    if (error instanceof WriteLockBusyError) return NextResponse.json({ error: error.message }, { status: 500 });
    console.error('Failed to remove preacher note:', error);
    return NextResponse.json({ error: 'Failed to remove note.' }, { status: 500 });
  }
}
