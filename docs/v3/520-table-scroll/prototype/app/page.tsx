"use client";
import { useEffect, useState } from "react";
import { R6Screen } from "@/v3/live-edit/fixtures/screens";
import { fixtureRegistry } from "@/v3/fixtures/registry";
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
        <h1>Runsheet 520 · R1</h1>
        <p>The table view's top bars scroll away, and the view buttons say Cards and Table. Made-up people and services, nothing saves.</p>
        <p>
          <b>New</b> is the design. <b>New + return row</b> is option B: one thin row comes back when you scroll up. <b>Today</b> is the app as it is now.
        </p>
        {Object.entries(scenes as Record<string, string[][]>).map(([group, list]) => (
          <section key={group}>
            <h2>{group}</h2>
            <ul>
              {list.map(([name, query]) => (
                <li key={name}>
                  <span>{name}</span>
                  <a href={"?" + query}>New</a>
                  <a href={"?" + query + "&back=1"}>New + return row</a>
                  <a href={"?" + query + "&scroll=today&names=0"}>Today</a>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </main>
    );
  if (fx) {
    const F = fixtureRegistry[fx];
    return F ? <F /> : <p>No fixture {fx}</p>;
  }
  return <R6Screen service="sun9b" bulk={!state.startsWith("timeline")} editing role={state.includes("viewer") ? "volunteer" : "planner"} />;
}
