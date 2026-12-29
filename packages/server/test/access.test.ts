import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { createAccessCheck, serve, type ServerHandle } from "../src/index.js";

describe("createAccessCheck", () => {
  const check = createAccessCheck(["models.example", "Proxy.Example"]);
  const allowed: Record<string, string | undefined>[] = [
    { host: "localhost:3000" },
    { host: "127.0.0.1:3000" },
    { host: "[::1]:3000" },
    { host: "192.0.2.7:3000" },
    { host: "localhost:3000", origin: "http://localhost:3000" },
    { host: "[::1]:3000", origin: "http://[::1]:3000" },
    { host: "localhost", origin: "http://localhost" },
    { host: "models.example", origin: "https://models.example" },
    { host: "127.0.0.1:3000", origin: "https://proxy.example" },
  ];
  const refused: Record<string, string | undefined>[] = [
    {},
    { host: "" },
    { host: "other.example:3000" },
    { host: "other.example:3000", origin: "http://other.example:3000" },
    { host: "localhost.other.example" },
    { host: "localhost:3000", origin: "http://other.example" },
    { host: "localhost:3000", origin: "http://localhost:8080" },
    { host: "localhost:3000", origin: "http://127.0.0.1:3000" },
    { host: "localhost:3000", origin: "null" },
  ];
  it.each(allowed)("allows %j", (headers) => expect(check({ headers })).toBeNull());
  it.each(refused)("refuses %j", (headers) => expect(check({ headers })).toEqual(expect.any(String)));
});

describe("a running server", () => {
  let root: string;
  let handle: ServerHandle;
  let port: number;

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), "mechflow-access-"));
    handle = await serve({ modelsRoot: root, webDist: root });
    await new Promise<void>((resolve) => handle.server.listen(0, "127.0.0.1", resolve));
    port = (handle.server.address() as AddressInfo).port;
  });
  afterEach(async () => {
    await handle.close();
    rmSync(root, { recursive: true, force: true });
  });

  const createFolder = (headers: Record<string, string>): Promise<number> =>
    new Promise((resolve, reject) => {
      const req = http.request({ port, host: "127.0.0.1", method: "POST", path: "/api/folders", headers }, (res) => {
        res.resume();
        res.on("end", () => resolve(res.statusCode!));
      });
      req.on("error", reject);
      req.end(JSON.stringify({ path: "game" }));
    });

  it("accepts its own page and plain programs", async () => {
    expect(await createFolder({ origin: `http://127.0.0.1:${port}` })).toBe(201);
    rmSync(join(root, "game"), { recursive: true });
    expect(await createFolder({})).toBe(201);
  });

  it("refuses other pages before anything is written", async () => {
    expect(await createFolder({ origin: "http://other.example" })).toBe(403);
    expect(await createFolder({ host: "other.example" })).toBe(403);
    expect(readdirSync(root)).toEqual([]);
  });

  it("guards live updates the same way", async () => {
    const open = (origin?: string): Promise<string> =>
      new Promise((resolve) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, origin ? { origin } : {});
        ws.on("open", () => { ws.close(); });
        ws.on("close", (code) => resolve(code === 1006 ? "refused" : "opened"));
        ws.on("error", () => undefined);
      });
    expect(await open()).toBe("opened");
    expect(await open(`http://127.0.0.1:${port}`)).toBe("opened");
    expect(await open("http://other.example")).toBe("refused");
  });
});
