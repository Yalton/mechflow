import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const here = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    // Resolve the workspace packages to their source so mcp tests run without
    // a prior `pnpm -r build`.
    alias: {
      "@mechflow/core": resolve(here, "../core/src/index.ts"),
      "@mechflow/files": resolve(here, "../files/src/index.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["test/**/*.test.ts"],
    // The searches take under a second alone, but over 5 s on a busy machine.
    testTimeout: 30_000,
  },
});
