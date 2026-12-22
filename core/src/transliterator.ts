// @ts-nocheck -- JS-compatible TypeScript runtime; the checked API is in types.ts/index.d.ts.
import { BUILTIN_DICTIONARY } from "./dictionary-data.js";
import { splitInput, prepareParts } from "./emoji.js";
import { TransliterationInputError } from "./errors.js";
import {
  canonicalCandidateKey,
  compareText,
  matchesInput,
  normalizeKhmer,
  normalizeRoman,
  registeredSpelling,
  tryNormalizeRoman,
  toKhmerDigits,
  validCandidate
} from "./normalization.js";
import { matchCost } from "./phonetics.js";
import { syllableCandidates } from "./rules.js";
import { InMemoryDictionaryStore } from "./store.js";

const MODES = new Set(["auto", "text", "name", "place"]);
const MAX_CANDIDATES = 20;
const DEFAULT_CANDIDATES = 5;
const SEARCH_WIDTH = 32;
const MAX_USER_ENTRIES = 2000;
const MAX_REGISTRY_ENTRIES = 2000;
const PUNCTUATION = new Map([[",", " "], [".", "។"], [";", ";"], [":", ":"], ["!", "!"], ["?", "?"]]);
const SOURCE_ORDER = [
  "user_dictionary", "registered_person", "registered_place", "dictionary", "samdei_model",
  "keyboard_lexicon", "phonetic", "syllable_rule", "repetition_rule"
];
const WEIGHTS = {
  auto: [7, 5, 5, 4, 4.5, 2.8, 1.4, 0.75, 1],
  text: [7, 0, 0, 3.5, 5, 2.8, 1.2, 0.65, 1],
  name: [7, 6, 1.7, 3.8, 3.4, 2.3, 1.5, 1.1, 0.75],
  place: [7, 1.7, 6, 3.8, 3.4, 2.3, 1.5, 1.1, 0.75]
};

const sourceStatus = (overrides = {}) => ({
  backend: "none",
  version: "none",
  configured: false,
  available: false,
  used: false,
  piece_count: 0,
  status: "disabled",
  ...overrides
});

export class NullModelProvider {
  async generate() {
    return { candidates: [], model_status: sourceStatus() };
  }
}

function proposal(text, cost, evidence, coverage, checkInput) {
  return { text, cost, evidence, coverage, checkInput };
}

function piece(text, cost, source, count, reason) {
  return proposal(text, cost, [[source, reason]], [[source, count]], undefined);
}

function appendProposal(left, right, separator, checkSpan) {
  const text = left.text + (left.text ? separator : "") + right.text;
  const coverage = new Map(left.coverage);
  for (const [source, count] of right.coverage) coverage.set(source, (coverage.get(source) ?? 0) + count);
  const checkInput = checkSpan === undefined
    ? undefined
    : `${left.checkInput ?? ""} ${checkSpan}`.trim();
  return proposal(
    text,
    left.cost + right.cost,
    [...left.evidence, ...right.evidence],
    Array.from(coverage.entries()).sort((a, b) => compareText(a[0], b[0])),
    checkInput
  );
}

function compareCoverage(a, b) {
  for (let index = 0; index < Math.min(a.length, b.length); index += 1) {
    const difference = compareText(a[index][0], b[index][0]) || a[index][1] - b[index][1];
    if (difference) return difference;
  }
  return a.length - b.length;
}

function beam(options, cap = SEARCH_WIDTH) {
  const best = new Map();
  const ordered = [...options].sort((a, b) => a.cost - b.cost || compareText(a.text, b.text) || compareCoverage(a.coverage, b.coverage));
  for (const option of ordered) {
    const key = `${canonicalCandidateKey(option.text)}\u0000${option.coverage.map(([source]) => source).join("\u0001")}`;
    if (!best.has(key)) best.set(key, option);
    if (best.size === cap) break;
  }
  return Array.from(best.values());
}

function indexRows(rows) {
  const index = new Map();
  for (const [roman, khmer] of rows) {
    if (!index.has(roman)) index.set(roman, []);
    index.get(roman).push(khmer);
  }
  return index;
}

function dictionaryValues(key) {
  return BUILTIN_DICTIONARY[key] ?? [];
}

function isNumericToken(token) {
  return /^[+-]?[0-9]+(?:[,.][0-9]+)*$/.test(token);
}

function isDigit(character) {
  return /[0-9០-៩]/u.test(character ?? "");
}

function rounded(value) {
  return Number(value.toFixed(6));
}

function normalizeModelStatus(status, configured = true) {
  const raw = status && typeof status === "object" ? status : {};
  return {
    backend: typeof raw.backend === "string" ? raw.backend : "unknown",
    version: typeof raw.version === "string" ? raw.version : "unknown",
    configured: typeof raw.configured === "boolean" ? raw.configured : configured,
    available: raw.available === true,
    used: raw.used === true,
    piece_count: Number.isInteger(raw.piece_count) && raw.piece_count >= 0 ? raw.piece_count : 0,
    status: typeof raw.status === "string" ? raw.status : "unknown",
    ...(typeof raw.detail === "string" ? { detail: raw.detail } : {}),
    ...(raw.partial_used === true ? { partial_used: true } : {})
  };
}

function aggregateStatus(statuses, configured) {
  if (statuses.length === 0) return sourceStatus({ configured, status: "not_needed" });
  const status = { ...statuses[0] };
  status.piece_count = statuses.reduce((sum, row) => sum + (row.piece_count ?? 0), 0);
  status.used = statuses.some((row) => row.used);
  status.available = statuses.some((row) => row.available);
  if (statuses.some((row) => row.partial_used)) status.partial_used = true;
  const values = new Set(statuses.map((row) => row.status));
  if (values.size > 1) {
    status.status = status.used
      ? "partial"
      : statuses.find((row) => row.status === "error" || row.status === "unavailable")?.status ?? "no_candidates";
  }
  return status;
}

function validRegistryRow(row) {
  if (Array.isArray(row) && row.length === 3) return { source: row[0], roman: row[1], khmer: row[2] };
  if (row && typeof row === "object") return row;
  return null;
}

export class Transliterator {
  constructor({ dictionaryStore = new InMemoryDictionaryStore(), modelProvider = null, registry = null } = {}) {
    if (!dictionaryStore || typeof dictionaryStore.entries !== "function" || typeof dictionaryStore.putMany !== "function") {
      throw new TransliterationInputError("dictionaryStore must implement entries() and putMany()");
    }
    if (modelProvider !== null && typeof modelProvider?.generate !== "function") {
      throw new TransliterationInputError("modelProvider must implement generate()");
    }
    if (registry !== null && typeof registry !== "function") {
      throw new TransliterationInputError("registry must be a function");
    }
    this.dictionaryStore = dictionaryStore;
    this.modelProvider = modelProvider ?? new NullModelProvider();
    this.registry = registry;
    this._configured = modelProvider !== null;
  }

  _pair(roman, khmer) {
    const key = normalizeRoman(roman);
    if (key.includes("+") || key.includes("-")) {
      throw new TransliterationInputError("signed numbers cannot be dictionary aliases");
    }
    if (key.length > 40 || key.split(" ").length > 4 || Array.from(PUNCTUATION.keys()).some((mark) => key.includes(mark))) {
      throw new TransliterationInputError("dictionary keys must be at most 4 words and 40 characters");
    }
    const spelling = registeredSpelling(khmer);
    if (!spelling) throw new TransliterationInputError("'khmer' must be a well-formed Khmer spelling");
    return [key, spelling];
  }

  async register(roman, khmer) {
    const [key, spelling] = this._pair(roman, khmer);
    await this.dictionaryStore.putMany([[key, spelling]], MAX_USER_ENTRIES);
    return { roman: key, khmer: spelling };
  }

  async registerMany(mapping) {
    if (mapping === null || typeof mapping !== "object" || Array.isArray(mapping)) {
      throw new TransliterationInputError("a mapping is required");
    }
    const pairs = new Map();
    let total = 0;
    for (const [key, rawValues] of Object.entries(mapping)) {
      const values = typeof rawValues === "string" ? [rawValues] : rawValues;
      if (!Array.isArray(values) || values.length === 0) {
        throw new TransliterationInputError("provide one or more spellings per key");
      }
      total += values.length;
      if (total > MAX_USER_ENTRIES) throw new TransliterationInputError("too many submitted dictionary pairs");
      for (const value of values) {
        const pair = this._pair(key, value);
        pairs.set(`${pair[0]}\u0000${pair[1]}`, pair);
      }
    }
    return this.dictionaryStore.putMany(Array.from(pairs.values()), MAX_USER_ENTRIES);
  }

  async _indices(tokens) {
    const keys = new Set();
    for (let start = 0; start < tokens.length; start += 1) {
      for (let size = 1; size <= Math.min(4, tokens.length - start); size += 1) {
        keys.add(tokens.slice(start, start + size).join(" "));
      }
    }
    for (const token of tokens) if (token.endsWith("2")) keys.add(token.slice(0, -1));
    const rows = await this.dictionaryStore.entries(Array.from(keys));
    const validRows = [];
    for (const row of rows.slice(0, MAX_USER_ENTRIES + 1)) {
      if (!Array.isArray(row) || row.length !== 2) continue;
      const [roman, khmer] = row;
      if (typeof roman !== "string" || typeof khmer !== "string" || roman.includes("+") || roman.includes("-")) continue;
      if (registeredSpelling(khmer) !== khmer) continue;
      validRows.push([roman, khmer]);
    }
    if (rows.length > MAX_USER_ENTRIES) throw new TransliterationInputError("user dictionary exceeds capacity");
    return indexRows(validRows);
  }

  _wordOptions(token, user, allowFuzzy) {
    const output = [];
    if (PUNCTUATION.has(token)) return [proposal(PUNCTUATION.get(token), 0, [], [], undefined)];
    if (isNumericToken(token)) return [proposal(toKhmerDigits(token), 0, [], [], undefined)];
    for (const [index, spelling] of (user.get(token) ?? []).slice(0, SEARCH_WIDTH).entries()) {
      output.push(piece(spelling, 0.03 * index, "user_dictionary", 1, "exact registered word"));
    }
    for (const [index, spelling] of dictionaryValues(token).entries()) {
      output.push(piece(spelling, 0.3 + 0.08 * index, "dictionary", 1, "exact dictionary word"));
    }
    if (allowFuzzy && output.length === 0) {
      for (const [roman, spellings] of Object.entries(BUILTIN_DICTIONARY)) {
        if (roman.includes(" ")) continue;
        const cost = matchCost(token, roman);
        if (cost === null || cost <= 0) continue;
        for (const spelling of spellings.slice(0, 3)) {
          output.push(proposal(
            spelling,
            1.4 + cost,
            [["phonetic", "pronunciation/weighted edit match"]],
            [["phonetic", 1]],
            undefined
          ));
        }
      }
    }
    for (const [spelling, cost] of syllableCandidates(token)) {
      output.push(piece(spelling, 1 + cost, "syllable_rule", 1, "weighted Khmer syllable transitions"));
    }
    if (token.endsWith("2") && /^[a-z]+$/.test(token.slice(0, -1))) {
      for (const stem of this._wordOptions(token.slice(0, -1), user, false).slice(0, 8)) {
        output.push(proposal(
          `${stem.text}ៗ`,
          stem.cost + 0.2,
          [...stem.evidence, ["repetition_rule", "trailing chat 2"]],
          [...stem.coverage, ["repetition_rule", 1]],
          undefined
        ));
      }
    }
    return beam(output);
  }

  _lattice(tokens, user, mode, rulesOnly = false) {
    const states = Array.from({ length: tokens.length + 1 }, () => []);
    states[0] = [proposal("", 0, [], [], undefined)];
    const byToken = new Map();
    const checkSpans = user.size > 0 && tokens.some((token) => /[0-9]/.test(token));
    for (let start = 0; start < tokens.length; start += 1) {
      const token = tokens[start];
      if (states[start].length === 0) continue;
      states[start] = beam(states[start]);
      const edges = [];
      if (!byToken.has(token)) {
        if (rulesOnly && !PUNCTUATION.has(token) && !/^[0-9+\-]/.test(token)) {
          byToken.set(token, syllableCandidates(token).map(([spelling, cost]) => piece(
            spelling,
            cost,
            "syllable_rule",
            1,
            "weighted Khmer syllable transitions"
          )));
        } else {
          byToken.set(token, this._wordOptions(token, user, !rulesOnly));
        }
      }
      const wordOptions = byToken.get(token);
      edges.push(...wordOptions.map((option) => [start + 1, option]));
      if (!rulesOnly) {
        for (let size = 2; size <= Math.min(4, tokens.length - start); size += 1) {
          const key = tokens.slice(start, start + size).join(" ");
          for (const [source, values, base] of [
            ["user_dictionary", user.get(key) ?? [], 0],
            ["dictionary", dictionaryValues(key), 0.24]
          ]) {
            for (const [index, spelling] of values.slice(0, SEARCH_WIDTH).entries()) {
              edges.push([start + size, piece(spelling, base + 0.05 * index, source, size, "exact dictionary phrase")]);
            }
          }
        }
        if (start + 1 < tokens.length && token === tokens[start + 1] && /^[a-z]+$/.test(token)) {
          for (const option of wordOptions.slice(0, 6)) {
            edges.push([start + 2, proposal(
              `${option.text}ៗ`,
              option.cost + 0.25,
              [...option.evidence, ["repetition_rule", "repeated Roman word"]],
              [...option.coverage.map(([source]) => [source, 2]), ["repetition_rule", 2]],
              undefined
            )]);
          }
        }
      }
      for (const [end, option] of edges) {
        let checkSpan;
        if (checkSpans) {
          const trusted = option.coverage.some(([source]) => source === "user_dictionary");
          checkSpan = trusted ? "" : tokens.slice(start, end).join(" ");
        }
        for (const previous of states[start]) {
          let separator = "";
          if ((mode === "name" || mode === "place") && !PUNCTUATION.has(token) && !previous.text.endsWith(" ")) separator = " ";
          if (previous.text && isDigit(previous.text.at(-1)) && (isDigit(option.text[0]) || "+-".includes(option.text[0] ?? ""))) {
            separator = " ";
          }
          states[end].push(appendProposal(previous, option, separator, checkSpan));
        }
      }
      states[start] = [];
    }
    return beam(states.at(-1));
  }

  async _registryMatches(query, mode) {
    if (mode === "text" || this.registry === null) return [];
    const exact = new Map();
    const fuzzy = new Map();
    const iterable = await this.registry();
    if (iterable == null || typeof iterable[Symbol.iterator] !== "function") {
      throw new TransliterationInputError("registry must return an iterable");
    }
    let index = 0;
    for (const rawRow of iterable) {
      if (index >= MAX_REGISTRY_ENTRIES) throw new TransliterationInputError("registry may return at most 2000 rows");
      index += 1;
      const row = validRegistryRow(rawRow);
      if (!row) throw new TransliterationInputError("expected registry entries or (source, roman, khmer) rows");
      const { source, roman, khmer } = row;
      if (source !== "registered_person" && source !== "registered_place") continue;
      const key = tryNormalizeRoman(roman);
      const spelling = registeredSpelling(khmer);
      if (!key || !spelling || key.includes("+") || key.includes("-")) continue;
      if (key === query) {
        exact.set(`${source}\u0000${spelling}`, piece(spelling, 0, source, query.split(" ").length, "exact registered name or alias"));
      } else if (mode !== "auto" && Math.max(query.length, key.length) <= 40 && query.split(" ").length === key.split(" ").length) {
        const cost = matchCost(query, key);
        if (cost === null) continue;
        const mapKey = `${source}\u0000${spelling}`;
        const value = proposal(
          spelling,
          cost,
          [[source, "phonetic registered name or alias"], ["phonetic", "weighted edit/phonetic key"]],
          [[source, 1], ["phonetic", 1]],
          undefined
        );
        if (!fuzzy.has(mapKey) || cost < fuzzy.get(mapKey).cost) fuzzy.set(mapKey, value);
      }
    }
    return [...exact.values(), ...beam(Array.from(fuzzy.entries()).filter(([key]) => !exact.has(key)).map(([, value]) => value))];
  }

  async _modelProposals(query, count, gap = false) {
    let response;
    try {
      response = await this.modelProvider.generate(query);
    } catch (error) {
      return {
        proposals: [],
        status: sourceStatus({
          configured: this._configured,
          status: "error",
          detail: error instanceof Error ? error.name : "UnknownError"
        })
      };
    }
    const status = normalizeModelStatus(response?.model_status, this._configured);
    const rows = Array.isArray(response?.candidates) ? response.candidates : [];
    const sorted = [...rows].sort((a, b) => Number(b?.score ?? Number.NEGATIVE_INFINITY) - Number(a?.score ?? Number.NEGATIVE_INFINITY));
    const proposals = [];
    const seen = new Set();
    for (const option of sorted) {
      if (!option || typeof option.text !== "string" || !Number.isFinite(option.score) || !Array.isArray(option.sources)) continue;
      const spelling = normalizeKhmer(option.text);
      if (!validCandidate(spelling) || !matchesInput(query, spelling)) continue;
      const key = canonicalCandidateKey(spelling);
      if (seen.has(key)) continue;
      seen.add(key);
      if (!option.sources.includes("samdei_model")) continue;
      const reason = gap ? "model for unregistered span" : "model for complete input";
      proposals.push(proposal(spelling, proposals.length, [["samdei_model", reason]], [["samdei_model", count]], undefined));
    }
    if (proposals.length === 0 && status.used) {
      status.used = false;
      status.status = "no_candidates";
    }
    return { proposals, status };
  }

  _shortFallback(query, model) {
    if (model.length === 0 || query.length > 20 || !/^[a-z]+$/.test(query)) return [];
    const top = model[0].text;
    if (!/^[\u1780-\u17d2]+$/u.test(top)) return [];
    const known = new Set(Object.values(BUILTIN_DICTIONARY).flat());
    if (known.has(top)) return [];
    const skeleton = (text) => Array.from(text).filter((character) => /[\u1780-\u17b3\u17d2]/u.test(character)).join("");
    const key = skeleton(top);
    if (key.length < 2) return [];
    const seen = new Set(model.map((item) => canonicalCandidateKey(item.text)));
    return Array.from(known)
      .filter((spelling) => skeleton(spelling) === key && !seen.has(canonicalCandidateKey(spelling)))
      .sort()
      .slice(0, 2)
      .map((spelling, index) => piece(spelling, index, "keyboard_lexicon", query.split(" ").length, "short-word Khmer skeleton match"));
  }

  async _registeredModelMix(tokens, user, mode) {
    if (user.size === 0 || tokens.length < 2) return [];
    const spans = [];
    let pending = 0;
    let start = 0;
    while (start < tokens.length) {
      let match = 0;
      for (let size = Math.min(4, tokens.length - start); size >= 1; size -= 1) {
        if (user.has(tokens.slice(start, start + size).join(" "))) {
          match = size;
          break;
        }
      }
      if (!match) {
        start += 1;
        continue;
      }
      if (pending < start) spans.push([pending, start, null]);
      spans.push([start, start + match, user.get(tokens.slice(start, start + match).join(" "))]);
      start += match;
      pending = start;
    }
    if (spans.length === 0 || (pending === tokens.length && spans.length === 1)) return [];
    if (pending < tokens.length) spans.push([pending, tokens.length, null]);
    let paths = [proposal("", 0, [], [], undefined)];
    const gaps = new Map();
    for (const [spanStart, spanEnd, values] of spans) {
      let options;
      if (values !== null) {
        options = values.slice(0, SEARCH_WIDTH).map((value, index) => piece(
          value,
          index * 0.1,
          "user_dictionary",
          spanEnd - spanStart,
          "exact user phrase"
        ));
      } else {
        let left = spanStart;
        let right = spanEnd;
        while (left < right && PUNCTUATION.has(tokens[left])) left += 1;
        while (right > left && PUNCTUATION.has(tokens[right - 1])) right -= 1;
        const prefix = tokens.slice(spanStart, left).map((token) => PUNCTUATION.get(token)).join("");
        const suffix = tokens.slice(right, spanEnd).map((token) => PUNCTUATION.get(token)).join("");
        if (left === right) {
          options = [proposal(prefix, 0, [], [], undefined)];
        } else {
          const gap = tokens.slice(left, right).join(" ");
          if (!gaps.has(gap)) {
            if (gaps.size >= 3) return [];
            const generated = await this._modelProposals(gap, right - left, true);
            gaps.set(gap, generated.proposals.slice(0, 8));
          }
          options = gaps.get(gap).map((item) => proposal(prefix + item.text + suffix, item.cost, item.evidence, item.coverage, undefined));
        }
      }
      if (options.length === 0) return [];
      const separator = (mode === "name" || mode === "place") && !PUNCTUATION.has(tokens[spanStart]) ? " " : "";
      const checkSpan = values !== null ? "" : tokens.slice(spanStart, spanEnd).join(" ");
      paths = beam(paths.flatMap((left) => options.map((right) => appendProposal(left, right, separator, checkSpan))));
    }
    return paths;
  }

  _fuse(query, count, mode, explain, maximum, streams) {
    const weights = Object.fromEntries(SOURCE_ORDER.map((source, index) => [source, WEIGHTS[mode][index]]));
    const fused = new Map();
    const checked = new Map();
    for (const { name, proposals } of streams) {
      const sourceRanks = new Map();
      const ordered = [...proposals].sort((a, b) => a.cost - b.cost || compareText(a.text, b.text));
      for (const item of ordered) {
        if (!checked.has(item.text)) {
          const normalized = normalizeKhmer(item.text);
          checked.set(item.text, validCandidate(normalized) ? normalized : null);
        }
        const spelling = checked.get(item.text);
        if (!spelling) continue;
        let check = item.checkInput === undefined ? query : item.checkInput;
        if (name === "direct" || (name === "registry" && item.cost === 0)) check = "";
        if (!matchesInput(check, spelling)) continue;
        const key = canonicalCandidateKey(spelling);
        if (!fused.has(key)) {
          fused.set(key, {
            text: spelling,
            scores: new Map(),
            reasons: new Map(),
            priority: 0,
            display: -1,
            support: new Map()
          });
        }
        const candidate = fused.get(key);
        const covered = new Map();
        for (const [source, amount] of item.coverage) covered.set(source, (covered.get(source) ?? 0) + amount);
        for (const [source, reason] of item.evidence) {
          if (!weights[source]) continue;
          if (!sourceRanks.has(source)) sourceRanks.set(source, new Map());
          const ranks = sourceRanks.get(source);
          if (!ranks.has(key)) ranks.set(key, ranks.size + 1);
          const rank = ranks.get(key);
          let fraction = Math.min(1, (covered.get(source) ?? 0) / count);
          if (source.startsWith("registered_") && reason.startsWith("phonetic")) fraction = Math.min(0.45, fraction);
          const contribution = weights[source] * fraction / (10 + rank);
          if (contribution > (candidate.scores.get(source) ?? 0)) {
            candidate.scores.set(source, contribution);
            candidate.support.set(source, { source_rank: rank, covered_tokens: Math.min(count, covered.get(source) ?? 0) });
          }
          if (!candidate.reasons.has(source)) candidate.reasons.set(source, new Set());
          candidate.reasons.get(source).add(reason);
          let priority = 0;
          if (source === "user_dictionary") priority = name === "direct" ? 4 : 2;
          else if (
            source.startsWith("registered_") &&
            reason.startsWith("exact registered") &&
            (mode === "auto" || (mode === "name" && source === "registered_person") || (mode === "place" && source === "registered_place"))
          ) priority = 3;
          const display = priority + contribution;
          if (display > candidate.display) {
            candidate.text = spelling;
            candidate.display = display;
          }
          candidate.priority = Math.max(candidate.priority, priority);
        }
      }
    }
    for (const candidate of fused.values()) {
      const scores = Array.from(candidate.scores.values()).sort((a, b) => b - a);
      const agreement = scores.length ? Math.min(scores[0] * 0.5, scores.slice(1).reduce((sum, value) => sum + value, 0) * 0.5) : 0;
      candidate.score = scores.length ? candidate.priority + scores[0] + agreement : 0;
    }
    const ordered = Array.from(fused.values())
      .filter((candidate) => candidate.scores.size > 0)
      .sort((a, b) => b.priority - a.priority || b.score - a.score || compareText(canonicalCandidateKey(a.text), canonicalCandidateKey(b.text)));
    const candidates = ordered.slice(0, maximum).map((value, index) => {
      const sources = SOURCE_ORDER.filter((source) => value.scores.has(source));
      const row = { rank: index + 1, text: value.text, score: rounded(value.score), sources };
      if (explain) {
        row.reasons = sources.map((source) => ({
          source,
          ...value.support.get(source),
          details: Array.from(value.reasons.get(source)).sort()
        }));
      }
      return row;
    });
    return { candidates, has_more: ordered.length > maximum };
  }

  async _plain(text, mode, maximum, explain) {
    const query = normalizeRoman(text);
    const tokens = query.split(" ");
    const count = tokens.length;
    const user = await this._indices(tokens);
    const direct = (user.get(query) ?? []).slice(0, SEARCH_WIDTH).map((spelling, index) => piece(
      spelling,
      index,
      "user_dictionary",
      count,
      "exact user entry"
    ));
    const lexical = this._lattice(tokens, user, mode);
    const rules = this._lattice(tokens, new Map(), mode, true);
    const [registry, generated] = await Promise.all([
      this._registryMatches(query, mode),
      this._modelProposals(query, count)
    ]);
    const fallback = this._shortFallback(query, generated.proposals);
    const mixed = generated.status.available ? await this._registeredModelMix(tokens, user, mode) : [];
    const status = { ...generated.status };
    if (mixed.some((item) => item.evidence.some(([source, reason]) => source === "samdei_model" && reason === "model for unregistered span"))) {
      status.used = true;
      status.partial_used = true;
      if (status.status === "no_candidates") status.status = "partial";
    }
    const fusion = this._fuse(query, count, mode, explain, maximum, [
      { name: "direct", proposals: direct },
      { name: "registry", proposals: registry },
      { name: "lexical", proposals: lexical },
      { name: "rules", proposals: rules },
      { name: "model", proposals: generated.proposals },
      { name: "mixed", proposals: mixed },
      { name: "fallback", proposals: fallback }
    ]);
    return { input: text, mode, candidates: fusion.candidates, has_more: fusion.has_more, model_status: status };
  }

  async _compose(text, parts, mode, limit, explain) {
    const prepared = prepareParts(parts);
    const cache = new Map();
    const statuses = [];
    let paths = [{ text: "", score: 0, rows: [] }];
    let total = 0;
    for (const part of prepared) {
      if (!part.weight) {
        paths = paths.map((path) => ({ ...path, text: path.text + part.text }));
        continue;
      }
      const raw = part.text.trim();
      if (!cache.has(raw)) cache.set(raw, await this._plain(raw, mode, SEARCH_WIDTH, explain));
      const group = cache.get(raw);
      statuses.push(group.model_status);
      total += part.weight;
      if (group.candidates.length === 0) {
        paths = [];
        break;
      }
      const before = /^\s/u.test(part.text) ? " " : "";
      const after = /\s$/u.test(part.text) ? " " : "";
      paths = paths.flatMap((path) => group.candidates.map((item) => ({
        text: path.text + before + item.text + after,
        score: path.score + part.weight * item.score,
        rows: [...path.rows, item]
      }))).sort((a, b) => b.score - a.score).slice(0, SEARCH_WIDTH);
    }
    const candidates = paths.slice(0, limit).map((path, index) => {
      const sources = [];
      for (const row of path.rows) for (const source of row.sources) if (!sources.includes(source)) sources.push(source);
      sources.push("literal");
      const item = {
        rank: index + 1,
        text: path.text.trim(),
        score: rounded(path.score / Math.max(total, 1)),
        sources
      };
      if (explain) {
        const reasons = new Map();
        for (const row of path.rows) {
          for (const reason of row.reasons ?? []) {
            if (!reasons.has(reason.source)) {
              reasons.set(reason.source, { source: reason.source, source_rank: reason.source_rank, covered_tokens: 0, details: [] });
            }
            const value = reasons.get(reason.source);
            value.source_rank = Math.min(value.source_rank, reason.source_rank);
            value.covered_tokens += reason.covered_tokens;
            value.details = Array.from(new Set([...value.details, ...reason.details])).sort();
          }
        }
        reasons.set("literal", { source: "literal", source_rank: 1, covered_tokens: Math.floor(parts.length / 2), details: ["original emoji preserved"] });
        item.reasons = Array.from(reasons.values());
      }
      return item;
    });
    return {
      input: text,
      mode,
      candidates,
      has_more: paths.length > limit,
      model_status: aggregateStatus(statuses, this._configured)
    };
  }

  async candidates(text, { mode = "auto", maxCandidates = DEFAULT_CANDIDATES, explain = false } = {}) {
    if (typeof mode !== "string" || !MODES.has(mode)) {
      throw new TransliterationInputError("'mode' must be auto, text, name, or place");
    }
    if (!Number.isInteger(maxCandidates) || typeof maxCandidates !== "number" || maxCandidates < 1 || maxCandidates > MAX_CANDIDATES) {
      throw new TransliterationInputError("'maxCandidates' must be an integer from 1 to 20");
    }
    if (typeof explain !== "boolean") throw new TransliterationInputError("'explain' must be boolean");
    const parts = splitInput(text);
    return parts === null
      ? this._plain(text, mode, maxCandidates, explain)
      : this._compose(text, parts, mode, maxCandidates, explain);
  }
}
