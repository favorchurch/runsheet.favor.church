"use client";
import { useEffect, useState } from "react";
import { R6Screen, type R6Options } from "@/v3/live-edit/fixtures/screens";
import { T11, T4 } from "@/v3/apply/scene";
import scenes from "./scenes.json";
const LIVE9 = { id: 2291, time: "9AM", phase: "Live" as const };
const S: Record<string, R6Options> = {
  play: { clock: "before", apply: { set: "play" } },
  offer: { clock: "before", apply: {} },
  "offer-live": { clock: "during", editing: true, apply: {} },
  one: { clock: "before", apply: { set: "one", targets: [T4] } },
  "other-day": { service: "sun9b", clock: "before", apply: { day: "on Dec 20" } },
  sheet: { clock: "before", apply: { start: "sheet" } },
  long: { clock: "before", apply: { start: "sheet", set: "long", added: 1 } },
  "sheet-phases": { service: "sun16", clock: "after", apply: { start: "sheet", targets: [{ id: 2291, time: "9AM", phase: "Ended" }, { ...T11, phase: "Live" }] } },
  "none-fit": { clock: "before", apply: { start: "sheet", set: "none-fit" } },
  loading: { clock: "before", apply: { start: "loading" } },
  error: { clock: "before", apply: { start: "error" } },
  applying: { clock: "before", apply: { start: "applying" } },
  done: { clock: "before", apply: { start: "done" } },
  failed: { clock: "before", apply: { start: "failed", fails: true } },
  dismissed: { clock: "before", apply: { start: "dismissed" } },
  offline: { clock: "before", offline: true, apply: {} },
  viewer: { clock: "before", role: "volunteer", apply: {} },
};
export default function Page() {
  const [q, setQ] = useState<URLSearchParams | null>(null);
  useEffect(() => setQ(new URLSearchParams(location.search)), []);
  useEffect(() => {
    if (!q) return;
    let again: ReturnType<typeof setInterval> | undefined;
    const timer = setTimeout(() => {
      if (q.get("untick")) {
        const boxes = [...document.querySelectorAll<HTMLInputElement>(".v3-sheet input[type=checkbox]")];
        (q.get("untick") === "all" ? boxes : [boxes[1], boxes[3]]).forEach((b) => b?.click());
      }
      if (q.get("compare")) again = setInterval(() => {
        const b = [...document.querySelectorAll<HTMLElement>(".v3-cmp-qt")].find((x) => x.textContent?.includes("11AM"));
        if (b?.getAttribute("aria-pressed") === "true") clearInterval(again);
        else b?.click();
      }, 400);
    }, 700);
    return () => { clearTimeout(timer); clearInterval(again); };
  }, [q]);
  if (!q) return null;
  const base = S[q.get("s") ?? ""];
  if (!base)
    return (
      <main className="review">
        <h1>Runsheet 308 · R1</h1>
        <p>Apply saved changes to the day&rsquo;s other services. Made-up data, nothing saves.</p>
        {Object.entries(scenes as Record<string, string[][]>).map(([group, list]) => (
          <section key={group}>
            <h2>{group}</h2>
            <ul>{list.map(([name, query]) => (<li key={name}><span>{name}</span><a href={"?" + query}>Open</a></li>))}</ul>
          </section>
        ))}
      </main>
    );
  return <R6Screen {...base} bulk={q.get("bulk") === "1"} />;
}
