"use client";
import { useEffect, useState } from "react";
import { R6Screen } from "@/v3/live-edit/fixtures/screens";
import { fixtureRegistry } from "@/v3/fixtures/registry";
import { TypeControlsStartOpen } from "@/v3/type-controls/TypeControls";
import { Welcome } from "@/v3/welcome/Welcome";
import scenes from "./scenes.json";
export default function Page() {
  const [q, setQ] = useState<URLSearchParams | null>(null);
  useEffect(() => setQ(new URLSearchParams(location.search)), []);
  if (!q) return null;
  const fx = q.get("fx");
  const state = q.get("state") || (fx ? "" : "Review");
  if (state === "Review")
    return (
      <main className="review">
        <h1>Runsheet 521 · first-time welcome · R1</h1>
        <p>A one-time welcome that asks for the look and the text size, and Green renamed Rosemary. Fixture data only. Each link sets what the device has saved, then loads the page as the app would.</p>
        {Object.entries(scenes as Record<string, string[][]>).map(([group, list]) => (
          <section key={group}>
            <h2>{group}</h2>
            <ul>
              {list.map(([name, query]) => (
                <li key={name}>
                  <span>{name}</span>
                  <a href={"?" + query}>Open</a>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </main>
    );
  const variant = q.get("v") === "b" ? "b" : "a";
  if (fx) {
    const F = fixtureRegistry[fx];
    return F ? (
      <>
        <F />
        {/* a calm page: Home, Services, Roster. It waits while a service is running. */}
        <Welcome hold={q.get("live") === "1"} variant={variant} />
      </>
    ) : (
      <p>No fixture {fx}</p>
    );
  }
  const timeline = state.startsWith("timeline");
  return (
    <TypeControlsStartOpen.Provider value={q.get("aa") === "open"}>
      <R6Screen service={state.includes("live") ? "sun9" : "sun9b"} bulk={!timeline} editing={!state.includes("viewer")} role={state.includes("viewer") ? "volunteer" : "planner"} />
      {/* a runsheet is open: the welcome always waits */}
      <Welcome hold variant={variant} />
    </TypeControlsStartOpen.Provider>
  );
}
