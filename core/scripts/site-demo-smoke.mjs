import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { chromium, firefox, webkit } from "../../model/node_modules/playwright-core/index.mjs";

const root = process.env.SAMDEI_PRODUCT_PREVIEW ?? fileURLToPath(new URL("../../release-artifacts/product-site-release-preview/", import.meta.url));
const port = Number(process.env.SAMDEI_DEMO_PORT ?? 0);
const mime = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".png": "image/png", ".jpg": "image/jpeg" };
const requests = [];
const server = createServer(async (request, response) => {
  const url = new URL(request.url, "http://localhost");
  requests.push({ method: request.method, path: url.pathname, query: url.search });
  const path = join(root, url.pathname.endsWith("/") ? `${url.pathname}index.html` : url.pathname);
  try {
    if (relative(root, path).startsWith("..") || !(await stat(path)).isFile()) throw new Error("not a static file");
    response.writeHead(200, { "Content-Type": mime[extname(path)] ?? "application/octet-stream" }).end(await readFile(path));
  } catch {
    response.writeHead(404).end("Not found");
  }
});
await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const name = process.env.SAMDEI_BROWSER ?? "chromium";
const type = { chromium, firefox, webkit }[name];
let browser;
try {
  browser = await type.launch(name === "chromium" ? { headless: true, executablePath: process.env.CHROME_BIN ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", args: ["--disable-background-networking", "--disable-component-update", "--disable-sync", "--no-first-run"] } : { headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const external = [];
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (["http:", "https:"].includes(url.protocol) && url.origin !== origin) { external.push(url.origin); return route.abort(); }
    return route.continue();
  });
  const page = await context.newPage();
  page.on("console", (message) => { if (message.type() === "error") console.log(`browser: ${message.text()}`); });
  page.on("pageerror", (error) => console.log(`page: ${error.message}`));
  const results = [];
  for (const lang of ["en", "km"]) {
    await page.goto(`${origin}/translit/${lang === "km" ? "km/" : ""}`, { waitUntil: "domcontentloaded" });
    await page.locator("#browser-demo").scrollIntoViewIfNeeded();
    const frame = page.frameLocator("#browser-demo iframe");
    await frame.locator("#generate").click();
    await frame.locator("#status[data-model]").waitFor({ timeout: 120_000 });
    const state = await frame.locator("#status").getAttribute("data-model");
    assert.equal(state, "used", await frame.locator("#status").textContent());
    assert.equal(await frame.locator(".khmer").first().textContent(), "បាត់");
    const evidence = await frame.locator("#candidates li").first().getAttribute("data-sources");
    assert.ok(["dictionary", "samdei_model", "syllable_rule"].every((source) => evidence?.includes(source)));
    const requestCount = requests.length;
    await context.setOffline(true);
    await frame.locator("#roman").fill("nh yut bontic");
    await frame.locator("#generate").click();
    await frame.locator(".khmer").first().waitFor({ timeout: 120_000 });
    assert.equal(await frame.locator(".khmer").first().textContent(), "ខ្ញុំយឺតបន្តិច");
    assert.equal(requests.length, requestCount);
    await context.setOffline(false);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true);
    results.push({ lang, model: state, offline: true, evidence });
  }
  assert.deepEqual(external, []);
  assert.ok(requests.every((request) => request.method === "GET" && (!request.query || request.query === "?lang=km")));
  console.log(JSON.stringify({ browser: name, version: browser.version(), results, externalRequests: external.length, staticRequests: requests.length, loadedWasm: requests.filter((row) => row.path.endsWith(".wasm")).map((row) => row.path) }, null, 2));
} finally {
  if (browser) await browser.close();
  server.close();
}
