import type {
  CreateTemplateInput,
  TemplateResult,
  TemplateSettingsInput,
} from '@/server-actions/v3/templates/templateActions';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import type { TemplateRecord, TemplateType } from '@/lib/v3/templates/model';

/** Template server actions, passed in by the page (or faked by fixtures and tests). */
export interface TemplateActions {
  createTemplate: (
    input: CreateTemplateInput,
  ) => Promise<TemplateResult<{ template: TemplateRecord; copyFailed?: true; defaultFailed?: true }>>;
  updateTemplateSettings: (id: number, input: TemplateSettingsInput) => Promise<TemplateResult<{ template: TemplateRecord }>>;
  duplicateTemplate: (id: number, input?: { name?: string }) => Promise<TemplateResult<{ template: TemplateRecord; copyFailed?: true }>>;
  deleteTemplate: (
    id: number,
  ) => Promise<TemplateResult<{ wasDefault: boolean; campus: RunsheetCampusCode; type: TemplateType }>>;
}

/** Campuses and types the person may create templates for. */
export interface TemplateCampusOptions {
  campus: RunsheetCampusCode;
  types: TemplateType[];
}

export type { TemplateRecord };
