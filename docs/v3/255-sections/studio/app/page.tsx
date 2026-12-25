"use client";
import { useEffect, useState } from "react";
import { R6Screen, type R6Options } from "@/v3/live-edit/fixtures/screens";
import { ServicesTemplates } from "@/v3/services/fixtures/ServicesFixtures";
import { ACT } from "@/v3/workspace/fixtures/data";
import { SEC } from "@/v3/sections/scene";
import scenes from "./scenes.json";
const b: R6Options = { clock: "before", sections: "sections" };
const old: R6Options = { clock: "before", sections: "old" };
const S: Record<string, R6Options> = {
  play: old,
  timeline: b,
  live: { clock: "during", editing: true, sections: "sections" },
  "live-hidden": { clock: "during", editing: true, sections: "sections", hideEarlier: true },
  viewer: { ...b, role: "volunteer" },
  lighting: { ...b, view: "lighting" },
  open: { ...b, expanded: [ACT.fastSongs], reveal: ACT.fastSongs },
  "heading-menu": { ...b, expanded: [ACT.fastSongs], reveal: ACT.fastSongs, rowMenu: ACT.fastSongs },
  "row-menu": { ...old, expanded: [ACT.fastSongs], reveal: ACT.fastSongs, rowMenu: ACT.fastSongs },
  over: { ...b, sections: "over", reveal: ACT.preRoll },
  free: { ...b, sections: "free", reveal: ACT.preRoll },
  editor: { ...b, editorOpen: ACT.fastSongs },
  reorder: { ...b, reorder: { selected: ACT.fastSongs } },
  "delete": { ...b, confirmDelete: ACT.fastSongs },
  before: old,
  convert: { ...old, sectionStart: { id: ACT.fastSongs, mode: "convert" } },
  "convert-example": { ...old, sectionStart: { id: ACT.fastSongs, mode: "convert", with: { minutes: { [SEC.angels]: "5", [SEC.joy]: "10" } } } },
  "convert-over": { ...old, sectionStart: { id: ACT.slowSongs, mode: "convert", with: { minutes: { [SEC.steadfast]: "10", [SEC.even]: "13" } } } },
  "convert-none": { ...old, sectionStart: { id: ACT.slowSongs, mode: "convert", with: { kind: "none", minutes: { [SEC.steadfast]: "10", [SEC.even]: "13" } } } },
  "convert-long": { ...old, sectionStart: { id: ACT.fastSongs, mode: "convert", with: { split: false } } },
  "convert-plain": { ...old, sectionStart: { id: ACT.mc1, mode: "convert" } },
  timing: { ...b, sectionStart: { id: ACT.fastSongs, mode: "timing" } },
  "timing-length": { ...b, sectionStart: { id: ACT.slowSongs, mode: "timing" } },
  "timing-none": { ...b, sectionStart: { id: SEC.welcome, mode: "timing" } },
  "timing-bad": { ...b, sectionStart: { id: ACT.fastSongs, mode: "timing", with: { end: 535 } } },
  template: { ...b, service: "t1" },
  empty: { ...b, empty: true },
};
export default function Page() {
  const [q, setQ] = useState<URLSearchParams | null>(null);
  useEffect(() => setQ(new URLSearchParams(location.search)), []);
  useEffect(() => {
    if (!q?.get("compare")) return;
    const again = setInterval(() => {
      const t = [...document.querySelectorAll<HTMLElement>(".v3-cmp-qt")].find((x) => x.textContent?.includes("11AM"));
      if (t?.getAttribute("aria-pressed") === "true") clearInterval(again);
      else t?.click();
    }, 500);
    return () => clearInterval(again);
  }, [q]);
  if (!q) return null;
  const s = q.get("s") ?? "";
  if (s === "templates") return <ServicesTemplates />;
  const base = S[s];
  if (!base)
    return (
      <main className="review">
        <h1>Runsheet 255 · R1</h1>
        <p>Section headings and song timing. Made-up data, nothing saves.</p>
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
