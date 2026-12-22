import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";

const endpoint = process.env.SAFARI_WEBDRIVER ?? "http://127.0.0.1:4447";
const demo = process.env.SAMDEI_DEMO_URL ?? "http://127.0.0.1:4173/";
let session;

async function command(method, path, body) {
  const response = await fetch(`${endpoint}${path}`, {
    method,
    ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
  });
  const { value } = await response.json();
  if (!response.ok || value?.error) throw new Error(`${value?.error ?? response.status}: ${value?.message ?? "WebDriver error"}`);
  return value;
}

function evaluate(script, args = []) {
  return command("POST", `/session/${session}/execute/sync`, { script, args });
}

async function waitFor(script, args = [], timeout = 90_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const result = await evaluate(script, args);
    if (result) return result;
    await delay(150);
  }
  throw new Error(`Safari demo did not finish: ${await evaluate("return document.querySelector('#error')?.textContent || document.querySelector('#status')?.textContent")}`);
}

try {
  const created = await command("POST", "/session", { capabilities: { alwaysMatch: { browserName: "safari" } } });
  session = created.sessionId;
  await command("POST", `/session/${session}/url`, { url: demo });
  await waitFor("return document.querySelector('#status')?.textContent.includes('disabled')");
  assert.equal(await evaluate("return document.querySelector('.result .khmer')?.textContent"), "ខ្ញុំយឺតបន្តិច 😊");
  const observations = [];
  for (const [query, mode] of [["bat", "auto"], ["nh yut bontic", "text"], ["Chan Sophea", "name"], ["orkun 😊", "auto"], ["bat -12.50 riel", "text"]]) {
    const start = performance.now();
    const revision = await evaluate(`
      const old = document.querySelector('#results').dataset.revision;
      document.querySelector('#input').value = arguments[0];
      document.querySelector('#mode').value = arguments[1];
      const model = document.querySelector('#use-model');
      if (!model.checked) model.click();
      else document.querySelector('#convert-form').requestSubmit();
      return old;
    `, [query, mode]);
    await waitFor("return document.querySelector('#results').dataset.revision !== arguments[0] || !document.querySelector('#error').hidden", [revision]);
    const result = await evaluate(`return {
      status: document.querySelector('#status').textContent,
      error: document.querySelector('#error').textContent,
      candidates: [...document.querySelectorAll('.result .result-line')].map((line, index) => ({
        rank: index + 1, text: line.querySelector('.khmer').textContent,
        score: Number(line.querySelector('.score').textContent),
        sources: [...line.parentElement.querySelectorAll('.tag')].map(tag => tag.textContent)
      }))
    }`);
    assert.equal(result.error, "");
    assert.ok(result.status.includes("Model: used"), JSON.stringify(result));
    assert.ok(result.candidates.some((candidate) => candidate.sources.includes("samdei_model")));
    observations.push({ query, mode, elapsed_ms: Math.round(performance.now() - start), ...result });
  }
  assert.equal(observations[0].candidates[0].text, "បាត់");
  assert.ok(["dictionary", "samdei_model", "syllable_rule"].every((source) => observations[0].candidates[0].sources.includes(source)));
  console.log(JSON.stringify({ browser: created.capabilities, observations }, null, 2));
} finally {
  if (session) await command("DELETE", `/session/${session}`);
}
