#!/usr/bin/env node
import { tsImport } from "tsx/esm/api";
try {
  process.umask(0o077);
  const { run } = await tsImport("./src/cli.ts", import.meta.url);
  await run(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
