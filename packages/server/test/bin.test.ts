import { spawn, type ChildProcess } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

/** The built command, as a user runs it (`pnpm -r build` comes first). */
const BIN = fileURLToPath(new URL("../dist/bin.js", import.meta.url));

let dir: string;
let children: ChildProcess[];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "mechflow-bin-"));
  children = [];
});

afterEach(async () => {
  await Promise.all(
    children.map(
      (child) =>
        new Promise<void>((resolve) => {
          if (child.exitCode !== null || child.signalCode !== null) return resolve();
          child.once("exit", () => resolve());
          child.kill();
        }),
    ),
  );
  rmSync(dir, { recursive: true, force: true });
});

function start(...args: string[]) {
  // Not the repository root: the web app must be found from anywhere.
  const child = spawn(process.execPath, [BIN, ...args], {
    cwd: dir,
    stdio: ["ignore", "pipe", "pipe"],
  });
  children.push(child);
  let out = "";
  let err = "";
  const exit = new Promise<{ code: number | null; err: string }>((resolve) => {
    child.on("close", (code) => resolve({ code, err }));
  });
  child.stderr.on("data", (chunk) => (err += chunk));
  const url = new Promise<string>((resolve, reject) => {
    child.stdout.on("data", (chunk) => {
      out += chunk;
      const found = /listening on (http:\S+)/.exec(out)?.[1];
      if (found) resolve(found);
    });
    void exit.then(() => reject(new Error(`exited early: ${err}`)));
  });
  url.catch(() => undefined);
  return { exit, url, errors: () => err };
}

// Each test starts Node, which takes seconds on a busy machine.
describe("mechflow-serve", { timeout: 60_000 }, () => {
  it("serves the web app when started from another folder", async () => {
    mkdirSync(join(dir, "models"));
    const url = await start("--port", "0").url;
    const page = await fetch(url);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('<div id="root">');
  });

  it("names the busy port and stops", async () => {
    const other = createServer().listen(0, "127.0.0.1");
    await new Promise((resolve) => other.once("listening", resolve));
    const { port } = other.address() as AddressInfo;
    try {
      const { code, err } = await start("--port", String(port), "--models", dir).exit;
      expect(code).toBe(1);
      expect(err).toBe(
        `mechflow: port ${port} is already in use. ` +
          "Stop the other program, or choose another port with --port <n>.\n",
      );
    } finally {
      other.close();
    }
  });

  it("names a missing models folder and stops", async () => {
    const missing = join(dir, "nowhere");
    const { code, err } = await start("--port", "0", "--models", missing).exit;
    expect(code).toBe(1);
    expect(err).toContain(`there is no models folder at ${missing}`);
  });

  it.each([
    ["--port", "abc"],
    ["--port", "70000"],
    ["--prot", "3000"],
  ])("refuses %s %s", async (...args) => {
    const { code, err } = await start(...args).exit;
    expect(code).toBe(1);
    expect(err).toContain(args[1] === "3000" ? "--prot" : `"${args[1]}" is not a port number`);
  });

  // Windows has no read-only folders, and root may write anywhere.
  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "explains a folder it cannot write",
    async () => {
      writeFileSync(
        join(dir, "game.yaml"),
        "version: 1\nname: Game\nproperties: []\nsubsystems: []\nnodes: []\nedges: []\n",
      );
      chmodSync(dir, 0o555);
      try {
        const server = start("--port", "0", "--models", dir);
        const response = await fetch(`${await server.url}/api/models/game.yaml`, {
          method: "PUT",
          body: "version: 1\nname: Changed\nproperties: []\nsubsystems: []\nnodes: []\nedges: []\n",
        });
        expect(response.status).toBe(500);
        expect(((await response.json()) as { error: string }).error).toContain(
          "Check the folder's permissions",
        );
        expect(server.errors()).toContain(`cannot write to ${dir}`);
      } finally {
        chmodSync(dir, 0o755);
      }
    },
  );
});
