import http from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createAccessCheck, type AccessCheck } from "./access.js";
import { createRequestHandler } from "./api.js";
import { createWatcher } from "./watch.js";
import { attachWebSocketServer } from "./ws.js";

/** Package name, exposed for diagnostics and tests. */
export const PACKAGE = "@mechflow/server";

export interface ServerOptions {
  /** Directory scanned for model YAML files (default: `<cwd>/models`). */
  modelsRoot?: string;
  /** Directory served as static files (default: the web package's build). */
  webDist?: string;
  /** Extra host names a browser may use to reach the server. */
  allowedHosts?: string[];
}

export const DEFAULT_MODELS_ROOT = join(process.cwd(), "models");
/** The web build next to this package, wherever the server is started from. */
export const DEFAULT_WEB_DIST = fileURLToPath(new URL("../../web/dist", import.meta.url));

/**
 * Build the mechflow request handler for the given roots. The returned server
 * is not listening; call `.listen(port, "127.0.0.1")` to start it. The server
 * binds to localhost only by convention (see bin.ts and the tests).
 */
export function createServer(options: ServerOptions = {}): http.Server {
  const { modelsRoot = DEFAULT_MODELS_ROOT, webDist = DEFAULT_WEB_DIST } = options;
  return createGuardedServer(modelsRoot, webDist, createAccessCheck(options.allowedHosts));
}

function createGuardedServer(modelsRoot: string, webDist: string, access: AccessCheck): http.Server {
  const handler = createRequestHandler(modelsRoot, webDist);
  return http.createServer((req, res) => {
    const refusal = access(req);
    if (refusal !== null) {
      // Close the connection instead of reading a body we will not use.
      res.writeHead(403, { "content-type": "application/json; charset=utf-8", connection: "close" });
      res.end(JSON.stringify({ error: refusal }, null, 2));
      return;
    }
    return handler(req, res);
  });
}

export { createAccessCheck } from "./access.js";
export { createRequestHandler } from "./api.js";
export {
  handleListModels,
  handleGetModel,
  handlePutModel,
  handleReport,
  handleStatic,
  readBody,
} from "./api.js";

export type { Broadcaster } from "./ws.js";
export { WS_PATH } from "./ws.js";
export type { ModelWatchEvent, WatcherHandle } from "./watch.js";
export { DEBOUNCE_MS } from "./watch.js";

/** A running server plus a `close` that stops watching and closes the port. */
export interface ServerHandle {
  server: http.Server;
  close(): Promise<void>;
}

/**
 * Start the full server: HTTP + static serving, the `/ws` WebSocket endpoint,
 * and file watching that broadcasts change notifications. The returned
 * `close` cleanly stops the watcher and the listener.
 */
export async function serve(options: ServerOptions = {}): Promise<ServerHandle> {
  const { modelsRoot = DEFAULT_MODELS_ROOT, webDist = DEFAULT_WEB_DIST } = options;
  const access = createAccessCheck(options.allowedHosts);
  const server = createGuardedServer(modelsRoot, webDist, access);
  const broadcaster = attachWebSocketServer(server, access);
  const watcher = createWatcher(modelsRoot, (event) => broadcaster.sendAll(event));
  return {
    server,
    close: async () => {
      watcher.close();
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    },
  };
}
