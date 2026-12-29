// Records the README demo (docs/images/demo.gif) from the real app, headless.
// The page runs on a stepped clock with one screenshot per frame, so the clip is
// smooth however busy the machine is. Needs a build, ffmpeg, a Chromium binary
// and the playwright-core package (found through NODE_PATH or node_modules):
//   node scripts/record-demo.mjs CHROMIUM [OUT.gif]
import { spawn, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const [executablePath, out = "docs/images/demo.gif"] = process.argv.slice(2);
if (!executablePath) throw new Error("usage: node scripts/record-demo.mjs CHROMIUM [OUT.gif]");
const { chromium } = createRequire(import.meta.url)("playwright-core");

const FRAME_MS = 80;
const SIZE = { width: 1400, height: 900 };
const url = "http://localhost:3492";
const dir = mkdtempSync(join(tmpdir(), "mechflow-demo-"));
const frames = join(dir, "frames");
mkdirSync(frames);
cpSync("models/examples", join(dir, "models/examples"), { recursive: true });

const server = spawn(
  process.execPath,
  ["packages/server/dist/bin.js", "--models", join(dir, "models"), "--port", "3492"],
  { stdio: "inherit" },
);
let browser;
let count = 0;

/** Moves CSS and SVG animations to the page's stepped time; they ignore the fake clock. */
function stepAnimations(ms) {
  window.__demoTime = (window.__demoTime ?? 0) + ms;
  const started = (window.__demoStarted ??= new WeakMap());
  for (const animation of document.getAnimations()) {
    if (!started.has(animation)) started.set(animation, window.__demoTime);
    animation.pause();
    animation.currentTime = window.__demoTime - started.get(animation);
  }
  for (const svg of document.querySelectorAll("svg")) {
    if (svg.ownerSVGElement) continue;
    svg.pauseAnimations();
    svg.setCurrentTime(window.__demoTime / 1000);
  }
}

/** A drawn pointer, since a headless page has none. */
function drawPointer() {
  const pointer = document.createElement("div");
  pointer.innerHTML =
    '<svg width="24" height="24" viewBox="0 0 24 24"><path d="M3 2l7 19 2.6-7.4L20 11z" fill="#fff" stroke="#111" stroke-width="1.5"/></svg>';
  pointer.style.cssText = "position:fixed;left:-3px;top:-2px;z-index:99999;pointer-events:none";
  document.body.append(pointer);
  addEventListener(
    "mousemove",
    (e) => (pointer.style.transform = `translate(${e.clientX}px,${e.clientY}px)`),
    true,
  );
  addEventListener("mousedown", () => (pointer.style.filter = "drop-shadow(0 0 7px #fff)"), true);
  addEventListener("mouseup", () => (pointer.style.filter = ""), true);
}

async function frame(page) {
  await page.clock.runFor(FRAME_MS);
  await page.evaluate(stepAnimations, FRAME_MS);
  await page.screenshot({ path: join(frames, `${String(count++).padStart(4, "0")}.png`) });
}

async function hold(page, ms) {
  for (let t = 0; t < ms; t += FRAME_MS) await frame(page);
}

const mouse = { x: 560, y: 330 };
async function click(page, target, after) {
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  if (!box) throw new Error(`not visible: ${target}`);
  const from = { ...mouse };
  const steps = 9;
  for (let i = 1; i <= steps; i++) {
    const eased = (1 - Math.cos((Math.PI * i) / steps)) / 2;
    mouse.x = from.x + (box.x + box.width / 2 - from.x) * eased;
    mouse.y = from.y + (box.y + box.height / 2 - from.y) * eased;
    await page.mouse.move(mouse.x, mouse.y);
    await frame(page);
  }
  await page.mouse.down();
  await frame(page);
  await page.mouse.up();
  await hold(page, after);
}

try {
  for (let i = 0; !(await fetch(url).catch(() => null))?.ok; i++) {
    if (i > 50) throw new Error("the server did not start");
    await sleep(100);
  }
  browser = await chromium.launch({ executablePath });
  const page = await browser.newPage({ viewport: SIZE, colorScheme: "dark" });
  page.setDefaultTimeout(10_000);
  await page.clock.install();
  await page.goto(url);
  await page.getByTestId("model-item").filter({ hasText: "economy" }).click();
  await page.getByTestId("dock-tab-simulate").click();
  await sleep(800);
  await page.locator(".react-flow__controls-fitview").click();
  await sleep(800);
  await page.clock.pauseAt(Date.now() + 5000);
  await page.evaluate(drawPointer);
  await page.mouse.move(mouse.x, mouse.y);

  await hold(page, 1000);
  await click(page, page.getByTestId("run-play"), 480);
  await page
    .getByTestId("line-chart")
    .first()
    .evaluate((chart) => chart.scrollIntoView({ block: "end" }));
  await hold(page, 4600);
  await click(page, page.getByTestId("run-play"), 500);
  await click(page, page.getByTestId("dock-tab-findings"), 1200);
  await click(
    page,
    page
      .getByTestId("finding")
      .filter({ hasText: /treasury/i })
      .last(),
    3000,
  );

  const palette =
    "split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle";
  const input = ["-framerate", String(1000 / FRAME_MS), "-i", join(frames, "%04d.png")];
  const made = spawnSync(
    "ffmpeg",
    ["-loglevel", "error", "-y", ...input, "-filter_complex", palette, out],
    {
      stdio: "inherit",
    },
  );
  if (made.status !== 0) throw new Error("ffmpeg failed");
  console.log(`${out}: ${count} frames, ${(count * FRAME_MS) / 1000} s`);
} finally {
  await browser?.close();
  server.kill();
  rmSync(dir, { recursive: true, force: true });
}
