// Pack mechflow into one npm-style file that needs nothing but Node:
//   pnpm -r build && node scripts/pack-release.mjs   ->  dist/mechflow-<version>.tgz
// Attach it to a GitHub release; `npx <its URL>` then starts mechflow. The
// folder layout matches the repository, so the server finds the web build.
import { execSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL("..", import.meta.url));
const out = join(root, "dist", "mechflow");
const run = (command, cwd = root) => execSync(command, { cwd, encoding: "utf8", maxBuffer: 1e8 });
const meta = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));

if (!existsSync(join(root, "packages/web/dist/index.html"))) {
  console.error("Run `pnpm -r build` first.");
  process.exit(1);
}
rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, "bin"), { recursive: true });

for (const name of ["server", "mcp"]) {
  await build({
    entryPoints: [join(root, "packages", name, "dist", "bin.js")],
    outfile: join(out, "packages", name, "dist", "bin.js"),
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node22",
    external: ["fsevents"],
    // Some bundled libraries are CommonJS and call require() for Node's own modules.
    banner: {
      js: 'import { createRequire as nodeRequire } from "node:module"; const require = nodeRequire(import.meta.url);',
    },
    logLevel: "warning",
  });
}

const copy = (from, to = from) => cpSync(join(root, from), join(out, to), { recursive: true });
copy("scripts/release-launcher.mjs", "bin/mechflow.mjs");
copy("packages/web/dist/index.html");
copy("packages/web/dist/assets");
copy("fixtures/examples", "models/examples");
copy("README.md");
copy("LICENSE");
writeFileSync(join(out, "THIRD_PARTY_LICENSES.txt"), thirdPartyLicenses());
writeFileSync(
  join(out, "package.json"),
  JSON.stringify(
    {
      // Scoped, because the plain name belongs to another project on npm.
      name: "@yalton/mechflow",
      version: meta.version,
      description: meta.description,
      license: meta.license,
      author: meta.author,
      homepage: meta.homepage,
      repository: meta.repository,
      bugs: meta.bugs,
      keywords: meta.keywords,
      type: "module",
      bin: { mechflow: "bin/mechflow.mjs" },
      engines: meta.engines,
    },
    null,
    2,
  ) + "\n",
);

const [{ filename }] = JSON.parse(run("npm pack --json", out));
const file = join(root, "dist", `mechflow-${meta.version}.tgz`);
renameSync(join(out, filename), file);
console.log(file);

/** The licence text of every library bundled above, as their licences ask. */
function thirdPartyLicenses() {
  const byLicense = JSON.parse(run("pnpm licenses list --prod --json"));
  const packages = Object.values(byLicense)
    .flat()
    .filter(({ name }) => !name.startsWith("@types/"))
    .sort((a, b) => a.name.localeCompare(b.name));
  return (
    packages
      .map(({ name, versions, license, author, homepage, paths }) => {
        const text = paths.flatMap((dir) =>
          readdirSync(dir)
            .filter((file) => /^(licen[cs]e|notice|copying)/i.test(file))
            .map((file) => readFileSync(join(dir, file), "utf8").trim()),
        );
        const by = [author, homepage].filter(Boolean).join(", ");
        return [`${name} ${versions.join(", ")} (${license})`, by, ...new Set(text)]
          .filter(Boolean)
          .join("\n\n");
      })
      .join(`\n\n${"-".repeat(78)}\n\n`) + "\n"
  );
}
