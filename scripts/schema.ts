import { z } from "zod";
import { batch, format } from "../src/graph.ts";
import { writeFileSync } from "node:fs";
writeFileSync(
  "web/public/schema.json",
  JSON.stringify(z.toJSONSchema(batch, { target: "draft-7" }), null, 2),
);

const snapshot = batch.required({
  title: true,
  version: true,
  people: true,
  relationships: true,
  places: true,
  events: true,
  sources: true,
  media: true,
  notes: true,
});
writeFileSync(
  "web/public/atlas-v" + format + ".schema.json",
  JSON.stringify(z.toJSONSchema(snapshot, { target: "draft-7" }), null, 2) +
    "\n",
);
import { collections, settings } from "../src/files.ts";
writeFileSync(
  "web/public/records.json",
  JSON.stringify(
    Object.fromEntries(
      Object.entries({ family: settings, ...collections }).map(([k, s]) => [
        k,
        z.toJSONSchema(s, { target: "draft-7" }),
      ]),
    ),
    null,
    2,
  ) + "\n",
);
