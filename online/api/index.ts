// The only file that knows Azure Functions. One function answers everything under /api.
import {
  app as functions,
  type HttpRequest,
  type HttpResponseInit,
} from "@azure/functions";
import { join } from "node:path";
import { createApi } from "./app.ts";
import { features } from "./features.ts";
import { readSettings } from "./settings.ts";
import { openStore } from "./store.ts";

let api: ReturnType<typeof createApi> | undefined;
function start() {
  const settings = readSettings(process.env);
  return createApi({
    settings,
    store: openStore(settings.storage),
    countries: join(__dirname, "countries.mmdb"),
    ...features(settings),
  });
}
export async function handler(req: HttpRequest): Promise<HttpResponseInit> {
  try {
    api ??= start();
  } catch (e) {
    console.error((e as Error).message);
    return {
      status: 503,
      // The name of the setting helps the owner. Its value is never shown.
      jsonBody: { error: "setup", setting: (e as { setting?: string }).setting },
      headers: { "Cache-Control": "no-store" },
    };
  }
  const read = req.method !== "GET" && req.method !== "HEAD";
  const res = await api.fetch(
    new Request(req.url, {
      method: req.method,
      headers: [...req.headers.entries()],
      ...(read && { body: await req.arrayBuffer() }),
    }),
  );
  return {
    status: res.status,
    headers: [...res.headers.entries()] as [string, string][],
    body: new Uint8Array(await res.arrayBuffer()),
  };
}
functions.http("api", {
  route: "{*path}",
  methods: ["GET", "POST"],
  // Azure Static Web Apps puts its own gate in front. The login check is ours.
  authLevel: "anonymous",
  handler,
});
