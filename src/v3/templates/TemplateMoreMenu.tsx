'use client';

import { leavingWithOverlay } from '@/v3/ui/overlayHistory';
import { AdjustmentsHorizontalIcon, DocumentDuplicateIcon, EllipsisHorizontalIcon, TrashIcon } from '@heroicons/react/24/outline';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Menu, Toast } from '@/v3/ui';
import { templateHref, type TemplateView } from './model';
import { DeleteTemplateDialog, TemplateFormDialog } from './TemplateDialogs';
import type { TemplateActions, TemplateCampusOptions } from './types';

export interface TemplateMoreMenuProps {
  template: TemplateView;
  /** Other templates, so settings can say which default it replaces. */
  templates: TemplateView[];
  /** Types this person may plan at the template's campus. */
  campusOptions: TemplateCampusOptions;
  actions: TemplateActions;
  /** Fixtures: open with a dialog showing. */
  initialDialog?: 'settings' | 'delete' | null;
  /** Navigation after duplicate (new template) or delete (Services). Defaults to router.push. */
  navigate?: (href: string) => void;
  /** Called after settings are saved, so the workspace can refresh its header. */
  onSettingsSaved?: () => void;
}

/**
 * The More menu of a template in the service workspace (SPEC section 6, M53): Template settings,
 * Duplicate template and Delete template. Rendered only for people who may edit the template.
 */
export function TemplateMoreMenu({
  template,
  templates,
  campusOptions,
  actions,
  initialDialog = null,
  navigate,
  onSettingsSaved,
}: TemplateMoreMenuProps) {
  const router = useRouter();
  const push = navigate ?? ((href: string) => router.push(href));
  // A dialog of this menu closes as the page changes: its history entry stays behind (issue 342).
  const go = (href: string) => {
    leavingWithOverlay();
    push(href);
  };
  const [dialog, setDialog] = useState<'settings' | 'delete' | null>(initialDialog);
  const [message, setMessage] = useState<string | null>(null);
  const [duplicating, setDuplicating] = useState(false);
  const anchorRef = useRef<HTMLSpanElement>(null);
  const [layer, setLayer] = useState<Element | null>(null);

  // The menu sits in the sticky service header, a stacking context under the tab bar, so its
  // dialogs and toast render at the V3 root instead (inside .v3, which scopes their styles).
  useEffect(() => {
    setLayer(anchorRef.current?.closest('.v3') ?? document.body);
  }, []);

  if (!template.canEdit) return null;
  const inLayer = (node: ReactNode) => (layer ? createPortal(node, layer) : null);

  const duplicate = async () => {
    if (duplicating) return;
    setDuplicating(true);
    setMessage('Duplicating in Rock');
    try {
      const result = await actions.duplicateTemplate(template.id);
      if (result.success) {
        setMessage(result.copyFailed ? 'Template duplicated without its activities. Try again later.' : 'Template duplicated.');
        go(templateHref(result.template.id));
      } else {
        setMessage(result.error);
      }
    } catch {
      setMessage('Could not reach Rock. Nothing was duplicated.');
    }
    setDuplicating(false);
  };

  return (
    <>
      <span ref={anchorRef} hidden />
      <Menu
        label="More actions"
        trigger={<EllipsisHorizontalIcon aria-hidden="true" className="v3-ic" />}
        items={[
          {
            id: 'settings',
            label: 'Template settings',
            icon: <AdjustmentsHorizontalIcon aria-hidden="true" className="v3-ic" />,
            onSelect: () => setDialog('settings'),
          },
          {
            id: 'duplicate',
            label: 'Duplicate template',
            icon: <DocumentDuplicateIcon aria-hidden="true" className="v3-ic" />,
            disabled: duplicating,
            onSelect: duplicate,
          },
          {
            id: 'delete',
            label: 'Delete template',
            icon: <TrashIcon aria-hidden="true" className="v3-ic" />,
            danger: true,
            separatorBefore: true,
            onSelect: () => setDialog('delete'),
          },
        ]}
      />
      {inLayer(
        <>
      <TemplateFormDialog
        open={dialog === 'settings'}
        mode="settings"
        template={template}
        templates={templates}
        campuses={[campusOptions]}
        actions={actions}
        onClose={() => setDialog(null)}
        onSaved={() => {
          setDialog(null);
          setMessage('Template saved.');
          onSettingsSaved?.();
        }}
      />
      <DeleteTemplateDialog
        open={dialog === 'delete'}
        template={template}
        actions={actions}
        onClose={() => setDialog(null)}
        onDeleted={() => {
          setDialog(null);
          go('/services');
        }}
      />
      {message ? <Toast>{message}</Toast> : null}
        </>,
      )}
    </>
  );
}
