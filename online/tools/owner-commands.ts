// Commands of other features. owner.ts looks here before its own commands.
export type Tools = {
  // GET without a body, POST with one. The path is relative to /api/.
  call: (path: string, body?: object) => Promise<any>;
  bytes: (path: string) => Promise<Buffer>;
  say: (line: string) => void;
};
export type Extra = {
  handles: (args: string[]) => boolean;
  run: (tools: Tools, args: string[]) => Promise<void>;
  help: string;
};
export const extras: Extra[] = [];

// "approve <one number> --something": runs before anything is approved.
// It returns what to do after the approval, or undefined when the owner still has to confirm.
export type ApproveOption = (
  tools: Tools,
  account: { email: string; name: string },
  options: string[],
) => Promise<(() => Promise<void>) | undefined>;
export const approveOption: { run?: ApproveOption } = {};
