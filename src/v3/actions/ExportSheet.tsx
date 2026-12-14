'use client';

import { ArrowDownTrayIcon } from '@heroicons/react/24/outline';
import { useState } from 'react';
import { Button, Dialog, Note, Select } from '@/v3/ui';
import { TEAM_VIEWS, type TeamViewId } from '@/v3/workspace/model';
import { CheckRow } from './CheckRow';
import { savePdf } from './download';
import type { ServiceActionsApi } from './types';

/**
 * Export PDF: pick the team view and whether to include the key roles, then download. Preacher notes
 * are never included, and the PDF is made on the server from the plan as saved there.
 */
export function ExportSheet({
  channelId,
  initialView,
  savedAt,
  api,
  onClose,
  onDone,
}: {
  channelId: number;
  initialView: TeamViewId;
  /** Time of the last confirmed save, e.g. "9:46 AM". */
  savedAt?: string;
  api: Pick<ServiceActionsApi, 'exportPdf'>;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [view, setView] = useState<TeamViewId>(initialView);
  const [includeKeyRoles, setIncludeKeyRoles] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const download = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.exportPdf({ channelId, view, includeKeyRoles });
      if (!result.success) {
        setError(result.error);
        return;
      }
      savePdf(result.filename, result.base64);
      onDone('PDF downloaded.');
    } catch {
      setError('Could not make the PDF right now.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="Export PDF"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            icon={<ArrowDownTrayIcon aria-hidden="true" className="v3-ic" />}
            busy={busy}
            busyLabel="Making PDF"
            onClick={() => void download()}
          >
            Download PDF
          </Button>
        </>
      }
    >
      {error ? (
        <div role="alert" className="v3-act-gap">
          <Note tone="bad">
            <b>{error}</b> Nothing was downloaded. Try again.
          </Note>
        </div>
      ) : null}
      <Select label="Team view" value={view} onChange={(event) => setView(event.target.value as TeamViewId)}>
        {TEAM_VIEWS.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </Select>
      <div className="v3-act-gap">
        <CheckRow checked={includeKeyRoles} onChange={setIncludeKeyRoles}>
          Include key roles
        </CheckRow>
      </div>
      <p className="v3-act-small v3-muted">
        Preacher notes are never included.{savedAt ? ` The PDF shows the plan as saved at ${savedAt}.` : ' The PDF shows the plan as last saved.'}
      </p>
    </Dialog>
  );
}
