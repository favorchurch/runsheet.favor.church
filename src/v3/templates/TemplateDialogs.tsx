'use client';

import { TrashIcon } from '@heroicons/react/24/outline';
import { useState } from 'react';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import type { TemplateType } from '@/lib/v3/templates/model';
import { Button, Dialog, Note, Select, TextField } from '@/v3/ui';
import { CAMPUS_NAMES } from '@/v3/services/model';
import type { ServiceSource } from '@/v3/services/types';
import {
  TEMPLATE_NAME_REQUIRED,
  TEMPLATE_TYPE_LABELS,
  defaultLabel,
  deleteConsequence,
  replacedDefault,
  type TemplateView,
} from './model';
import type { TemplateActions, TemplateCampusOptions, TemplateRecord } from './types';

const EMPTY = 'empty';

/** What Rock left undone when it created a template, or null when it did everything. */
export function partialMessage(result: { template: TemplateRecord; copyFailed?: true; defaultFailed?: true }): string | null {
  const undone = [
    result.copyFailed ? 'its activities were not copied' : null,
    result.defaultFailed ? 'it was not made the default' : null,
  ].filter(Boolean);
  return undone.length ? `The template was created, but ${undone.join(' and ')}. Try that again from the template.` : null;
}

interface FormState {
  name: string;
  campus: RunsheetCampusCode;
  type: TemplateType;
  /** EMPTY, t:<id> or s:<id>. */
  from: string;
  isDefault: boolean;
}

function startFromInput(from: string) {
  const id = Number(from.slice(2));
  if (from.startsWith('t:') && id > 0) return { kind: 'template' as const, templateId: id };
  if (from.startsWith('s:') && id > 0) return { kind: 'service' as const, channelId: id };
  return { kind: 'empty' as const };
}

export interface TemplateFormDialogProps {
  open: boolean;
  onClose: () => void;
  /** new: New template. settings: Template settings for `template`. */
  mode: 'new' | 'settings';
  template?: TemplateView;
  campuses: TemplateCampusOptions[];
  initialCampus?: RunsheetCampusCode | null;
  templates: TemplateView[];
  serviceSources?: ServiceSource[];
  actions: Pick<TemplateActions, 'createTemplate' | 'updateTemplateSettings'>;
  /** Called with the saved template: a new one opens in the workspace. */
  onSaved: (template: TemplateRecord) => void;
  initialName?: string;
  initialError?: string;
}

/**
 * New template and Template settings (SPEC section 6, M52, M54). Campus is fixed after creation.
 * Several templates per campus; one default per campus and type, and the form says which one it
 * replaces.
 */
export function TemplateFormDialog(props: TemplateFormDialogProps) {
  if (!props.open) return null;
  return <TemplateForm {...props} />;
}

function TemplateForm({
  onClose,
  mode,
  template,
  campuses,
  initialCampus,
  templates,
  serviceSources = [],
  actions,
  onSaved,
  initialName,
  initialError,
}: TemplateFormDialogProps) {
  const settings = mode === 'settings' && template;
  const firstCampus = campuses.find((c) => c.campus === initialCampus) ?? campuses[0];
  const [form, setForm] = useState<FormState>(() =>
    settings
      ? { name: template.name, campus: template.campus, type: template.type, from: EMPTY, isDefault: template.isDefault }
      : {
          name: initialName ?? '',
          campus: firstCampus?.campus ?? 'MNL',
          type: firstCampus?.types[0] ?? 'sunday',
          from: EMPTY,
          isDefault: false,
        },
  );
  const [nameError, setNameError] = useState<string | undefined>(initialError);
  const [alert, setAlert] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // A template Rock created only in part (activities not copied, or not made the default): say so
  // before opening it, instead of opening it as if everything went through.
  const [partial, setPartial] = useState<{ template: TemplateRecord; message: string } | null>(null);

  const typesFor = (campus: RunsheetCampusCode): TemplateType[] => {
    const types = campuses.find((c) => c.campus === campus)?.types ?? [];
    return settings && !types.includes(template.type) ? [template.type, ...types] : types;
  };
  const types = typesFor(form.campus);
  const replaced = form.isDefault ? replacedDefault(templates, form.campus, form.type, settings ? template.id : undefined) : null;
  const campusTemplates = templates.filter((t) => t.campus === form.campus && (!settings || t.id !== template.id));
  const campusServices = serviceSources.filter((s) => s.campus === form.campus);

  const save = async () => {
    if (busy) return;
    if (!form.name.trim()) {
      setNameError(TEMPLATE_NAME_REQUIRED);
      document.getElementById('v3-tpl-name')?.focus();
      return;
    }
    setBusy(true);
    setAlert(null);
    try {
      const result = settings
        ? await actions.updateTemplateSettings(template.id, { name: form.name, type: form.type, isDefault: form.isDefault })
        : await actions.createTemplate({
            name: form.name,
            campus: form.campus,
            type: form.type,
            startFrom: startFromInput(form.from),
            isDefault: form.isDefault,
          });
      if (result.success) {
        const message = partialMessage(result);
        if (message) {
          setPartial({ template: result.template, message });
          setBusy(false);
          return;
        }
        onSaved(result.template);
        return;
      }
      setAlert(result.error);
    } catch {
      setAlert('Could not reach Rock. Nothing was saved. Try again.');
    }
    setBusy(false);
  };

  if (partial) {
    const openTemplate = () => onSaved(partial.template);
    return (
      <Dialog
        open
        onClose={openTemplate}
        title="Template created"
        footer={
          <Button variant="primary" onClick={openTemplate}>
            Open template
          </Button>
        }
      >
        <div role="alert">
          <Note tone="warn">
            <span>{partial.message}</span>
          </Note>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog
      open
      onClose={() => !busy && onClose()}
      title={settings ? 'Template settings' : 'New template'}
      closeOnScrim={!busy}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" busy={busy} busyLabel="Saving in Rock" onClick={save}>
            {settings ? 'Save' : 'Create template'}
          </Button>
        </>
      }
    >
      <div className="v3-tf">
        {alert ? (
          <div role="alert">
            <Note tone="bad">
              <span>{alert}</span>
            </Note>
          </div>
        ) : null}
        <TextField
          id="v3-tpl-name"
          label="Name"
          value={form.name}
          placeholder="For example, Communion Sunday"
          error={nameError}
          onChange={(e) => {
            setNameError(undefined);
            setForm((f) => ({ ...f, name: e.target.value }));
          }}
        />
        <div className="v3-two">
          <Select
            label="Campus"
            value={form.campus}
            disabled={Boolean(settings)}
            hint={settings ? 'Fixed after creation' : undefined}
            onChange={(e) => {
              const campus = e.target.value as RunsheetCampusCode;
              const next = typesFor(campus);
              setForm((f) => ({ ...f, campus, type: next.includes(f.type) ? f.type : next[0], from: EMPTY }));
            }}
          >
            {(settings ? [{ campus: template.campus, types: [] }] : campuses).map((c) => (
              <option key={c.campus} value={c.campus}>
                {CAMPUS_NAMES[c.campus]}
              </option>
            ))}
          </Select>
          <Select
            label="Type"
            value={form.type}
            onChange={(e) => setForm((f) => ({ ...f, type: e.target.value as TemplateType }))}
          >
            {types.map((t) => (
              <option key={t} value={t}>
                {TEMPLATE_TYPE_LABELS[t]}
              </option>
            ))}
          </Select>
        </div>
        {settings ? null : (
          <div>
            <Select label="Start from" value={form.from} onChange={(e) => setForm((f) => ({ ...f, from: e.target.value }))}>
              <option value={EMPTY}>Empty template</option>
              {campusTemplates.map((t) => (
                <option key={t.id} value={`t:${t.id}`}>
                  Copy of {t.name} template
                </option>
              ))}
              {campusServices.map((s) => (
                <option key={s.id} value={`s:${s.id}`}>
                  Copy of {s.label}
                </option>
              ))}
            </Select>
            <p className="v3-small v3-muted v3-tf-help">
              Copying a service keeps its activities, durations and team notes. People, songs and preacher notes are left
              out.
            </p>
          </div>
        )}
        <label className="v3-pick v3-tf-def">
          <input
            type="checkbox"
            checked={form.isDefault}
            onChange={(e) => setForm((f) => ({ ...f, isDefault: e.target.checked }))}
          />
          <span>
            <span className="v3-pick-t">{defaultLabel(form.type, form.campus)}</span>
            {replaced ? <span className="v3-pick-h">Replaces {replaced.name} as the default.</span> : null}
          </span>
        </label>
        {settings ? (
          <p className="v3-small v3-muted">Renaming or retyping a template does not change services already created from it.</p>
        ) : null}
      </div>
    </Dialog>
  );
}

export interface DeleteTemplateDialogProps {
  open: boolean;
  onClose: () => void;
  template: TemplateView;
  actions: Pick<TemplateActions, 'deleteTemplate'>;
  onDeleted: () => void;
}

/** Delete template, confirmed (M55). Says what happens when it was the default. */
export function DeleteTemplateDialog(props: DeleteTemplateDialogProps) {
  // State lives in the body, so every open starts without an old error or busy state.
  if (!props.open) return null;
  return <DeleteTemplateBody {...props} />;
}

function DeleteTemplateBody({ onClose, template, actions, onDeleted }: DeleteTemplateDialogProps) {
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState<string | null>(null);

  const remove = async () => {
    if (busy) return;
    setBusy(true);
    setAlert(null);
    try {
      const result = await actions.deleteTemplate(template.id);
      if (result.success) {
        onDeleted();
        return;
      }
      setAlert(result.error);
    } catch {
      setAlert('Could not reach Rock. Nothing was deleted. Try again.');
    }
    setBusy(false);
  };

  return (
    <Dialog
      open
      onClose={() => !busy && onClose()}
      title="Delete this template?"
      closeOnScrim={false}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant="danger"
            busy={busy}
            busyLabel="Deleting in Rock"
            icon={<TrashIcon aria-hidden="true" className="v3-ic" />}
            onClick={remove}
          >
            Delete template
          </Button>
        </>
      }
    >
      <div className="v3-tf">
        {alert ? (
          <div role="alert">
            <Note tone="bad">
              <span>{alert}</span>
            </Note>
          </div>
        ) : null}
        <p>
          <b>
            {template.name} template, {CAMPUS_NAMES[template.campus]}.
          </b>{' '}
          The template and its activities are removed for every planner.
        </p>
        <p className="v3-muted v3-med">{deleteConsequence(template)}</p>
      </div>
    </Dialog>
  );
}
