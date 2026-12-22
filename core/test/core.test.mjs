import test from "node:test";
import assert from "node:assert/strict";

import {
  BUILTIN_DICTIONARY,
  InMemoryDictionaryStore,
  TransliterationInputError,
  Transliterator,
  matchCost,
  weightedDistance
} from "../dist/index.js";

const texts = (result) => result.candidates.map((candidate) => candidate.text);

test("the 0.1.5 dictionary is complete and ranks without a model", async () => {
  assert.equal(Object.keys(BUILTIN_DICTIONARY).length, 133);
  assert.equal(Object.values(BUILTIN_DICTIONARY).flat().length, 146);
  const engine = new Transliterator();
  assert.deepEqual(texts(await engine.candidates("bat", { maxCandidates: 3 })), ["បាត់", "បាទ", "បាត"]);
  assert.equal(texts(await engine.candidates("nh yut bontic", { mode: "text" }))[0], "ខ្ញុំយឺតបន្តិច");
  assert.deepEqual(texts(await engine.candidates("Chan Sophea", { mode: "name", maxCandidates: 2 })), ["ចាន់ សុភា", "ចាន់ សោភា"]);
  assert.equal((await engine.candidates("bat")).model_status.status, "disabled");
});

test("phonetics and finite-state syllable rules are live", async () => {
  assert.equal(weightedDistance("sophea", "sohpea"), 0.7);
  assert.equal(matchCost("nh", "ng"), null);
  const engine = new Transliterator();
  const generated = texts(await engine.candidates("kreun", { maxCandidates: 20 }));
  assert.ok(generated.includes("ក្រឺន"));
  assert.ok(generated.includes("ក្រឹន"));
  assert.deepEqual((await engine.candidates("zzzz")).candidates, []);
});

test("personal entries are atomic, reusable, and take priority", async () => {
  const store = new InMemoryDictionaryStore();
  const first = new Transliterator({ dictionaryStore: store });
  assert.equal(await first.registerMany({ "Chan Sophea": ["ចាន់ សុភា", "ច័ន្ទ សោភា"] }), 2);
  assert.equal(await first.registerMany({ "Chan Sophea": ["ចាន់ សុភា", "ច័ន្ទ សោភា"] }), 0);
  await assert.rejects(
    first.registerMany({ valid: "កែវ", invalid: "្ក" }),
    TransliterationInputError
  );
  assert.equal((await store.entries()).length, 2);
  const reopened = new Transliterator({ dictionaryStore: store });
  const result = await reopened.candidates("chan sophea", { mode: "name", maxCandidates: 2, explain: true });
  assert.deepEqual(new Set(texts(result)), new Set(["ចាន់ សុភា", "ច័ន្ទ សោភា"]));
  assert.ok(result.candidates.every((row) => row.sources.includes("user_dictionary")));
});

test("person and place registries remain mode-aware", async () => {
  const registry = () => [
    { source: "registered_person", roman: "Dara", khmer: "ដារ៉ា" },
    ["registered_place", "Dara", "តារា"]
  ];
  const engine = new Transliterator({ registry });
  assert.equal(texts(await engine.candidates("dara", { mode: "name" }))[0], "ដារ៉ា");
  assert.equal(texts(await engine.candidates("dara", { mode: "place" }))[0], "តារា");
  const textMode = await engine.candidates("dara", { mode: "text", maxCandidates: 20 });
  assert.ok(textMode.candidates.every((row) => !row.sources.some((source) => source.startsWith("registered_"))));
});

test("a ModelProvider is injected, fused, explained, and revalidated", async () => {
  const calls = [];
  const modelProvider = {
    async generate(input) {
      calls.push(input);
      return {
        candidates: [
          { text: "បាត់", score: 10, sources: ["samdei_model"] },
          { text: "កg", score: 9, sources: ["samdei_model"] },
          { text: "ក១", score: 8, sources: ["samdei_model"] }
        ],
        model_status: {
          used: true,
          available: true,
          status: "used",
          backend: "mock",
          version: "test",
          piece_count: 1
        }
      };
    }
  };
  const engine = new Transliterator({ modelProvider });
  const result = await engine.candidates("bat", { explain: true });
  assert.deepEqual(calls, ["bat"]);
  assert.equal(result.candidates[0].text, "បាត់");
  assert.ok(result.candidates[0].sources.includes("samdei_model"));
  assert.ok(result.candidates[0].reasons.some((reason) => reason.details.includes("model for complete input")));
  assert.ok(!texts(result).includes("កg"));
  assert.ok(!texts(result).includes("ក១"));
  assert.equal(result.model_status.backend, "mock");
});

test("numbers, signs, repetition, punctuation, and emoji remain consistent", async () => {
  const engine = new Transliterator();
  for (const row of (await engine.candidates("bat -12.50 riel", { maxCandidates: 20 })).candidates) {
    assert.match(row.text, /-១២\.៥០/u);
  }
  assert.ok(texts(await engine.candidates("chren2")).includes("ច្រើនៗ"));
  assert.equal(texts(await engine.candidates("orkun 😊"))[0], "អរគុណ 😊");
  assert.equal(texts(await engine.candidates("📍Phnom Penh 🇰🇭"))[0], "📍ភ្នំពេញ 🇰🇭");
  const literal = await engine.candidates("12😊 ៣!", { explain: true });
  assert.equal(literal.candidates[0].text, "12😊 ៣!");
  assert.equal(literal.model_status.status, "not_needed");
  assert.deepEqual(literal.candidates[0].sources, ["literal"]);
});

test("public bounds and unsafe controls fail before candidate generation", async () => {
  const engine = new Transliterator();
  for (const value of ["", "  ", 3, [], null, "ខ្មែរ", "1", "a".repeat(161), "ka ".repeat(25), "a".repeat(41), "\u0000x"]) {
    await assert.rejects(engine.candidates(value), TransliterationInputError);
  }
  for (const options of [
    { mode: "other" }, { mode: [] }, { explain: 1 }, { maxCandidates: 0 },
    { maxCandidates: 21 }, { maxCandidates: true }, { maxCandidates: "1" }
  ]) {
    await assert.rejects(engine.candidates("bat", options), TransliterationInputError);
  }
  await assert.rejects(engine.candidates("nh 😊\u202eABC"), TransliterationInputError);
  await assert.rejects(engine.candidates("😊".repeat(25)), TransliterationInputError);
});

test("pagination is stable through the 20-candidate public cap", async () => {
  const engine = new Transliterator();
  const full = await engine.candidates("Chan Sophea", { mode: "name", maxCandidates: 20, explain: true });
  assert.equal(full.candidates.length, 20);
  for (const maximum of [1, 3, 5, 10, 19]) {
    const small = await engine.candidates("  ＣＨＡＮ   Sôphea ", { mode: "name", maxCandidates: maximum, explain: true });
    assert.deepEqual(small.candidates, full.candidates.slice(0, maximum));
    assert.equal(small.has_more, true);
  }
});
