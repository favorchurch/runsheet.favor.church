"use client";
import { useEffect, useState } from "react";
import { R6Screen } from "@/v3/live-edit/fixtures/screens";
import { ACT } from "@/v3/workspace/fixtures/data";
import { SCENES, byId } from "./scenes";
import { Layer } from "./Layer";

export default function Page() {
  const [q, setQ] = useState<URLSearchParams | null>(null);
  useEffect(() => setQ(new URLSearchParams(location.search)), []);
  if (!q) return null;
  const scene = byId(q.get("s") || "");
  if (!scene) {
    const groups = [...new Set(SCENES.map((s) => s.group))];
    return (
      <main className="review">
        <h1>Runsheet 542 · Save and Cancel · R1</h1>
        <p>Nothing is stored until Save. The real app from origin/main with mock edits on top. Fixture data, made-up names. Buttons in the bar, the editor and the dialogs step to the next state.</p>
        {groups.map((group) => (
          <section key={group}>
            <h2>{group}</h2>
            <ul>
              {SCENES.filter((s) => s.group === group).map((s) => (
                <li key={s.id}>
                  <span>{s.name}</span>
                  <a href={"?s=" + s.id}>Open</a>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </main>
    );
  }
  const viewer = scene.state === "readonly";
  const cards = scene.view === "cards";
  const editorOpen = cards && !["saved", "cancelled", "reorder", "readonly", "found"].includes(scene.state) ? (scene.state === "new" ? 99 : ACT.mc2) : undefined;
  return (
    <Layer scene={scene} played={q.get("go") === "1"}>
      <R6Screen
        service={scene.live ? "sun9" : "sun9b"}
        bulk={!cards}
        editing={!viewer}
        role={viewer ? "volunteer" : "planner"}
        offline={scene.state === "offline"}
        editorOpen={editorOpen}
        draftNew={cards && scene.state === "new"}
        disclosures={scene.state === "roles" ? ["roles"] : undefined}
        reorder={scene.state === "reorder" ? { selected: ACT.mc2, moves: [{ id: ACT.mc2, from: 6, to: 4 }, { id: ACT.preRoll, from: 2, to: 3 }] } : undefined}
      />
    </Layer>
  );
}
