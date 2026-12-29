// Install the packed release into an empty folder and use it like a visitor:
//   node scripts/pack-release.mjs && node scripts/smoke-release.mjs
import assert from "node:assert/strict";
import { execSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const file = fileURLToPath(new URL(`../dist/mechflow-${version}.tgz`, import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "mechflow-smoke-"));
const children = [];

/** Start the command and resolve with the first stdout text matching `pattern`. */
function start(args, pattern) {
  const command = join(dir, "node_modules/@yalton/mechflow/bin/mechflow.mjs");
  const child = spawn(process.execPath, [command, ...args], {
    cwd: dir,
    stdio: ["pipe", "pipe", "inherit"],
  });
  children.push(child);
  let out = "";
  const matched = new Promise((done, fail) => {
    child.stdout.on("data", (chunk) => {
      out += chunk;
      const match = pattern.exec(out);
      if (match) done(match);
    });
    child.on("exit", (code) =>
      fail(new Error(`mechflow ${args.join(" ")} stopped with ${code}: ${out}`)),
    );
  });
  return { child, matched };
}

try {
  writeFileSync(join(dir, "package.json"), "{}");
  execSync(`npm install --no-audit --no-fund "${file}"`, { cwd: dir, stdio: "inherit" });

  const [, url] = await start(["--port", "0"], /listening on (http:\S+)/).matched;
  const page = await (await fetch(url)).text();
  const script = /src="([^"]+\.js)"/.exec(page)[1];
  assert.equal((await fetch(new URL(script, url))).status, 200);

  const { models } = await (await fetch(`${url}/api/models`)).json();
  assert.ok(models.length >= 5, "the example models are listed");
  const path = models[0].path ?? models[0];
  const { yaml, hash } = await (await fetch(`${url}/api/models/${path}`)).json();

  // Another program's edit reaches open pages; the page's save reaches the file.
  const socket = new WebSocket(`${url.replace("http", "ws")}/ws`);
  await new Promise((done, fail) => {
    socket.onopen = done;
    socket.onerror = fail;
  });
  const changed = new Promise((done) => {
    socket.onmessage = ({ data }) => done(JSON.parse(data));
  });
  const saved = await fetch(`${url}/api/models/${path}`, {
    method: "PUT",
    headers: { "if-match": hash },
    body: `${yaml}# saved by the smoke test\n`,
  });
  assert.equal(saved.status, 200);
  assert.match(readFileSync(join(dir, "models", path), "utf8"), /saved by the smoke test/);
  assert.equal((await changed).type, "model-changed");
  socket.close();

  const agent = start(["mcp", "--models", "models"], /"id":2.*\n/);
  const send = (message) =>
    agent.child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  send({
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "smoke", version: "1" },
    },
  });
  send({ method: "notifications/initialized" });
  send({ id: 2, method: "tools/call", params: { name: "analyze_model", arguments: { path } } });
  assert.doesNotMatch((await agent.matched)[0], /"isError":true/);
  console.log("release package works: page, models, save, live update, MCP server");
} finally {
  await Promise.all(
    children.map(
      (child) =>
        new Promise((done) => {
          if (child.exitCode !== null) return done();
          child.on("exit", done);
          child.kill();
        }),
    ),
  );
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
}
