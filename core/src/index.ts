// @ts-nocheck -- JS-compatible TypeScript runtime; the checked API is in types.ts/index.d.ts.
export { TransliterationInputError } from "./errors.js";
export { InMemoryDictionaryStore, IndexedDbDictionaryStore } from "./store.js";
export { NullModelProvider, Transliterator } from "./transliterator.js";
export {
  canonicalCandidateKey,
  matchesInput,
  normalizeKhmer,
  normalizeRoman,
  validCandidate
} from "./normalization.js";
export { phoneticKey, weightedDistance, matchCost } from "./phonetics.js";
export { syllableCandidates } from "./rules.js";
export { BUILTIN_DICTIONARY } from "./dictionary-data.js";

import { Transliterator } from "./transliterator.js";

export const VERSION = "0.1.0";
const defaultTransliterator = new Transliterator();

export async function candidates(text, options) {
  return defaultTransliterator.candidates(text, options);
}
