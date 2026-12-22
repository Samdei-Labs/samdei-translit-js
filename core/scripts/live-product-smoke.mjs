import assert from "node:assert/strict";
import { chromium } from "../../model/node_modules/playwright-core/index.mjs";

const origin = process.env.SAMDEI_LIVE_ORIGIN ?? "https://samdei-labs.github.io";
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_BIN ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", args: ["--disable-background-networking", "--disable-component-update", "--disable-sync", "--no-first-run"] });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const requests = [];
  const rejected = [];
  const verbose = process.env.SAMDEI_LIVE_VERBOSE === "1";
  await context.route("**/*", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!["http:", "https:"].includes(url.protocol)) return route.continue();
    if (url.origin !== origin || request.method() !== "GET" || request.postData() !== null || (url.search && url.search !== "?lang=km")) {
      rejected.push({ origin: url.origin, method: request.method() });
      return route.abort();
    }
    requests.push(url.pathname);
    if (verbose && url.pathname.startsWith("/translit/demo/")) console.log(`request ${url.pathname}`);
    return route.continue();
  });
  if (verbose) {
    context.on("requestfinished", (request) => {
      const path = new URL(request.url()).pathname;
      if (path.startsWith("/translit/demo/")) console.log(`finished ${path}`);
    });
    context.on("requestfailed", (request) => console.log(`request failed ${new URL(request.url()).pathname}: ${request.failure()?.errorText}`));
  }
  const page = await context.newPage();
  const confirmed = [];
  for (const lang of (process.env.SAMDEI_LIVE_LANGS ?? "en,km").split(",")) {
    const url = `${origin}/translit/${lang === "km" ? "km/" : ""}`;
    await page.goto(url, { waitUntil: "domcontentloaded" });
    await page.locator("#browser-demo").scrollIntoViewIfNeeded();
    const frame = page.frameLocator("#browser-demo iframe");
    await frame.locator("#generate").click();
    await frame.locator("#status[data-model]").waitFor({ timeout: Number(process.env.SAMDEI_LIVE_TIMEOUT_MS ?? 120_000) }).catch(async (error) => {
      throw new Error(`Live ${lang} conversion did not complete: ${await frame.locator("#status").textContent()}; ${error.message}`);
    });
    assert.equal(await frame.locator("#status").getAttribute("data-model"), "used", await frame.locator("#status").textContent());
    assert.equal(await frame.locator(".khmer").first().textContent(), "បាត់");
    const sources = await frame.locator("#candidates li").first().getAttribute("data-sources");
    assert.ok(["dictionary", "samdei_model", "syllable_rule"].every((source) => sources.includes(source)));
    const count = requests.length;
    await context.setOffline(true);
    await frame.locator("#roman").fill("nh yut bontic");
    await frame.locator("#generate").click();
    await frame.locator(".khmer").first().waitFor({ timeout: 120_000 });
    assert.equal(await frame.locator(".khmer").first().textContent(), "ខ្ញុំយឺតបន្តិច");
    assert.equal(requests.length, count);
    await context.setOffline(false);
    confirmed.push({ url, model: "used", bat: "បាត់", offline: "ខ្ញុំយឺតបន្តិច", sources });
  }
  assert.deepEqual(rejected, []);
  assert.ok(requests.some((path) => path.endsWith("encoder_kv.int8.onnx")));
  assert.ok(requests.some((path) => path.endsWith(".wasm")));
  console.log(JSON.stringify({ browser: browser.version(), confirmed, rejectedRequests: rejected.length, staticRequests: requests.length }, null, 2));
} finally {
  await browser.close();
}
