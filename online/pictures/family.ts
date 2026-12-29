// What the pictures need to know about the family. Who may see what is decided in levels.ts, and
// this file only repeats its answer.
import type { Answer } from "../api/app.ts";
import { isPrivate, type Graph } from "../../src/graph.ts";
import type { Veil } from "../hidden/api.ts";

export type Account = { person: { id: string; name: string; tree?: string }; owner: boolean };
export type FamilyView = {
  // Only what this person may see, so names and years taken from it are never too much.
  graph: Graph;
  known: Set<string>;
  // Whether this person has full access to somebody in the tree.
  open: (person: string) => boolean;
  veil?: Veil;
};
export function familyView({ graph, limited = [], veil }: Answer): FamilyView {
  const known = new Set(graph.people.map((p) => p.id)),
    names = new Set(limited);
  return { graph, known, veil, open: (id) => known.has(id) && !names.has(id) && !isPrivate(id) };
}
