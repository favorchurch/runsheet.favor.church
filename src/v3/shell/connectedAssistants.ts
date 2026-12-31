/** One assistant the signed-in person connected, containing only fields safe for the browser. */
export interface ConnectedAssistant {
  id: string;
  name: string;
  checked: boolean;
  /** Where Allow sent the person, only for one Favor has not checked. A host, or "an app on this computer (...)". */
  sendsTo?: string;
  since: number;
  lastUsed: number | null;
}

/** `person` is the id of the person the list is for. It stands beside the list and never inside a row. */
export type ReadConnectedAssistantsResult =
  | { ok: true; person: number; assistants: ConnectedAssistant[] }
  | { ok: false };

/** `other-person`: the browser is signed in as someone else now, so nothing was ended. */
export type EndConnectedAssistantResult = { ok: true } | { ok: false; why?: 'other-person' };

export interface ConnectedAssistants {
  read: () => Promise<ReadConnectedAssistantsResult>;
  /** `person` is the id the list was read for. It is only compared with who is signed in now. */
  end: (id: string, person: number) => Promise<EndConnectedAssistantResult>;
}
