import { spawn } from "node:child_process";
import { connect } from "node:net";
import { join } from "node:path";
import { home } from "../../src/files.ts";
export const inUse = (port: number, host = "127.0.0.1") =>
  new Promise<boolean>((done) => {
    const s = connect(port, host);
    s.once("connect", () => (s.destroy(), done(true)));
    s.once("error", () => done(false));
  });
// Microsoft's storage emulator, reachable from this computer only.
export async function startEmulator(
  key: string,
  ports: { blob: number; queue: number; table: number },
  folder?: string,
) {
  for (const p of [ports.blob, ports.queue, ports.table])
    if (await inUse(p)) throw Error("Port " + p + " is in use. Is the site already running?");
  const child = spawn(
    process.execPath,
    [
      join(home, "node_modules/azurite/dist/src/azurite.js"),
      "--silent",
      "--skipApiVersionCheck",
      "--disableTelemetry",
      "--blobPort",
      String(ports.blob),
      "--queuePort",
      String(ports.queue),
      "--tablePort",
      String(ports.table),
      ...(folder ? ["--location", folder] : ["--inMemoryPersistence"]),
    ],
    {
      env: { ...process.env, AZURITE_ACCOUNTS: "local:" + key },
      stdio: "ignore",
      windowsHide: true,
    },
  );
  const stop = () => child.kill();
  process.once("exit", stop);
  for (let i = 0; i < 150; i++) {
    if ((await inUse(ports.blob)) && (await inUse(ports.table))) return { stop, child };
    if (child.exitCode !== null) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  stop();
  throw Error("The storage emulator did not start");
}
