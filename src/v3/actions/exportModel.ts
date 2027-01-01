import { extractChannelTime, extractChannelTitleDisplay, formatChannelDateDisplay } from '@/lib/runsheetDate';
import { extractRunsheetCampus } from '@/lib/runsheetCampus';
import { sanitizeTextForFont } from '@/lib/runsheetExport/fontCoverage';
import type { RunsheetExportColumn, RunsheetExportModel, RunsheetExportRow } from '@/lib/runsheetExport/model';
import { formatDuration } from '@/lib/v3/plan/duration';
import { setTimeText } from '@/v3/sections/read/classicTimes';
import { formatClock, teamView } from '@/v3/workspace/model';
import { currentServiceKeys } from '@/v3/songs/key/model';
import { titleKeys } from '@/lib/v3/songs/titleKey';
import { DETAIL_KEYS, plainText } from './fieldModel';
import type { ExportPayload } from './exportPayload';

/**
 * Turns an export payload into the model the existing PDF document renders, so V3 export looks
 * like the PDF people already know. Only what the payload holds reaches the page.
 */
export function payloadToExportModel(payload: ExportPayload): RunsheetExportModel {
  const { plan } = payload;
  const columns: RunsheetExportColumn[] = plan.columns.map((col) => ({
    key: col.key,
    name: sanitizeTextForFont(col.name),
    isPersonColumn: col.kind === 'person',
  }));

  const rows: RunsheetExportRow[] = plan.activities.map((activity, index) => {
    const originalTitle = activity.titleText || plainText(activity.title);
    const key = activity.section ? null : currentServiceKeys(activity);
    const title = sanitizeTextForFont(key?.source === 'stored' ? `${titleKeys(originalTitle)?.name ?? originalTitle} (${key.text})` : originalTitle);
    const values: Record<string, string> = {};
    for (const col of plan.columns) {
      let text = '';
      if (col.kind === 'person') text = activity.people.find((cell) => cell.key === col.key)?.names.join(', ') ?? '';
      else {
        const own = DETAIL_KEYS.includes(col.key) ? activity.detail : (activity.teamNotes.find((note) => note.key === col.key)?.value ?? '');
        text = plainText(activity.fields[col.key] ?? own);
      }
      values[col.key] = sanitizeTextForFont(text);
    }
    // Issue 355: start rounded to the nearest minute, duration "3 min" or "3:17", as on the Timeline.
    // A section heading has neither; it prints its set time (runsheet 255).
    const { section } = activity;
    const start = section ? '' : formatClock(activity.plannedStartMinutes);
    const duration = !section && activity.durationMinutes > 0 ? formatDuration(activity.durationMinutes) : '';
    return {
      id: activity.id,
      order: index + 1,
      title,
      activityTitle: title,
      start,
      duration,
      values: { start, duration, activityTitle: title, ...values },
      ...(section ? { section: { setTime: sanitizeTextForFont(setTimeText(section, plan.serviceStartMinutes)) } } : {}),
    };
  });

  const total = plan.activities.reduce((sum, activity) => sum + activity.durationMinutes, 0);
  const name = plan.name || '';
  const time = name ? extractChannelTime(name) : '';
  const missingColumn = Boolean(teamView(payload.view.id).columnKey) && columns.length === 0;
  const viewNote = payload.view.id === 'all' ? '' : missingColumn
    ? ` (${payload.view.label} view: this service has no ${payload.view.label} column)`
    : ` (${payload.view.label} view)`;
  return {
    channelId: plan.channelId,
    name: sanitizeTextForFont(name),
    title: sanitizeTextForFont(name),
    date: sanitizeTextForFont(name ? formatChannelDateDisplay(name) : ''),
    time: sanitizeTextForFont(time),
    campus: name ? extractRunsheetCampus(name) : null,
    subtitle: sanitizeTextForFont(plan.subtitle || ''),
    scope: sanitizeTextForFont(`Service: ${name ? extractChannelTitleDisplay(name) : ''} ${time}`.trim() + viewNote),
    startTime: plan.serviceStart,
    totalDuration: formatDuration(total),
    columns,
    rows,
    roster: payload.includeKeyRoles
      ? {
          serviceRoles: plan.keyRoles.map((role) => ({ label: sanitizeTextForFont(role.role), value: sanitizeTextForFont(role.value) })),
          platformRoles: payload.platformRoles.map((role) => ({ label: sanitizeTextForFont(role.label), value: sanitizeTextForFont(role.value) })),
        }
      : null,
  };
}
