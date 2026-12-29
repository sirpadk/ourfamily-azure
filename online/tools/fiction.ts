// The invented Marin family that comes with the software. The only archive used in tests.
import { join } from "node:path";
import { home, settings } from "../../src/files.ts";
import { empty, merge } from "../../src/graph.ts";
import { sample } from "../../web/sample.ts";
export function fiction() {
  const graph = merge(
    empty("Marin"),
    JSON.parse(JSON.stringify(sample, (_, v) => (v === "" ? undefined : v))),
  );
  const files = new Map(
    graph.media.map((m) => [m.id, join(home, "test/fixtures", m.id + ".jpg")]),
  );
  for (const m of graph.media) {
    m.filename = m.id + ".jpg";
    delete m.sha256;
  }
  return { graph, files, config: settings.parse({ version: 2, title: "Marin" }) };
}
