// Links an account to a person in the tree. The link decides whose details the account sees.
import { approveOption, extras, type Tools } from "./owner-commands.ts";
type TreePerson = { id: string; name: string; born: string; parents: string[] };
const all = async (tools: Tools): Promise<TreePerson[]> =>
  (await tools.call("owner/tree-people")).items;
const describe = (p: TreePerson) =>
  [p.id, p.name, p.born || "?", "parents: " + (p.parents.join(", ") || "-")].join(" | ");
async function find(tools: Tools, id: string) {
  const p = (await all(tools)).find((p) => p.id === id);
  if (!p) throw Error("No living person with this id in the tree. Nothing was changed.");
  return p;
}
async function link(tools: Tools, email: string, p: TreePerson) {
  await tools.call("owner/link", { email, person: p.id });
  tools.say("Linked " + email + " to: " + describe(p));
}
extras.push({
  help: `npm run owner tree <name>            find a living person in the tree and their id
npm run owner link <email> <id>      this account is that person
npm run owner unlink <email>         back to names and years only`,
  handles: ([command]) => ["tree", "link", "unlink"].includes(command),
  run: async (tools, [command, ...rest]) => {
    if (command === "tree") {
      const words = rest.join(" ").toLowerCase().split(/\s+/).filter(Boolean);
      const found = (await all(tools)).filter((p) =>
        words.every((w) => p.name.toLowerCase().includes(w)),
      );
      tools.say(found.map(describe).join("\n") || "Nobody was found.");
    } else if (command === "link" && rest.length === 2)
      await link(tools, rest[0], await find(tools, rest[1]));
    else if (command === "unlink" && rest.length === 1) {
      await tools.call("owner/link", { email: rest[0], person: "" });
      tools.say("The link has ended.");
    } else throw Error("Use: tree <name>, link <email> <id> or unlink <email>.");
  },
});
// npm keeps words that start with dashes for itself, so the option is the plain word "is".
// The person is checked before the approval, so a typing mistake approves nobody.
approveOption.run = async (tools, account, options) => {
  if (options.length !== 2 || options[0] !== "is")
    throw Error("Use: approve <number> is <id>. Nobody was approved.");
  const p = await find(tools, options[1]);
  return () => link(tools, account.email, p);
};
