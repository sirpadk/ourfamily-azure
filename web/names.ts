// The trees show a recorded married name with the family name from birth in brackets.
import { isMarriedName, type Person } from "../src/graph";
export function treeName(p: Person) {
  const married = p.names?.find(isMarriedName)?.value;
  if (!married || married === p.name) return p.name;
  // What the two names share at the start is the given name.
  const birth = p.name.split(/\s+/),
    now = married.split(/\s+/);
  let same = 0;
  while (same < birth.length && birth[same] === now[same]) same++;
  // Without a shared given name nobody can tell which part is the family name.
  const family = same ? birth.slice(same).join(" ") : p.name;
  return family ? married + " (" + family + ")" : married;
}
