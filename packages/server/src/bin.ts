#!/usr/bin/env node
import { accessSync, constants, statSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { DEFAULT_MODELS_ROOT, serve } from "./index.js";

const USAGE =
  "usage: mechflow-serve [--port <n>] [--host <addr>] [--models <dir>] [--allow-host <name>]...";

interface CliOptions {
  port: number;
  host: string;
  modelsRoot: string;
  allowedHosts: string[];
}

/** Stop with one readable line instead of a stack trace. */
function fail(message: string): never {
  console.error(`mechflow: ${message}`);
  process.exit(1);
}

/**
 * Read the command line. Defaults to port 3000, host 127.0.0.1 and
 * `<cwd>/models`. Port 0 picks a free port.
 */
function readOptions(): CliOptions {
  let values;
  try {
    ({ values } = parseArgs({
      options: {
        port: { type: "string", default: "3000" },
        host: { type: "string", default: "127.0.0.1" },
        models: { type: "string", default: DEFAULT_MODELS_ROOT },
        "allow-host": { type: "string", multiple: true, default: [] },
        help: { type: "boolean", short: "h", default: false },
      },
    }));
  } catch (error) {
    fail(`${(error as Error).message}\n${USAGE}`);
  }
  if (values.help) {
    console.log(USAGE);
    process.exit(0);
  }
  const port = Number(values.port);
  if (values.port.trim() === "" || !Number.isInteger(port) || port < 0 || port > 65535) {
    fail(`"${values.port}" is not a port number. Use a whole number from 1 to 65535.`);
  }
  return {
    port,
    host: values.host,
    modelsRoot: resolve(values.models),
    allowedHosts: values["allow-host"],
  };
}

/** Refuse a models folder that is missing; warn about one that cannot be written. */
function checkModelsRoot(modelsRoot: string): void {
  if (!statSync(modelsRoot, { throwIfNoEntry: false })?.isDirectory()) {
    fail(
      `there is no models folder at ${modelsRoot}. Create it, or choose another with --models <dir>.`,
    );
  }
  try {
    accessSync(modelsRoot, constants.W_OK);
  } catch {
    console.warn(
      `mechflow: cannot write to ${modelsRoot}, so saving will fail. Check the folder's permissions.`,
    );
  }
}

const { port, host, modelsRoot, allowedHosts } = readOptions();
checkModelsRoot(modelsRoot);

// Loopback by default: this is a local dev server with no auth. `--host` exists
// for the container, which must bind 0.0.0.0 for its published port to work.
// The watcher feeds live model changes to /ws clients, which re-fetch on
// notification.
const handle = await serve({ modelsRoot, allowedHosts });
handle.server.on("error", (error: NodeJS.ErrnoException) => {
  if (error.code === "EADDRINUSE") {
    fail(
      `port ${port} is already in use. Stop the other program, or choose another port with --port <n>.`,
    );
  }
  fail(`cannot listen on ${host}:${port}: ${error.message}`);
});
handle.server.listen(port, host, () => {
  const addr = handle.server.address();
  const actualPort = addr && typeof addr === "object" ? addr.port : port;
  console.log(`mechflow-server listening on http://${host}:${actualPort}`);
});
