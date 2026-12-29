import { defineConfig } from 'vitest/config';
import { workerCount } from './vitest.workers';

/**
 * Route vitest's module-fetch temp writes off `/tmp`.
 *
 * `/tmp` is a 32GB tmpfs at ~80% with `usrquota`; the `fetch` RPC writes temp
 * module files there and was being rejected with ENOSPC (-122) during config
 * resolution, which starved the whole suite. This points `tmpDir` at a writable
 * nvme path in the repo so the suite can run. Remove if `/tmp` quota is freed.
 */
export default defineConfig({
  test: {
    tmpDir: '.vitesttmp',
    // jsdom env for the React-rendering tests. Without it vitest defaults to
    // `node`, and `render(<App />)` crashes with `document is not defined`.
    environment: 'jsdom',
    // Inject globals (expect/vi/describe/it...). Tests use the global
    // `expect` without importing it.
    globals: true,
    setupFiles: ['./test/setupAfterEnv.ts'],
    // The first test in a file pays for the cold first render (React Flow,
    // JIT warm-up): about 0.3 s alone, but over 3 s when `pnpm -r test` runs
    // every package at once, close to the 5 s default (mechflow-6gv).
    testTimeout: 15_000,
    maxWorkers: workerCount(),
  },
});
