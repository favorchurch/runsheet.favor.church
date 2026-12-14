"use client";

import { DocumentDuplicateIcon } from "@heroicons/react/24/outline";
import { useState } from "react";
import { Button, Dialog, Note, TextField } from "@/v3/ui";
import { duplicateName, isoDateOf, timeInputOf } from "./duplicate";
import type { ServiceActionsApi } from "./types";

function nextWeek(iso: string): string {
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return "";
  const date = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]) + 7,
  );
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/**
 * Duplicate this service: a new runsheet with all the activities, people and songs, on a new date
 * and time. Roster roles are not copied (the new service gets its own from Rock).
 */
export function DuplicateSheet({
  channelId,
  sourceName,
  activityCount,
  api,
  onClose,
  onDuplicated,
  onOpenCreated,
}: {
  channelId: number;
  sourceName: string;
  activityCount: number;
  api: Pick<ServiceActionsApi, "duplicateService">;
  onClose: () => void;
  onDuplicated: (newChannelId: number) => void;
  /** Opens a service that was created but is incomplete, only when the person chooses to inspect it. */
  onOpenCreated: (newChannelId: number) => void;
}) {
  const sourceTime = sourceName.split("//").pop() ?? "";
  const [date, setDate] = useState(() => nextWeek(isoDateOf(sourceName)));
  const [time, setTime] = useState(() => timeInputOf(sourceTime));
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The server never answered, so the copy may exist. */
  const [uncertain, setUncertain] = useState(false);
  /** The service exists but not every activity copied: it is named, kept and opened only on request. */
  const [partial, setPartial] = useState<{
    channelId: number;
    name: string;
  } | null>(null);

  const name = duplicateName(sourceName, date, time);
  const dateError =
    touched && !duplicateName(sourceName, date, "12:00")
      ? "Choose a date."
      : undefined;
  const timeError =
    touched && !duplicateName(sourceName, "2026-01-01", time)
      ? "Choose a start time."
      : undefined;

  const submit = async () => {
    setTouched(true);
    if (busy || !name) return;
    setBusy(true);
    setError(null);
    setUncertain(false);
    try {
      const result = await api.duplicateService({ channelId, name });
      if (result.success) onDuplicated(result.channelId);
      else if (result.channelId)
        setPartial({ channelId: result.channelId, name });
      else setError(result.error);
    } catch {
      setUncertain(true);
      setError(
        "Could not confirm the duplicate. Check Services before trying again, it may have been created.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="Duplicate this service"
      footer={
        partial ? (
          <>
            <Button onClick={onClose}>Close</Button>
            <Button
              variant="primary"
              onClick={() => onOpenCreated(partial.channelId)}
            >
              Open the new service
            </Button>
          </>
        ) : (
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button
              variant="primary"
              icon={
                <DocumentDuplicateIcon aria-hidden="true" className="v3-ic" />
              }
              busy={busy}
              busyLabel="Duplicating"
              onClick={() => void submit()}
            >
              Duplicate
            </Button>
          </>
        )
      }
    >
      {partial ? (
        <div role="alert" className="v3-act-gap">
          <Note tone="bad">
            <b>{partial.name} was created, but not every activity copied.</b> It
            is already in Services and visible to people with access. Open it to
            check what is missing, then finish it or delete it. Duplicating
            again would make a second copy.
          </Note>
        </div>
      ) : null}
      {partial ? null : error ? (
        <div role="alert" className="v3-act-gap">
          <Note tone="bad">
            <b>{error}</b> {uncertain ? "" : "Nothing was created. "}Your
            entries are still here.
          </Note>
        </div>
      ) : null}
      {partial ? null : (
        <>
          <p className="v3-muted v3-act-gap-b">
            Copies all {activityCount}{" "}
            {activityCount === 1 ? "activity" : "activities"}. People and songs
            are copied. Roster roles are not.
          </p>
          <TextField
            label="Date"
            type="date"
            value={date}
            error={dateError}
            onChange={(event) => setDate(event.target.value)}
          />
          <TextField
            label="Start time"
            type="time"
            value={time}
            error={timeError}
            onChange={(event) => setTime(event.target.value)}
          />
          {name ? (
            <p className="v3-act-small v3-muted">New service: {name}</p>
          ) : null}
          <p className="v3-act-small v3-muted">
            The runsheet is visible to people with access as soon as it is
            created.
          </p>
        </>
      )}
    </Dialog>
  );
}
