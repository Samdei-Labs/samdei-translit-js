import { spawn, execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { chromium, firefox, webkit } from "../../model/node_modules/playwright-core/index.mjs";

const port = process.env.SAMDEI_DEMO_PORT ?? "4183";
const chrome = process.env.CHROME_BIN ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const cases = JSON.parse(await readFile(new URL("../test/comparison-cases.json", import.meta.url), "utf8"));
if (process.env.SAMDEI_EXTENDED === "1") {
  cases.push(...JSON.parse(await readFile(new URL("../test/comparison-extended.json", import.meta.url), "utf8")));
}
const browserName = process.env.SAMDEI_BROWSER ?? "chromium";
const browserType = { chromium, firefox, webkit }[browserName];
if (!browserType) throw new Error(`Unsupported browser type: ${browserName}`);
const server = spawn(process.execPath, ["demo/server.mjs"], {
  cwd: new URL("..", import.meta.url),
  env: { ...process.env, SAMDEI_DEMO_PORT: port },
  stdio: ["ignore", "pipe", "pipe"]
});

try {
  const url = `http://127.0.0.1:${port}/`;
  let ready = false;
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      if ((await fetch(url)).ok) {
        ready = true;
        break;
      }
    } catch {
      // Local server is still starting.
    }
    await delay(250);
  }
  if (!ready) throw new Error("local demo server did not start");

  const browser = await browserType.launch(browserName === "chromium" ? {
    executablePath: chrome, headless: true, args: [
      "--disable-background-networking",
      "--disable-component-update",
      "--disable-default-apps",
      "--disable-domain-reliability",
      "--disable-sync",
      "--metrics-recording-only",
      "--no-first-run"
    ]
  } : { headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const requests = [];
    const unexpected = [];
    const origin = new URL(url).origin;
    const staticPaths = new Set([
      "/", "/demo/index.html", "/demo/styles.css", "/demo/app.js", "/demo/model-provider.worker.js",
      ...["dictionary-data", "emoji", "errors", "index", "normalization", "phonetics", "rules", "store", "transliterator"].map((name) => `/dist/${name}.js`),
      "/model-runtime/samdei-translit-model.js", "/model-runtime/ort.wasm.bundle.min.mjs",
      "/model-files/model/rerank.json", "/model-files/model/onnx/vocab.json",
      "/model-files/model/onnx/encoder_kv.int8.onnx", "/model-files/model/onnx/decoder_step.int8.onnx",
      "/model-files/model/lm/wordfull_nowiki_p25.json.gz.bin",
      "/model-files/ort/ort-wasm-simd-threaded.mjs", "/model-files/ort/ort-wasm-simd-threaded.wasm"
    ]);
    await context.route("**/*", async (route) => {
      const request = route.request();
      const target = new URL(request.url());
      if (!["http:", "https:"].includes(target.protocol)) return route.continue();
      requests.push({ method: request.method(), path: target.pathname });
      if (target.origin !== origin || request.method() !== "GET" || target.search || request.postData() !== null || !staticPaths.has(target.pathname)) {
        unexpected.push({ method: request.method(), url: request.url() });
        return route.abort();
      }
      return route.continue();
    });
    const page = await context.newPage();
    page.on("console", (message) => console.log(`browser console: ${message.type()} ${message.text()}`));
    page.on("pageerror", (error) => console.error(`browser page error: ${error.stack ?? error.message}`));
    page.on("response", (response) => {
      if (response.status() >= 400) console.error(`browser response: ${response.status()} ${response.url()}`);
    });
    await page.goto(url, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.querySelector("#status")?.textContent?.includes("disabled"));
    if ((await page.locator(".result .khmer").first().textContent()) !== "ខ្ញុំយឺតបន្តិច 😊") {
      throw new Error("dictionary/rule result was not rendered");
    }
    const noHorizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
    if (!noHorizontalOverflow) throw new Error("mobile demo has horizontal overflow");

    async function convert({ query, mode }, enableModel = false) {
      const previous = await page.locator("#results").getAttribute("data-revision");
      await page.locator("#input").fill(query);
      await page.locator("#mode").selectOption(mode);
      const started = performance.now();
      if (enableModel) await page.locator("#use-model").check();
      else await page.locator("#convert-form button").click();
      await page.waitForFunction((oldRevision) =>
        document.querySelector("#results")?.dataset.revision !== oldRevision ||
        !document.querySelector("#error")?.hidden,
      previous, { timeout: 120_000 });
      const elapsed_ms = Math.round(performance.now() - started);
      const modelError = await page.locator("#error").textContent();
      if (modelError) throw new Error(`conversion failed for ${query}: ${modelError}`);
      const status = await page.locator("#status").textContent();
      const candidates = await page.locator(".result .result-line").evaluateAll((lines) => lines.map((line, index) => ({
        rank: index + 1,
        text: line.querySelector(".khmer").textContent,
        score: Number(line.querySelector(".score").textContent),
        sources: [...line.parentElement.querySelectorAll(".tag")].map((tag) => tag.textContent)
      })));
      return {
        query,
        mode,
        elapsed_ms,
        status,
        candidates
      };
    }

    const first = await convert(cases[0], true);
    if (!first.status.includes("Model: used") || first.candidates[0]?.text !== "បាត់" ||
        !["dictionary", "syllable_rule", "samdei_model"].every((source) => first.candidates[0].sources.includes(source))) {
      throw new Error(`dictionary/rule/model evidence was not fused: ${JSON.stringify(first)}`);
    }
    if (browserName === "chromium" && (!requests.some((row) => row.path.endsWith("encoder_kv.int8.onnx")) ||
        !requests.some((row) => row.path.endsWith("decoder_step.int8.onnx")) ||
        !requests.some((row) => row.path.endsWith(".wasm")))) throw new Error("real model assets were not requested");

    const observations = [first];
    const requestCount = requests.length;
    await context.setOffline(true);
    for (const testCase of cases.slice(1)) {
      const result = await convert(testCase);
      if ((!result.status.includes("Model: used") && !result.status.includes("Model: no_candidates")) || !result.candidates.length) {
        throw new Error(`warm offline inference failed for ${testCase.query}: ${JSON.stringify(result)}`);
      }
      observations.push(result);
    }
    const warmRequests = requests.length - requestCount;
    if (warmRequests) throw new Error(`unexpected requests after model initialization: ${warmRequests}`);
    if (!observations.find((row) => row.query === "kreun").candidates.some((row) => row.sources.includes("syllable_rule"))) {
      throw new Error("unknown-word syllable rules did not participate");
    }
    if (!observations.find((row) => row.query === "chren2").candidates.some((row) => row.sources.includes("repetition_rule"))) {
      throw new Error("repetition rule did not participate");
    }
    if (!observations.find((row) => row.query === "orkun 😊").candidates.every((row) => row.text.endsWith("😊"))) {
      throw new Error("emoji position was lost");
    }
    await page.locator("#roman").fill("pp");
    await page.locator("#khmer").fill("ភ្នំពេញ");
    await page.locator("#dictionary-form button").click();
    await page.waitForFunction(() => document.querySelector("#dictionary-message")?.textContent?.includes("Added pp"));
    const personal = await convert({ query: "pp tov phsar", mode: "place" });
    if (!personal.candidates.some((row) => row.sources.includes("user_dictionary") && row.sources.includes("samdei_model"))) {
      throw new Error(`personal dictionary was not fused with the real model: ${JSON.stringify(personal)}`);
    }
    if (requests.length !== requestCount) throw new Error("personal dictionary mix initiated a network request");
    await context.setOffline(false);
    if (process.env.SAMDEI_SCREENSHOT_DIR) {
      await mkdir(process.env.SAMDEI_SCREENSHOT_DIR, { recursive: true });
      await page.screenshot({
        path: `${process.env.SAMDEI_SCREENSHOT_DIR}/Samdei-Translit-JS-Mobile.png`,
        fullPage: true
      });
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.screenshot({
        path: `${process.env.SAMDEI_SCREENSHOT_DIR}/Samdei-Translit-JS-Desktop.png`,
        fullPage: true
      });
    }

    await page.locator("#use-model").uncheck();
    await page.waitForFunction(() => document.querySelector("#status")?.textContent?.includes("disabled"));
    await page.locator("#storage").selectOption("indexeddb");
    await page.locator("#roman").fill("pp");
    await page.locator("#khmer").fill("ភ្នំពេញ");
    await page.locator("#dictionary-form button").click();
    await page.waitForFunction(() => document.querySelector("#dictionary-message")?.textContent?.includes("Added pp"));
    await page.locator("#input").fill("pp");
    await page.locator("#convert-form button").click();
    await page.waitForFunction(() => document.querySelector(".result .khmer")?.textContent === "ភ្នំពេញ");

    await page.reload({ waitUntil: "domcontentloaded" });
    await page.locator("#storage").selectOption("indexeddb");
    await page.locator("#input").fill("pp");
    await page.locator("#convert-form button").click();
    await page.waitForFunction(() => document.querySelector(".result .khmer")?.textContent === "ភ្នំពេញ");

    if (unexpected.length) throw new Error(`unexpected browser requests: ${JSON.stringify(unexpected)}`);
    let comparison;
    if (process.env.SAMDEI_PYTHON) {
      const python = JSON.parse(execFileSync(process.env.SAMDEI_PYTHON,
        [fileURLToPath(new URL("./python-comparison.py", import.meta.url))],
        { encoding: "utf8", env: { ...process.env, ORT_DISABLE_TELEMETRY: "1" } }));
      comparison = observations.map((row, index) => {
        const reference = python[index];
        const browserTexts = row.candidates.map((candidate) => candidate.text);
        const pythonTexts = reference.candidates.map((candidate) => candidate.text);
        return {
          query: row.query, mode: row.mode,
          first_match: browserTexts[0] === pythonTexts[0],
          exact_order: JSON.stringify(browserTexts) === JSON.stringify(pythonTexts),
          common: browserTexts.filter((candidate) => pythonTexts.includes(candidate)).length,
          python_ms: reference.elapsed_ms,
          python: reference.candidates.map(({ rank, text, score, sources }) => ({ rank, text, score, sources }))
        };
      });
    }
    const report = {
      browser: { name: browserName, version: browser.version() },
      core: "dictionary/rules rendered",
      model: "Mini v4.0 fused in a Worker",
      offline: "all warm inputs and personal dictionary mix passed with networking disabled",
      warm_requests: warmRequests,
      unexpected_requests: unexpected.length,
      persistence: "IndexedDB survived reload",
      viewport: "390x844 without horizontal overflow",
      observations,
      personal,
      comparison
    };
    if (process.env.SAMDEI_REPORT) await writeFile(process.env.SAMDEI_REPORT, JSON.stringify(report, null, 2) + "\n");
    if (process.env.SAMDEI_SUMMARY === "1" && comparison) {
      console.log(JSON.stringify({ browser: report.browser, offline: report.offline, warm_requests: warmRequests,
        unexpected_requests: unexpected.length, queries: comparison.length,
        first_match: comparison.filter((row) => row.first_match).length,
        exact_order: comparison.filter((row) => row.exact_order).length,
        common: comparison.reduce((sum, row) => sum + row.common, 0),
        total: comparison.reduce((sum, row) => sum + row.python.length, 0),
        mismatches: comparison.filter((row) => !row.first_match).map((row) => ({ query: row.query, mode: row.mode,
          python: row.python[0]?.text, browser: observations.find((observation) => observation.query === row.query && observation.mode === row.mode)?.candidates[0]?.text }))
      }, null, 2));
    } else console.log(JSON.stringify(report, null, 2));
  } finally {
    await browser.close();
  }
} finally {
  server.kill("SIGTERM");
}
