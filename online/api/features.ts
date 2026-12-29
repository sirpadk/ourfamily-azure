// Features beside the login register here. Each has its own module, storage and routes.
import type { Account, Answer, Parts } from "./app.ts";
import { changes } from "../changes/api.ts";
import { openChanges } from "../changes/store.ts";
import { hidden } from "../hidden/api.ts";
import type { Tree } from "./levels.ts";
import { pictures } from "../pictures/api.ts";
import { openPictures } from "../pictures/store.ts";
import type { Settings } from "./settings.ts";
export type Feature = {
  // Exact paths that may receive more than the usual 45 kB, with their limit in bytes.
  uploads?: Record<string, number>;
  extend?: (parts: Parts) => void;
  revise?: (tree: Tree, owner: boolean) => Promise<Tree>;
  // Adds to the answer of the tree what this account may see of the feature.
  dress?: (answer: Answer, account: Account) => Promise<Answer>;
};
const list = ({ storage, codeSecret }: Settings): Feature[] => {
  const stores = { changes: openChanges(storage), pictures: openPictures(storage) },
    private_ = hidden({ storage, secret: codeSecret, ...stores });
  // The order counts: somebody whom a relative added on the site can be hidden as well.
  return [
    changes({ storage, store: stores.changes, knows: private_.knows, busy: private_.busy }),
    private_,
    pictures({ storage, store: stores.pictures }),
  ];
};
export function features(settings: Settings): Required<Feature> {
  const all = list(settings);
  return {
    uploads: Object.assign({}, ...all.map((f) => f.uploads)),
    extend: (parts) => all.forEach((f) => f.extend?.(parts)),
    revise: async (tree, owner) => {
      for (const f of all) if (f.revise) tree = await f.revise(tree, owner);
      return tree;
    },
    dress: async (answer, account) => {
      for (const f of all) if (f.dress) answer = await f.dress(answer, account);
      return answer;
    },
  };
}
