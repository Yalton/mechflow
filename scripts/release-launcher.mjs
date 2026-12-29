#!/usr/bin/env node
// The `mechflow` command of a release package (see pack-release.mjs).
//   mechflow [server options]      starts the web app
//   mechflow mcp --models <dir>    starts the MCP server for agents
import { cpSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);

if (args[0] === "mcp") {
  process.argv.splice(2, 1);
  await import("../packages/mcp/dist/bin.js");
} else {
  if (args.includes("--help") || args.includes("-h")) {
    console.log("usage: mechflow mcp --models <dir>   (MCP server for agents)");
  } else if (
    !args.some((arg) => arg === "--models" || arg.startsWith("--models=")) &&
    !existsSync("models")
  ) {
    // First start in a new folder: give the visitor something to open.
    cpSync(fileURLToPath(new URL("../models", import.meta.url)), "models", { recursive: true });
    console.log(`Created ${resolve("models")} with example models.`);
  }
  await import("../packages/server/dist/bin.js");
}
