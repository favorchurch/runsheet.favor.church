import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import type { CreateBatchInput, CreateBatchResult } from '@/server-actions/v3/batch/createBatch';
import type { GetBatchOptionsResult } from '@/server-actions/v3/batch/getBatchOptions';
import type { CreateServiceInput } from '@/lib/v3/services/createServiceInput';
import type { CreateServiceResult } from '@/server-actions/v3/services/createService';
import type { GetScheduleChoicesResult } from '@/server-actions/v3/services/getScheduleChoices';
import type { CampusPlanningOptions } from '@/server-actions/v3/services/planningOptions';
import type { TemplateView } from '@/v3/templates/model';
import type { ServiceGroupView, ServiceRowView } from './model';

export type { CampusPlanningOptions, CreateServiceResult, GetScheduleChoicesResult };

/**
 * Server actions the New service sheet calls. The page passes the real ones; fixtures and tests
 * pass fakes, so nothing under src/v3/services reaches Rock on its own.
 */
export interface ServiceActions {
  getScheduleChoices: (input: { campus: string; type: string; date: string }) => Promise<GetScheduleChoicesResult>;
  createService: (input: CreateServiceInput) => Promise<CreateServiceResult>;
  /** Batch create (batch-addition SPEC section 12). Without both, the sheet offers no "Create for". */
  getBatchOptions?: (input: { campus: string; type: string; date: string; scheduleId: number }) => Promise<GetBatchOptionsResult>;
  createBatch?: (input: CreateBatchInput) => Promise<CreateBatchResult>;
}

/** A service a new template may copy (planners, services they may edit). */
export interface ServiceSource {
  id: number;
  campus: RunsheetCampusCode;
  label: string;
}

/** Everything the Services screen renders, loaded on the server per request. */
export interface ServicesPageData {
  /** Set when the list could not be loaded; the screen shows it with Try again. */
  error?: string;
  groups: ServiceGroupView[];
  /** Events with no runsheet yet: Global ones, and each campus's own. They cannot be opened, so they are not in `groups`. */
  awaiting?: ServiceRowView[];
  /** Campuses with services or planning rights; the switcher shows when there are several. */
  campuses: RunsheetCampusCode[];
  /** The campus the screen opens on. */
  initialCampus: RunsheetCampusCode | null;
  /** Planners see New service, the archived toggle and Templates. */
  canPlan: boolean;
  planning: CampusPlanningOptions[];
  /** Set when Rock's planning options could not be read: New service and New template are not offered. */
  planningError?: string;
  templates: TemplateView[];
  templatesError?: string;
  serviceSources: ServiceSource[];
}

/** The templates half of the screen: read apart from the list, and slower (a Rock read per template). */
export type ServicesTemplates = Pick<ServicesPageData, 'templates' | 'templatesError'>;

/** The list half. A full ServicesPageData is one too: its templates are used when none stream separately. */
export type ServicesListData = Omit<ServicesPageData, 'templates' | 'templatesError'> & Partial<ServicesTemplates>;
