"use client";
import { CheckIcon, ExclamationTriangleIcon, SignalSlashIcon } from "@heroicons/react/24/outline";
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Proto542Context, type Proto542 } from "@/v3/proto542";
import { Button, Dialog, Dot, Note, Spinner, Toast } from "@/v3/ui";
import { ConflictChoice } from "@/v3/ui/Rows";
import type { Scene } from "./scenes";

const N = 6; // changes in the Table draft of these scenes
const go = (id: string) => {
  const q = new URLSearchParams(location.search);
  const next = new URLSearchParams({ s: id, go: "1" });
  if (q.get("capture")) next.set("capture", "1");
  location.search = "?" + next.toString();
};

/** Marks the real grid as the draft would: changed cells, a new, a moved and a deleted row. DOM only, mock. */
function decorateTable(state: Scene["state"]) {
  const grid = document.querySelector(".v3-bk-grid");
  if (!grid) return false;
  const rows = [...grid.querySelectorAll<HTMLElement>("tbody tr[data-row]")];
  if (rows.length < 9) return false;
  const note = document.querySelector(".v3-bk-note");
  if (note) note.textContent = "Same plan as Cards. Nothing is stored until you save.";
  if (["rest", "readonly", "found", "cancelled", "saved"].includes(state)) return true;
  const foot = document.querySelector(".v3-kr-foot");
  if (state === "roles" && foot && !foot.querySelector(".p542-kr")) foot.insertAdjacentHTML("beforeend", '<span class="p542-kr"> · <b>Key roles are stored when picked.</b> They are not part of Save.</span>');
  const tag = (row: HTMLElement, word: string, extra = "") => {
    const view = row.querySelector(".v3-bk-title .v3-bk-view") ?? row.children[0];
    const el = document.createElement("span");
    el.className = "p542-tag";
    el.innerHTML = "<b>" + word + "</b>" + extra;
    view.appendChild(el);
  };
  const setText = (cell: Element, text: string) => {
    const size = cell.querySelector(".tc-dur-size");
    if (size) size.setAttribute("data-v", text);
    const field = cell.querySelector<HTMLInputElement | HTMLTextAreaElement>("input, textarea");
    if (field) {
      const proto = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(field, text);
      field.setAttribute("value", text);
      if (field instanceof HTMLTextAreaElement) field.textContent = text;
      return;
    }
    const n = cell.querySelector(".tc-dur-n");
    if (n) return void (n.textContent = text);
    const v = cell.querySelector("[role=textbox], .v3-bk-view") ?? cell;
    v.textContent = text;
  };
  const setTime = (row: Element, text: string) => { const el = row.querySelector(".tc-act-time"); if (el) el.textContent = text; };
  const partly = state === "partly";
  // 1. three changed cells
  const c1 = rows[1].children[1];
  const c2 = rows[4].children[3] ?? rows[4].children[2];
  const c3 = rows[6].children[1];
  if (!partly) {
    c1.classList.add("p542-chg");
    setText(c1, "20");
    if (c2) { c2.classList.add("p542-chg"); setText(c2, "Handheld 2, pad under"); }
  }
  c3.classList.add(partly ? "p542-bad" : state === "conflict" || state === "review" ? "p542-cf" : "p542-chg");
  setText(c3, "4");
  if (partly) {
    const why = document.createElement("span");
    why.className = "p542-why";
    why.textContent = "Not saved";
    c3.appendChild(why);
    return true;
  }
  if (state === "conflict" || state === "review") {
    const why = document.createElement("span");
    why.className = "p542-why p542-why-cf";
    why.textContent = "Paolo saved 6 min";
    c3.appendChild(why);
  }
  // 2. a new row after row 6
  const fresh = rows[6].cloneNode(true) as HTMLElement;
  fresh.querySelectorAll(".p542-chg, .p542-cf").forEach((el) => el.classList.remove("p542-chg", "p542-cf"));
  fresh.querySelectorAll(".p542-why").forEach((el) => el.remove());
  [...fresh.children].forEach((cell, i) => setText(cell, i === 0 ? "Baby dedication" : i === 1 ? "4" : ""));
  fresh.querySelectorAll(".v3-ws-songs, .v3-bk-song, .v3-bk-title ul").forEach((el) => el.remove());
  setTime(fresh, "9:18 AM");
  fresh.classList.add("p542-new");
  rows[6].after(fresh);
  tag(fresh, "New");
  // 3. a moved row
  rows[2].before(rows[3]);
  setTime(rows[3], "8:25 AM");
  setTime(rows[2], "8:51 AM");
  rows[3].classList.add("p542-mov");
  tag(rows[3], "Moved", " up 1");
  // 4. a deleted row
  rows[9]?.classList.add("p542-del");
  if (rows[9]) tag(rows[9], "Deleted", ' · <u>Restore</u>');
  return true;
}

function setChip(text: string | null, warn = true) {
  if (!text) return;
  document.querySelectorAll(".v3-sync").forEach((chip) => {
    chip.className = "v3-sync" + (warn ? " v3-sync-warn" : "");
    chip.innerHTML = '<span class="v3-dot" aria-hidden="true"></span> ' + text;
  });
}

function useFrame(selector: string) {
  const [box, setBox] = useState<{ left: number; width: number; bottom: number } | null>(null);
  useEffect(() => {
    const measure = () => {
      const el = document.querySelector(selector);
      if (!el) return;
      const r = el.getBoundingClientRect();
      // From 900 the table foot (Add activity, text and eye buttons) is pinned: the bar sits on top of it, never over it.
      const foot = document.querySelector(".v3-bk-foot")?.getBoundingClientRect();
      const pinned = foot && window.innerWidth >= 900 && Math.abs(foot.bottom - r.bottom) < 4;
      setBox({ left: r.left, width: r.width, bottom: Math.max(0, window.innerHeight - (pinned ? foot.top : r.bottom)) });
    };
    const t = window.setInterval(measure, 300);
    window.addEventListener("resize", measure);
    return () => { window.clearInterval(t); window.removeEventListener("resize", measure); };
  }, [selector]);
  return box;
}

function TableBar({ state }: { state: Scene["state"] }) {
  const box = useFrame(".v3-bk");
  const shown = ["changed", "saving", "saved", "failed", "partly", "conflict", "review", "leaving", "offline", "roles"].includes(state);
  useEffect(() => {
    document.documentElement.toggleAttribute("data-p542-bar", shown);
  }, [shown]);
  if (!box || !shown) return null;
  const s = state === "review" ? "conflict" : state === "leaving" || state === "roles" ? "changed" : state;
  const warn = <ExclamationTriangleIcon aria-hidden="true" className="v3-ic" />;
  const msg: Record<string, ReactNode> = {
    changed: <><Dot /><b>{N} changes</b><span className="p542-sub"> not saved</span></>,
    saving: <><Spinner /><b>Saving {N} changes</b></>,
    saved: <><CheckIcon aria-hidden="true" className="v3-ic" /><b>Saved</b></>,
    failed: <>{warn}<b>Could not save</b><span className="p542-sub"> · {N} changes are still here</span></>,
    partly: <>{warn}<b>1 not saved</b><span className="p542-sub"> · 5 saved</span></>,
    conflict: <>{warn}<b>1 to review</b><span className="p542-sub"> · {N} changes not saved</span></>,
    offline: <><SignalSlashIcon aria-hidden="true" className="v3-ic" /><b>{N} changes</b><span className="p542-sub"> · offline, kept on this device</span></>,
  };
  return createPortal(
    <div className="v3 p542-bar" data-state={s} role="region" aria-label="Unsaved changes" style={{ left: box.left, width: box.width, bottom: box.bottom }}>
      <span className="p542-msg" role="status">{msg[s]}</span>
      <span className="p542-gap" />
      {s === "saved" ? null : (
        <>
          <Button disabled={s === "saving"} onClick={() => go("t-cancelled")}>Cancel</Button>
          {s === "conflict" ? (
            <Button variant="primary" onClick={() => go("t-review")}>Review</Button>
          ) : (
            <Button variant="primary" busy={s === "saving"} busyLabel="Saving" disabled={s === "offline"} onClick={() => go("t-saving")}>
              {s === "failed" || s === "partly" ? "Try again" : "Save"}
            </Button>
          )}
        </>
      )}
    </div>,
    document.querySelector(".v3") ?? document.body,
  );
}

function LeaveDialog({ title, body, back, discard, save }: { title: string; body: string; back: string; discard: string; save: string }) {
  return (
    <Dialog open onClose={() => go(back)} title={title} footer={
      <>
        <Button variant="quiet" onClick={() => go(back)}>Keep editing</Button>
        <Button onClick={() => go(discard)}>Discard</Button>
        <Button variant="primary" onClick={() => go(save)}>Save</Button>
      </>
    }>
      <p className="p542-p">{body}</p>
    </Dialog>
  );
}

function FoundDialog({ what, next, rest }: { what: string; next: string; rest: string }) {
  return (
    <Dialog open onClose={() => go(next)} closeOnScrim={false} title="Pick up your unsaved changes?" footer={
      <>
        <Button onClick={() => go(rest)}>Discard</Button>
        <Button variant="primary" onClick={() => go(next)}>Continue</Button>
      </>
    }>
      <p className="p542-p">{what}</p>
      <p className="p542-p v3-muted v3-small">They are kept on this device only. Nobody else sees them until you save.</p>
    </Dialog>
  );
}

function ReviewDialog() {
  const [mine, setMine] = useState(true);
  return (
    <Dialog open onClose={() => go("t-conflict")} title="1 change to review" footer={
      <>
        <Button onClick={() => go("t-conflict")}>Back</Button>
        <Button variant="primary" onClick={() => go("t-saving")}>Save {N} changes</Button>
      </>
    }>
      <p className="p542-p">Paolo Reyes saved a cell that you also changed. Choose which one stays.</p>
      <div className="v3-cf p542-cf-card" role="radiogroup" aria-label="Duration, MC1">
        <p className="p542-cf-h"><b>MC1</b> · Duration</p>
        <ConflictChoice who="Yours, not saved" value="4 min" checked={mine} onChoose={() => setMine(true)} />
        <ConflictChoice who="Paolo Reyes, saved 9:44AM" value="6 min" checked={!mine} onChoose={() => setMine(false)} />
      </div>
    </Dialog>
  );
}

function setField(selector: string, text: string, fire: boolean) {
  const el = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector);
  if (!el) return;
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, text);
  if (fire) el.dispatchEvent(new Event("input", { bubbles: true }));
}

export function Layer({ scene, played, children }: { scene: Scene; played: boolean; children: ReactNode }) {
  const { state, view } = scene;
  const cards = view === "cards";
  const [toast, setToast] = useState(state === "cancelled");

  useEffect(() => {
    let tries = 0;
    const timer = window.setInterval(() => {
      tries += 1;
      if (cards) {
        const draft = document.querySelector('[data-flip="a99"]');
        if (draft && !draft.classList.contains("p542-draft")) {
          draft.classList.add("p542-draft");
          const title = [...draft.querySelectorAll("*")].find((el) => el.children.length === 0 && el.textContent === "Baby dedication");
          if (title) title.insertAdjacentHTML("beforeend", '<span class="p542-tag"><b>Draft</b> not saved</span>');
        }
        if (["new", "changed", "failed", "conflict", "leaving"].includes(state)) setChip(state === "new" ? "Draft not saved" : "2 not saved");
        if (["changed", "saving", "failed", "partly", "conflict", "leaving"].includes(state) && document.querySelector(".v3-ed")) {
          setField('.v3-ed [id$="-title"]', "MC2 and offering", false);
          setField('.v3-ed [id$="-dur"]', "4", false);
          window.clearInterval(timer);
        }
        if (state === "partly") setChip("1 not saved");
        if (state === "saving") setChip("Saving", false);
        if (state === "saved") {
          const row = document.querySelector('[data-flip="a9"]');
          const leaf = row && [...row.querySelectorAll("*")].find((el) => el.children.length === 0 && el.textContent === "MC2");
          if (leaf) leaf.textContent = "MC2 and offering";
          const mins = row && [...row.querySelectorAll("*")].find((el) => el.textContent?.trim() === "5 min");
          if (mins) mins.textContent = "4 min";
          document.querySelectorAll(".v3-sync .v3-ws-desk").forEach((el) => (el.textContent = " · 9:47 AM"));
        }
        if (tries > 12) window.clearInterval(timer);
        return;
      }
      if (decorateTable(state) || tries > 20) window.clearInterval(timer);
      if (state === "saving") setChip("Saving", false);
      const chip: Record<string, string> = { changed: N + " not saved", roles: N + " not saved", leaving: N + " not saved", failed: N + " not saved", partly: "1 not saved", conflict: "1 to review", review: "1 to review" };
      setChip(chip[state] ?? null);
    }, 350);
    return () => window.clearInterval(timer);
  }, [state, cards]);

  // A scene reached by a click plays on by itself (Saving, then Saved).
  useEffect(() => {
    if (!played || !scene.then) return;
    const t = window.setTimeout(() => go(scene.then!), state === "saving" ? 1300 : 2000);
    return () => window.clearTimeout(t);
  }, [played, scene.then, state]);

  // Every way out asks first while there are unsaved changes.
  useEffect(() => {
    if (cards || !["changed", "roles", "offline", "failed", "conflict"].includes(state)) return;
    const stop = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target.closest(".v3-wsbar-li, .v3-ws-back, .v3-ws-pick, nav a, .v3-shell a[href]") : null;
      if (!target || target.getAttribute("aria-pressed") === "true") return;
      event.preventDefault();
      event.stopPropagation();
      go("t-leaving");
    };
    document.addEventListener("click", stop, true);
    return () => document.removeEventListener("click", stop, true);
  }, [cards, state]);

  const base: Proto542 = { onSave: () => go("c-saving"), onCancel: () => go("c-cancelled"), onOutside: () => go("c-leaving") };
  const editor: Record<string, Proto542> = {
    new: { ...base, isNew: true, sub: "Draft. Others see it after you save.", changed: ["title", "duration"], onCancel: () => go("c-cancelled"), onOutside: () => go("c-leaving") },
    changed: { ...base, sub: "Not saved yet.", changed: ["title", "duration"] },
    leaving: { ...base, sub: "Not saved yet.", changed: ["title", "duration"] },
    saving: { ...base, sub: "Not saved yet.", changed: ["title", "duration"], saving: true },
    failed: {
      ...base, sub: "Not saved yet.", changed: ["title", "duration"], saveLabel: "Try again",
      note: <Note tone="bad"><b>Could not save.</b> Your changes are still here.</Note>,
    },
    partly: {
      ...base, sub: "Not saved yet.", failed: ["duration"], saveLabel: "Try again",
      note: <Note tone="bad"><b>Duration is not saved.</b> The title is saved.</Note>,
    },
    conflict: {
      ...base, sub: "Not saved yet.", changed: ["title", "duration"],
      conflict: (
        <div className="v3-note v3-note-warn v3-conflict" role="alert">
          <ExclamationTriangleIcon aria-hidden="true" className="v3-ic" />
          <div>
            <p className="v3-conflict-t">Paolo Reyes saved Duration while you were editing. Yours is not saved.</p>
            <p className="v3-small v3-conflict-v"><span className="v3-muted">Paolo’s:</span> 6 min <span className="v3-muted">· Yours:</span> 4 min</p>
            <div className="v3-btns">
              <Button onClick={() => go("c-changed")}>Keep mine</Button>
              <Button onClick={() => go("c-changed")}>Use Paolo’s</Button>
            </div>
          </div>
        </div>
      ),
    },
  };
  const live = scene.live ? { ...editor.changed } : null;

  return (
    <Proto542Context.Provider value={cards ? (live ?? editor[state] ?? {}) : {}}>
      {children}
      {!cards ? <TableBar state={state} /> : null}
      {state === "leaving" ? (
        cards ? (
          <LeaveDialog title="Save changes to MC2?" body="2 changes are not stored yet, and nobody else sees them." back="c-changed" discard="c-cancelled" save="c-saving" />
        ) : (
          <LeaveDialog title={"Save " + N + " changes?"} body="They are not stored yet, and nobody else sees them." back="t-changed" discard="t-cancelled" save="t-saving" />
        )
      ) : null}
      {state === "found" ? (
        cards ? (
          <FoundDialog what="2 changes to MC2 from 9:41AM today were not saved." next="c-changed" rest="c-cancelled" />
        ) : (
          <FoundDialog what={N + " changes to this runsheet from 9:41AM today were not saved."} next="t-changed" rest="t-cancelled" />
        )
      ) : null}
      {state === "review" ? <ReviewDialog /> : null}
      {toast ? (
        <div className="p542-toast">
          <Toast action={<Button variant="quiet" onClick={() => go(cards ? "c-changed" : "t-changed")}>Undo</Button>}>
            {cards ? "Changes to MC2 discarded" : N + " changes discarded"}
          </Toast>
        </div>
      ) : null}
    </Proto542Context.Provider>
  );
}
