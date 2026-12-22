import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright-core";

const port = process.env.PORT ?? "4178";
const chrome = process.env.CHROME_BIN ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "--host", "127.0.0.1", "--port", port], {
  stdio: ["ignore", "pipe", "pipe"],
});

async function runExamples(page, url) {
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.body.dataset.smoke !== "pending", undefined, { timeout: 120_000 });
  const observations = [];
  for (const query of ["bat", "nh yut bontic", "Chan"]) {
    if (query !== "bat") {
      await page.locator("#input").fill(query);
      await page.locator("#run").click();
      await page.waitForFunction(() => document.body.dataset.smoke !== "pending", undefined, { timeout: 120_000 });
    }
    const state = await page.locator("body").getAttribute("data-smoke");
    const output = await page.locator("#output").textContent();
    const timing = await page.locator("#timing").textContent();
    if (state !== "pass") throw new Error(`browser smoke failed for ${query}\n${output}`);
    observations.push({ query, timing, result: JSON.parse(output) });
  }
  return observations;
}

try {
  const url = `http://127.0.0.1:${port}/?smoke=1`;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const response = await fetch(url);
      if (response.ok) break;
    } catch {
      // Vite is still starting.
    }
    await delay(250);
  }
  const browser = await chromium.launch({
    executablePath: chrome,
    headless: true,
    args: [
      "--disable-background-networking",
      "--disable-component-update",
      "--disable-default-apps",
      "--disable-domain-reliability",
      "--disable-sync",
      "--metrics-recording-only",
      "--no-first-run",
    ],
  });
  try {
    const context = await browser.newContext();
    const expectedOrigin = new URL(url).origin;
    const externalRequests = new Set();
    context.on("request", (request) => {
      const requestUrl = new URL(request.url());
      if (["http:", "https:"].includes(requestUrl.protocol) && requestUrl.origin !== expectedOrigin) {
        externalRequests.add(requestUrl.origin);
      }
    });
    const reranked = await runExamples(await context.newPage(), url);
    const raw = await runExamples(await context.newPage(), `${url}&raw=1`);
    if (externalRequests.size) throw new Error(`unexpected external requests: ${[...externalRequests].join(", ")}`);
    await context.close();
    console.log(`Chrome browser smoke passed (external requests: 0)\n${JSON.stringify({ reranked, raw }, null, 2)}`);
  } finally {
    await browser.close();
  }
} finally {
  server.kill("SIGTERM");
}
