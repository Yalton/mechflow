import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { analyzeModel, parseModelYaml } from "@mechflow/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMcpServer } from "../src/server.js";

/** The documentation is the first thing people copy, so its examples must work. */
const REPO = fileURLToPath(new URL("../../../", import.meta.url));

function codeBlocks(file: string, language: string): string[] {
  const text = readFileSync(path.join(REPO, file), "utf8").replace(/\r\n/g, "\n");
  return [...text.matchAll(/^( *)```(\w+)\n([\s\S]*?)^ *```$/gm)]
    .filter((match) => match[2] === language)
    .map((match) => match[3]!);
}

describe("documented models", () => {
  it.each(["README.md", "docs/mcp.md"])("%s has a sample model that loads without warnings", (file) => {
    const models = codeBlocks(file, "yaml").filter((block) => block.startsWith("version:"));
    expect(models.length).toBeGreaterThan(0);
    for (const yaml of models) {
      const parsed = parseModelYaml(yaml);
      expect(parsed).toMatchObject({ ok: true });
      if (parsed.ok) expect(analyzeModel(parsed.model).summary).toMatchObject({ errors: 0, warnings: 0 });
    }
  });
});

describe("the worked example in docs/mcp.md", () => {
  let root: string;
  let client: Client;

  beforeEach(async () => {
    root = mkdtempSync(path.join(tmpdir(), "mechflow-docs-"));
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    client = new Client({ name: "docs-test", version: "0.0.0" });
    await Promise.all([createMcpServer(root).connect(serverSide), client.connect(clientSide)]);
  });
  afterEach(async () => {
    await client.close();
    rmSync(root, { recursive: true, force: true });
  });

  it("gives the documented answers at every step", async () => {
    const blocks = codeBlocks("docs/mcp.md", "json").map((block) => JSON.parse(block) as unknown);
    const calls = blocks.filter(
      (block): block is { name: string; arguments: Record<string, unknown> } =>
        (block as { arguments?: { path?: string } }).arguments?.path === "watershed.yaml",
    );
    const run = async (name: string): Promise<unknown> => {
      const call = calls.find((candidate) => candidate.name === name);
      expect(call, `docs/mcp.md shows a ${name} call`).toBeDefined();
      const result = await client.callTool(call!);
      const [content] = result.content as { text: string }[];
      expect(result.isError, content!.text).toBeFalsy();
      return JSON.parse(content!.text);
    };

    const documentedGhosts = blocks[blocks.findIndex((block) => (block as { name?: string }).name === "list_ghost_edges") + 1];
    await run("write_model");
    expect(await run("list_ghost_edges")).toEqual(documentedGhosts);
    await run("add_interaction");
    expect(await run("list_ghost_edges")).toEqual([]);

    await run("write_model");
    await run("mark_no_interaction");
    expect(await run("list_ghost_edges")).toEqual([]);
  });
});
