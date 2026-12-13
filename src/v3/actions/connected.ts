import { rockDeleteServiceRunsheet } from '@/server-actions/rockDeleteServiceRunsheet';
import { rockGetAvailableRunsheetChannels } from '@/server-actions/rockGetAvailableRunsheetChannels';
import { rockGetSongDetails } from '@/server-actions/rockGetSongDetails';
import { getServicePlan } from '@/server-actions/v3/plan/getServicePlan';
import { saveField } from '@/server-actions/v3/plan/saveField';
import { v3GetChangeLog } from '@/server-actions/v3/store/changeLog';
import { duplicateService } from './server/duplicateService';
import { exportServicePdf } from './server/exportServicePdf';
import type { ServiceActionsApi } from './types';

/** How many recent change log entries Copy changes reads. */
const CHANGE_LOG_LIMIT = 200;

/**
 * The service actions on the real server actions. Each one authorizes the caller itself (view access
 * to read, edit access to write), so this module adds no checks of its own.
 */
export function connectServiceActions(): ServiceActionsApi {
  return {
    listServices: async (options) => {
      const result = await rockGetAvailableRunsheetChannels(options?.includeArchived ?? false);
      if (!result.success) return { success: false, error: result.error ?? 'Could not list services.' };
      return { success: true, services: result.channels.map((c) => ({ channelId: c.id, name: c.name, time: c.time })) };
    },
    loadPlan: (channelId) => getServicePlan(channelId),
    saveField: (input) => saveField(input),
    getChangeLog: (channelId) => v3GetChangeLog(channelId, { limit: CHANGE_LOG_LIMIT }),
    exportPdf: (input) => exportServicePdf(input),
    duplicateService: (input) => duplicateService(input),
    deleteService: (channelId) => rockDeleteServiceRunsheet(channelId),
    loadSong: ({ songId, title }) => {
      const id = typeof songId === 'number' ? songId : Number(songId);
      return rockGetSongDetails({ songId: Number.isSafeInteger(id) && id > 0 ? id : null, title });
    },
  };
}
