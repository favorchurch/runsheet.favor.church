"use client";
import { useEffect, useState } from "react";
import { R6Screen, type R6Options } from "@/v3/live-edit/fixtures/screens";
import { GlobalRundown } from "@/v3/workspace/fixtures/global";
import { HomeScene, ServicesScene } from "@/v3/proto543/scenes";
import scenes from "./scenes.json";

const before: R6Options = { clock: "before" };
const live: R6Options = { clock: "during", editing: true };
const D = (prep: R6Options["prep"], more: R6Options = {}) => <R6Screen {...before} {...more} prep={prep} />;
const A = (copyFrom: NonNullable<R6Options["copyFrom"]>, more: R6Options = {}) => <R6Screen {...before} sheet="copyFrom" {...more} copyFrom={copyFrom} />;
const S: Record<string, () => React.ReactNode> = {
  a: () => A({}, { sheet: undefined }),
  "a-menu": () => A({}, { sheet: undefined, open: "more" }),
  "a-menu-unsaved": () => A({ unsaved: true }, { sheet: undefined, open: "more" }),
  "a-menu-offline": () => A({}, { sheet: undefined, open: "more", offline: true }),
  "a-menu-viewer": () => A({}, { sheet: undefined, open: "more", role: "volunteer" }),
  "a-service": () => A({}),
  "a-service-loading": () => A({ stuck: "loading" }),
  "a-service-error": () => A({ stuck: "error" }),
  "a-service-none": () => A({ none: true }),
  "a-rows": () => A({ source: 2280, rows: [6, 8, 900, 901, 11] }),
  "a-rows-loading": () => A({ source: 2280, stuck: "rows-loading" }),
  "a-rows-error": () => A({ source: 2280, stuck: "rows-error" }),
  "a-review": () => A({ source: 2280, rows: [6, 8, 900, 901, 11, 13], step: "review" }),
  "a-review-live": () => A({ source: 2280, rows: [6, 8, 900, 901, 11, 13], step: "review" }, live),
  "a-busy": () => A({ source: 2280, rows: [6, 8, 900, 901, 11, 13], step: "busy" }),
  "a-part": () => A({ source: 2280, rows: [6, 8, 900, 901, 11, 13], step: "part" }),
  b: () => <ServicesScene />,
  "b-viewer": () => <ServicesScene who="viewer" />,
  "b-few": () => <ServicesScene who="viewer" list="few" />,
  "b-empty": () => <ServicesScene list="empty" />,
  "b-error": () => <ServicesScene list="error" />,
  "b-loading": () => <ServicesScene list="loading" />,
  "b-offline": () => <ServicesScene offline />,
  c: () => <ServicesScene global />,
  "c-viewer": () => <ServicesScene who="viewer" global />,
  "c-brisbane": () => <ServicesScene who="brisbane" global />,
  "c-seoul": () => <ServicesScene who="seoul" global />,
  "c-home": () => <HomeScene />,
  "c-home-brisbane": () => <HomeScene who="brisbane" />,
  "c-home-live": () => <HomeScene live />,
  "c-home-offline": () => <HomeScene offline />,
  "c-sheet-viewer": () => <GlobalRundown who="staff" />,
  "c-sheet-brisbane": () => <GlobalRundown who="volunteer" />,
  "c-sheet-editor": () => <GlobalRundown who="editor" />,
  d: () => D({}),
  "d-sheet": () => D({ open: true }),
  "d-earlier": () => D({ open: true, typed: "07:30" }),
  "d-after": () => D({ open: true, typed: "09:30" }),
  "d-zero": () => D({ open: true, typed: "09:00" }),
  "d-saving": () => D({ open: true, typed: "07:30", busy: true }),
  "d-fail": () => D({ open: true, typed: "07:30", error: "Nothing was changed. Try again." }),
  "d-theirs": () => D({ open: true, typed: "07:30", start: 465, theirs: { by: "Paolo Reyes", start: 465 } }),
  "d-leaving": () => D({ open: true, typed: "07:30", leaving: true }),
  "d-table": () => D({}, { bulk: true }),
  "d-viewer": () => D({}, { role: "volunteer" }),
  "d-offline": () => D({}, { offline: true }),
  "d-midnight": () => D({}, { service: "nye" }),
  "d-midnight-sheet": () => D({ open: true, typed: "22:45" }, { service: "nye" }),
  "d-live-read": () => D({}, { clock: "during", top: true }),
  "d-live": () => D({ open: true, typed: "08:10" }, live),
  "d-template": () => D({}, { service: "t1" }),
  "d-global": () => <GlobalRundown who="volunteer" prep={{}} />,
  "d-global-sheet": () => <GlobalRundown who="volunteer" prep={{ canEdit: true, open: true }} />,
};
export default function Page() {
  const [s, setS] = useState<string | null>(null);
  useEffect(() => setS(new URLSearchParams(location.search).get("s") ?? ""), []);
  if (s === null) return null;
  if (S[s]) return <>{S[s]()}</>;
  return (
    <main className="review">
      <h1>Runsheet 543 · four additions · R1</h1>
      <p>Made-up people and services. Nothing saves and nothing reaches Rock.</p>
      {Object.entries(scenes as Record<string, string[][]>).map(([group, list]) => (
        <section key={group}>
          <h2>{group}</h2>
          <ul>{list.map(([name, key]) => (<li key={key}><span>{name}</span><span><a href={"?s=" + key}>Rosemary</a><a href={"?s=" + key + "&look=classic"}>Classic</a></span></li>))}</ul>
        </section>
      ))}
    </main>
  );
}
