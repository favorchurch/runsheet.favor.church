import type { CopyFromApplyResult, CopyFromPreviewResult, LoadCopySourceResult } from './copyFrom';
import type { CopyRowsApplyInput, CopyRowsApplyResult, CopyRowsInput, CopyRowsPreviewResult } from './copyRows';
import type { GetServicePlanResult } from '@/server-actions/v3/plan/getServicePlan';
import type { SongDetails } from '@/types/Song';
import type { TeamViewId } from '@/v3/workspace/model';

/** A runsheet that can be picked as a compare or copy target. */
export interface ServiceOption {
  channelId: number;
  /** The runsheet's full name, e.g. "MNL Crowne // December 13, 2026 // 11AM". */
  name: string;
  /** Start time as Rock names it, e.g. "11AM". May be empty. */
  time: string;
}

export type ListServicesResult = { success: true; services: ServiceOption[] } | { success: false; error: string };

export interface ExportPdfInput {
  channelId: number;
  view: TeamViewId;
  includeKeyRoles: boolean;
}

export type ExportPdfResult = { success: true; filename: string; base64: string } | { success: false; error: string };

export interface DuplicateServiceInput {
  channelId: number;
  /** The new service's full name, built from the source name with a new date and time. */
  name: string;
}

/** A failure with `channelId` means the new service exists but is incomplete: it is not opened as if it were a copy. */
export type DuplicateServiceResult = { success: true; channelId: number } | { success: false; error: string; channelId?: number };

export type DeleteServiceResult = { success: boolean; error?: string };

export type SongResult = { success: boolean; song: SongDetails | null; error?: string };

/**
 * Copy from another service: `targetId` is the open runsheet. Every step checks view access on the
 * source and edit access on the target, and only applyCopyFrom writes.
 */
export interface CopyFromApi {
  listCopySources(targetId: number): Promise<ListServicesResult>;
  loadCopySource(input: { sourceId: number; targetId: number }): Promise<LoadCopySourceResult>;
  previewCopyFrom(input: CopyRowsInput): Promise<CopyFromPreviewResult>;
  applyCopyFrom(input: CopyRowsApplyInput): Promise<CopyFromApplyResult>;
}

/**
 * The server boundary of the service actions. The real route binds server actions (connected.ts);
 * fixtures and tests pass in-memory stand-ins. Every call is authorized on the server: a service
 * the caller cannot view or edit never reaches Rock.
 */
export interface ServiceActionsApi extends Partial<CopyFromApi> {
  listServices(options?: { includeArchived?: boolean }): Promise<ListServicesResult>;
  loadPlan(channelId: number): Promise<GetServicePlanResult>;
  previewCopyRows(input: CopyRowsInput): Promise<CopyRowsPreviewResult>;
  applyCopyRows(input: CopyRowsApplyInput): Promise<CopyRowsApplyResult>;
  exportPdf(input: ExportPdfInput): Promise<ExportPdfResult>;
  duplicateService(input: DuplicateServiceInput): Promise<DuplicateServiceResult>;
  deleteService(channelId: number): Promise<DeleteServiceResult>;
  loadSong(input: { songId: number | string; title: string }): Promise<SongResult>;
}
