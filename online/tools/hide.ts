// Hides somebody from the tree, and decides about relatives who asked for it.
import { extras, type Tools } from "./owner-commands.ts";
const clean = (s: string) => String(s).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ");
const effect = (e: any) =>
  [
    "Hidden: " + [e.name, ...e.children].map(clean).join(", "),
    ...e.staying.map((p: any) => "Stays: " + clean(p.name) + (p.why === "unknown" ? " (age not known)" : " (the other parent did not ask)")),
    `Pictures that go: ${e.alone}. Pictures that only lose the name: ${e.shared}.`,
    ...e.papers.map((d: any) => "Document " + d.id + ": " + clean(d.title) + (d.decision ? " [" + d.decision + "]" : " [keep or remove?]")),
  ].join("\n");
// "keep a b remove c"
function papers(words: string[]) {
  const out = { keep: [] as string[], remove: [] as string[] };
  let into: string[] | undefined;
  for (const w of words)
    if (w === "keep" || w === "remove") into = out[w];
    else if (into) into.push(w);
    else throw Error('Did not understand "' + clean(w) + '". Nothing was changed.');
  return out;
}
async function find(tools: Tools, id: string) {
  const r = (await tools.call("owner/hidden")).items.find((i: any) => i.id === id);
  if (!r) throw Error("No request with this id. Nothing was changed.");
  return r;
}
extras.push({
  help: `npm run owner hide <person>           show what hiding this person means
npm run owner hide <person> yes [keep <document>...] [remove <document>...]
npm run owner hidden                 who asked not to appear in the tree
npm run owner hidden approve <id> [keep <document>...] [remove <document>...]
npm run owner hidden decline <id> <reason>`,
  handles: ([command]) => command === "hide" || command === "hidden",
  run: async (tools, [command, ...rest]) => {
    if (command === "hide" && rest.length === 1) {
      tools.say(effect(await tools.call("owner/hidden/look/" + encodeURIComponent(rest[0]))));
      tools.say("Nothing was changed.");
    } else if (command === "hide" && rest[1] === "yes") {
      await tools.call("owner/hidden/add", { person: rest[0], ...papers(rest.slice(2)) });
      tools.say("Hidden on the site. The details are deleted with online:private.");
    } else if (command === "hidden" && !rest.length) {
      const { items } = await tools.call("owner/hidden");
      tools.say(items.map((i: any) => i.id + " · " + i.state + (i.by ? " · asked by " + clean(i.by) : "") + (i.close ? " · the account goes too" : "") + "\n" + effect(i)).join("\n\n") || "Nobody asked.");
    } else if (command === "hidden" && rest[0] === "approve" && rest[1]) {
      const { rev } = await find(tools, rest[1]);
      await tools.call("owner/hidden/decide", { id: rest[1], rev, to: "approved", ...papers(rest.slice(2)) });
      tools.say("Approved. The details are deleted with online:private.");
    } else if (command === "hidden" && rest[0] === "decline" && rest[1]) {
      const { rev } = await find(tools, rest[1]);
      await tools.call("owner/hidden/decide", { id: rest[1], rev, to: "declined", note: rest.slice(2).join(" ") });
      tools.say("Declined. The person is in the tree again.");
    } else throw Error("Use: hide <person>, hidden, hidden approve <id> or hidden decline <id> <reason>.");
  },
});
