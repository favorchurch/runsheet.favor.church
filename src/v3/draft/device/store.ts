/**
 * Drafts on the device (runsheet 542), one per person, campus and runsheet, readable by their owner
 * only. They have a database of their own: signing out, another person signing in and the service
 * worker all clear the offline database and leave this one, so a sign-out the app starts by itself
 * loses nothing. A draft goes away 14 days after its last change. Restricted preacher notes are
 * never written. A draft a tab has taken names it as `holder`: no other tab writes over it.
 */
import { isRestrictedPreacherNoteField, sanitizeSnapshotForStorage } from '@/lib/v3/store/redaction';
import { offlineKey, openArea, type KeyValueArea } from '@/v3/offline/store';
import type { OfflineIdentity } from '@/v3/offline/types';
import type { DraftCell, DraftEdits, RunsheetDraft } from '../model';

export const DRAFT_DB_NAME = 'runsheet-v3-drafts';
const DB_VERSION = 1;
export const DRAFT_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

/** The view a draft was made in, which Continue opens. */
export type DraftView = 'table' | 'cards';

/** The parts of a draft that are kept: Undo history and the server's answers are not. */
type KeptDraft = Pick<RunsheetDraft, 'channelId' | 'saveKey' | 'nextId' | 'edits' | 'seen' | 'errors' | 'editNumbers' | 'unanswered' | 'planAt'>;

export interface DraftRecord {
  version: 1;
  personId: number;
  campus: string;
  channelId: number;
  view: DraftView;
  /** When the last change was written. */
  updatedAt: string;
  draft: KeptDraft;
  /** The tab that writes and sends this draft, where the browser can tell tabs apart. */
  holder?: string;
  /** What the found dialog says of the time, where `updatedAt` is not the time of the person's last change. */
  told?: ToldTime;
}

export interface ToldTime {
  /** When the draft was last changed, or when it was found where `unknown`. */
  at: string;
  /** It holds texts the version before Save and Cancel kept with no time of their own. */
  unknown?: true;
}

/** `blocked`: the browser gives this page no storage. `failed`: a read or write did not work. `taken`: another tab holds it. */
export type DeviceResult = { ok: true } | { ok: false; reason: 'blocked' | 'failed' | 'taken' };

type Area = KeyValueArea<'drafts'>;

const unrestricted = (values: Record<string, string>) => Object.fromEntries(Object.entries(values).filter(([field]) => !isRestrictedPreacherNoteField(field)));
const unrestrictedRows = (rows: Record<string, Record<string, string>>) => Object.fromEntries(Object.entries(rows).map(([id, values]) => [id, unrestricted(values)]));
const mayKeep = (cell: DraftCell) => !isRestrictedPreacherNoteField(cell.field);

/** A draft as it may be written: no restricted field, whatever put it there. */
function toKept({ channelId, saveKey, nextId, edits, seen, errors, editNumbers, unanswered, planAt }: RunsheetDraft): KeptDraft {
  const safe: DraftEdits = {
    ...edits,
    cells: Object.fromEntries(Object.entries(edits.cells).filter(([, cell]) => mayKeep(cell))),
    added: unrestrictedRows(edits.added),
    deleted: unrestrictedRows(edits.deleted),
    groups: edits.groups.map((group) => ({
      ...group,
      fields: group.fields.filter(mayKeep),
      ...(group.remove ? { remove: { ...group.remove, baseFields: unrestricted(group.remove.baseFields) } } : {}),
    })),
  };
  return sanitizeSnapshotForStorage({ channelId, saveKey, nextId, edits: safe, seen: unrestrictedRows(seen), errors, editNumbers, unanswered, planAt });
}

const expired = (record: DraftRecord, now: number) => !(now - Date.parse(record.updatedAt) <= DRAFT_MAX_AGE_MS);

export class DraftDevice {
  private writing = 0;
  private worked = false;
  private refused = false;
  private readonly watchers = new Set<() => void>();

  /** `area` null: the browser gives no storage, and every write says so. */
  constructor(
    private readonly area: Area | null,
    private readonly now: () => number = Date.now,
  ) {}

  /** The browser gives this page no storage, so no draft is kept. */
  get blocked(): boolean {
    return this.area === null;
  }

  /**
   * Whether what is written here stays: false where there is no storage, or the last write did not work. Null
   * while the first write has not answered.
   */
  get keeps(): boolean | null {
    if (this.blocked || this.refused) return false;
    return this.writing > 0 && !this.worked ? null : true;
  }

  /** Told when `keeps` may read otherwise. Returns the way to stop. */
  watch(told: () => void): () => void {
    this.watchers.add(told);
    return () => void this.watchers.delete(told);
  }

  /** One write, as `keeps` counts it. A draft another tab holds says nothing of the storage. */
  private async write(work: () => Promise<DeviceResult>): Promise<DeviceResult> {
    const tell = () => this.watchers.forEach((told) => told());
    this.writing += 1;
    tell();
    let result: DeviceResult;
    try {
      result = await work();
    } catch {
      result = { ok: false, reason: 'failed' };
    }
    this.writing -= 1;
    if (result.ok) this.worked = true;
    if (result.ok || result.reason === 'failed') this.refused = !result.ok;
    tell();
    return result;
  }

  /** Whether a tab other than `holder` holds the draft at `key`. */
  private async heldElsewhere(key: string, holder: string): Promise<boolean> {
    const record = await this.area!.get<DraftRecord>('drafts', key);
    return record?.holder !== undefined && record.holder !== holder && !expired(record, this.now());
  }

  /**
   * `changedAt`: when the person last changed it, when this write is not such a change. `holder`: the tab writing.
   * `told`: kept until the person changes the draft.
   */
  async save(identity: OfflineIdentity, draft: RunsheetDraft, view: DraftView, changedAt?: string, holder?: string, told?: ToldTime): Promise<DeviceResult> {
    if (!this.area) return { ok: false, reason: 'blocked' };
    const record: DraftRecord = {
      version: 1,
      personId: identity.personId,
      campus: identity.campus,
      channelId: draft.channelId,
      view,
      updatedAt: changedAt ?? new Date(this.now()).toISOString(),
      draft: toKept(draft),
      ...(holder === undefined ? {} : { holder }),
      ...(told === undefined ? {} : { told }),
    };
    return this.write(async () => {
      const key = offlineKey(identity, draft.channelId);
      if (holder !== undefined && (await this.heldElsewhere(key, holder))) return { ok: false, reason: 'taken' };
      await this.area!.put('drafts', key, record);
      return { ok: true };
    });
  }

  /** This person's draft of this runsheet, or null. Rejects when the device cannot be read. */
  async load(identity: OfflineIdentity, channelId: number): Promise<DraftRecord | null> {
    if (!this.area) return null;
    const key = offlineKey(identity, channelId);
    const record = await this.area.get<DraftRecord>('drafts', key);
    if (!record || record.version !== 1 || record.personId !== identity.personId) return null;
    if (!expired(record, this.now())) return record;
    await this.area.delete('drafts', key);
    return null;
  }

  /** Makes `holder` the tab of this draft and reads it as it is now. Null when there is none. Rejects when the device fails. */
  async take(identity: OfflineIdentity, channelId: number, holder: string): Promise<DraftRecord | null> {
    const record = await this.load(identity, channelId);
    if (!record) return null;
    const taken: DraftRecord = { ...record, holder };
    await this.area!.put('drafts', offlineKey(identity, channelId), taken);
    return taken;
  }

  async remove(identity: OfflineIdentity, channelId: number, holder?: string): Promise<DeviceResult> {
    if (!this.area) return { ok: true };
    return this.write(async () => {
      const key = offlineKey(identity, channelId);
      if (holder !== undefined && (await this.heldElsewhere(key, holder))) return { ok: false, reason: 'taken' };
      await this.area!.delete('drafts', key);
      return { ok: true };
    });
  }

  /** Removes every person's drafts that are too old. */
  async sweep(): Promise<void> {
    if (!this.area) return;
    for (const key of await this.area.keys('drafts')) {
      const record = await this.area.get<DraftRecord>('drafts', key);
      if (record && expired(record, this.now())) await this.area.delete('drafts', key);
    }
  }
}

/** Opens the drafts on this device and removes the old ones. */
export async function openDraftDevice(factory: IDBFactory | undefined = globalThis.indexedDB, now: () => number = Date.now): Promise<DraftDevice> {
  const area = await openArea(factory, DRAFT_DB_NAME, DB_VERSION, ['drafts'] as const);
  const device = new DraftDevice(area, now);
  // A draft that cannot be cleared now is refused by load, and tried again at the next open.
  await device.sweep().catch(() => undefined);
  return device;
}

let shared: Promise<DraftDevice> | null = null;

/** The drafts of this page. */
export function getDraftDevice(): Promise<DraftDevice> {
  // Where even asking for storage throws, every write reports it.
  shared ??= openDraftDevice().catch(() => new DraftDevice(null));
  return shared;
}
