import { describe, expect, it } from "vitest";
import {
  Vocab,
  WordLanguageModel,
  chunkSource,
  combinePieceCandidates,
  createModelProvider,
  internals,
} from "../src/model-provider";

describe("Vocab", () => {
  it("matches the published special ids and appends EOS", () => {
    const vocab = new Vocab(["a", "b"]);
    expect(vocab.encode("ab?")).toEqual([4, 5, internals.UNK, internals.EOS]);
    expect(vocab.decode([4, 5, internals.EOS, 4])).toBe("ab");
  });

  it("limits input by Unicode code point rather than UTF-16 unit", () => {
    const vocab = new Vocab(["🙂"]);
    expect(vocab.encode("🙂".repeat(300))).toHaveLength(internals.MAX_INPUT_CHARS + 1);
  });
});

describe("chunkSource", () => {
  it("breaks after punctuation and at the configured word limit", () => {
    expect(chunkSource("one two, three four five", 2)).toEqual(["one two,", "three four", "five"]);
  });

  it("keeps empty input as one piece", () => {
    expect(chunkSource("")).toEqual([""]);
  });
});

describe("combinePieceCandidates", () => {
  it("adds scores and removes duplicate complete paths", () => {
    const result = combinePieceCandidates([
      [
        { text: "a", score: -1 },
        { text: "a", score: -2 },
      ],
      [{ text: "b", score: -3 }],
    ]);
    expect(result).toEqual([{ text: "a b", score: -4 }]);
  });
});

describe("WordLanguageModel", () => {
  it("uses observed bigrams and counts OOV tokens", () => {
    const lm = new WordLanguageModel(
      { "<s>": 10, yes: 5, "</s>": 1 },
      [
        ["<s>", "yes", 4],
        ["yes", "</s>", 2],
      ],
      100,
    );
    expect(lm.logprob("yes").oov).toBe(0);
    expect(lm.logprob("unknown").oov).toBe(1);
    expect(lm.logprob("yes").logprob).toBeCloseTo(Math.log(0.4) + Math.log(0.4));
  });
});

describe("ModelProvider failure state", () => {
  it("returns an unavailable status instead of a placeholder candidate", async () => {
    const provider = createModelProvider({
      assetBaseUrl: "/missing",
      fetch: async () => new Response("not found", { status: 404 }),
    });
    await expect(provider.generate("bat")).resolves.toMatchObject({
      candidates: [],
      model_status: {
        used: false,
        available: false,
        status: "unavailable",
        piece_count: 0,
      },
    });
  });
});
