'use client';

import { ChevronRightIcon, PlusIcon, Square2StackIcon } from '@heroicons/react/24/outline';
import Link from 'next/link';
import { useId } from 'react';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import { Button, Note } from '@/v3/ui';
import { CAMPUS_NAMES } from '@/v3/services/model';
import { templateHref, templateMeta, type TemplateView } from './model';

export interface TemplatesSectionProps {
  campus: RunsheetCampusCode | null;
  templates: TemplateView[];
  error?: string;
  /** Omitted when templates cannot be created now (no planning options from Rock): no New template. */
  onNew?: () => void;
  /** For "updated 2 Dec": the year that needs no label. */
  currentYear?: number;
}

/**
 * Templates on the Services screen, planners only (SPEC section 6, M51, D19): New template, one
 * row per template of the campus (name, type, activity count, last update, default), and an empty
 * state when the campus has none. A row opens the template in the service workspace.
 */
export function TemplatesSection({ campus, templates, error, onNew, currentYear }: TemplatesSectionProps) {
  const headingId = useId();
  const rows = templates.filter((t) => !campus || t.campus === campus);
  return (
    <section className="v3-tpl" aria-labelledby={headingId}>
      <div className="v3-tpl-h">
        <h2 id={headingId}>Templates</h2>
        {onNew ? (
          <Button icon={<PlusIcon aria-hidden="true" className="v3-ic" />} onClick={onNew}>
            New template
          </Button>
        ) : null}
      </div>
      {error ? (
        <Note tone="bad">
          <span>{error}</span>
        </Note>
      ) : rows.length === 0 ? (
        <div className="v3-tpl-empty">
          <p className="v3-b">No templates{campus ? ` for ${CAMPUS_NAMES[campus]}` : ''} yet.</p>
          <p className="v3-small v3-muted">
            New runsheets start empty until there is one. New template starts one from empty, another template or a
            service.
          </p>
        </div>
      ) : (
        <ul className="v3-list">
          {rows.map((t) => (
            <li key={t.id}>
              <Link href={templateHref(t.id)} className="v3-lrow v3-tpl-row">
                <Square2StackIcon aria-hidden="true" className="v3-ic v3-tpl-ic" />
                <span className="v3-lrow-main">
                  <span className="v3-row-t">{t.name}</span>
                  <span className="v3-row-m">{templateMeta(t, currentYear).join(' · ')}</span>
                </span>
                <ChevronRightIcon aria-hidden="true" className="v3-ic v3-lrow-chev" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
