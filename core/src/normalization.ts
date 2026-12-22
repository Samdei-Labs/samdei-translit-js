// @ts-nocheck -- JS-compatible TypeScript runtime; the checked API is in types.ts/index.d.ts.
import { TransliterationInputError } from "./errors.js";

export const MAX_INPUT_CHARS = 160;
export const MAX_INPUT_TOKENS = 24;
export const MAX_TOKEN_CHARS = 40;

const INVISIBLE = new Set(["\u17b4", "\u17b5", "\u200b", "\u2060", "\ufeff"]);
const NUMBER_SOURCE = "[+-]?[0-9]+(?:[.,][0-9]+)*";
const GROUPED = /^[+-]?[1-9][0-9]{0,2}(?:,[0-9]{3})+(?:\.[0-9]+)?$/;
const NUMBER = new RegExp(NUMBER_SOURCE, "g");
const WORD = /[A-Za-z0-9]+(?:['’][A-Za-z0-9]+)*/g;
const REPEAT = /(?<![a-z0-9'])[a-z]+(2)(?![a-z0-9']|[.,]\d)/g;
const EVENT = new RegExp(`${NUMBER_SOURCE}|ៗ`, "g");
const SUPPORTED = /^[a-zA-Z0-9 \u1780-\u17dd\u17e0-\u17e9\u200c.,;:!?'’"“”‘()+\-…]+$/u;
const STRICT_KHMER = /^[\u1780-\u17d2\u17d7\u17dd\u200b\u200c\p{Zs}]+$/u;

const codePointLength = (value) => Array.from(value).length;

// Candidate text and source names use BMP characters. Compare code units
// directly to match Python's Unicode ordering and avoid locale-dependent ties.
export function compareText(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function translateKhmerDigits(value) {
  return value.replace(/[០-៩]/g, (digit) => String(digit.codePointAt(0) - 0x17e0));
}

export function toKhmerDigits(value) {
  return value.replace(/[0-9]/g, (digit) => String.fromCodePoint(0x17e0 + Number(digit)));
}

export function numberSyntax(value) {
  const text = translateKhmerDigits(value).replaceAll("−", "-");
  if (!/[0-9]/.test(text)) return text;
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] !== "+" && text[index] !== "-") continue;
    const previous = index === 0 ? "" : text[index - 1];
    const next = text[index + 1] ?? "";
    if ((index > 0 && !/[\s:;?!,]/.test(previous)) || !/[0-9]/.test(next)) {
      throw new TransliterationInputError("use a separate signed number such as -12.50");
    }
  }
  if (/[0-9]\s*[.,]\s+[0-9]|[0-9]\s+[.,][0-9]|(?<![0-9])[.,][0-9]/.test(text)) {
    throw new TransliterationInputError("ambiguous number separator; use 0.50 or 5,000");
  }
  for (const match of text.matchAll(new RegExp(NUMBER_SOURCE, "g"))) {
    const number = match[0];
    if (!GROUPED.test(number) && !/^[+-]?[0-9]+(?:[.,][0-9]+)?$/.test(number)) {
      throw new TransliterationInputError("ambiguous number format");
    }
  }
  return text;
}

export function normalizeRoman(text) {
  if (typeof text !== "string") throw new TransliterationInputError("'text' must be a string");
  if (codePointLength(text) > MAX_INPUT_CHARS) {
    throw new TransliterationInputError(`'text' must be at most ${MAX_INPUT_CHARS} characters`);
  }
  const raw = text.replaceAll("\u200b", " ").normalize("NFKC").trim();
  if (!raw) throw new TransliterationInputError("'text' must not be empty");
  if (codePointLength(raw) > MAX_INPUT_CHARS) {
    throw new TransliterationInputError(`'text' must be at most ${MAX_INPUT_CHARS} characters`);
  }
  let folded = raw
    .toLocaleLowerCase("und")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[’'`´‛′＇]/g, "'")
    .replace(/(?<=[a-z])\s*-\s*(?=[a-z])/g, " ");
  folded = numberSyntax(folded);
  folded = folded.replace(/[\s_]+/gu, " ").trim();
  folded = folded.replace(/((?<!\d)[,.]|[,.](?!\d)|[;:?!])/g, " $1 ");
  folded = folded.trim().replace(/\s+/gu, " ");
  if (!/[a-z]/.test(folded) || !/^[a-z0-9 '.,;:?!+\-]+$/.test(folded) || /[+-](?![0-9])/.test(folded)) {
    throw new TransliterationInputError("'text' must contain Roman letters, with optional digits and punctuation");
  }
  if (folded.split(" ").some((token) => token.includes("'") && !/^[a-z]+(?:'[a-z]+)+[0-9]*$/.test(token))) {
    throw new TransliterationInputError("apostrophes are only supported inside words");
  }
  if (codePointLength(folded) > MAX_INPUT_CHARS + 2 * MAX_INPUT_TOKENS) {
    throw new TransliterationInputError("normalized input too long");
  }
  const tokens = folded.split(" ");
  if (tokens.length > MAX_INPUT_TOKENS) {
    throw new TransliterationInputError(`'text' must contain at most ${MAX_INPUT_TOKENS} words`);
  }
  if (tokens.some((token) => codePointLength(token) > MAX_TOKEN_CHARS)) {
    throw new TransliterationInputError(`each word must be at most ${MAX_TOKEN_CHARS} characters`);
  }
  return folded;
}

export function tryNormalizeRoman(value) {
  try {
    return typeof value === "string" ? normalizeRoman(value) : null;
  } catch (error) {
    if (error instanceof TransliterationInputError) return null;
    throw error;
  }
}

export function dropCommas(text) {
  if (!text.includes(",") && !text.includes("  ")) return text.trim();
  return text.replace(/ *(?:(?<!\d),|,(?!\d)) */g, " ").replace(/ {2,}/g, " ").trim();
}

export function normalizeKhmer(text) {
  const normalized = String(text ?? "").normalize("NFC").replaceAll("ឣ", "អ").replaceAll("ឤ", "អា");
  const clean = Array.from(normalized).filter((character) => !INVISIBLE.has(character)).join("");
  return dropCommas(clean.replace(/[\s\u00a0\u3000]+/gu, " ").trim());
}

function structurallyValidKhmer(text) {
  if (/\u17d2(?:$|[\s.,;:!?])/u.test(text)) return false;
  if (/\u200c/u.test(text.replace(/[\u17c9\u17ca]\u200c(?=[\u17b6-\u17c8])/gu, ""))) return false;
  if (/^[\u17b4-\u17d3]/u.test(text)) return false;
  return true;
}

export function validCandidate(text) {
  return (
    typeof text === "string" &&
    codePointLength(text) <= 640 &&
    SUPPORTED.test(text) &&
    /[\u1780-\u17b3]/u.test(text) &&
    structurallyValidKhmer(text)
  );
}

export function registeredSpelling(text) {
  if (typeof text !== "string" || codePointLength(text) > 160 || !STRICT_KHMER.test(text)) return null;
  const value = normalizeKhmer(text);
  if (!value || codePointLength(value) > 80 || !validCandidate(value)) return null;
  return value;
}

function numberKey(value) {
  return GROUPED.test(value) ? value.replaceAll(",", "") : value;
}

function wordCounts(text) {
  const counts = new Map();
  for (const match of text.matchAll(new RegExp(WORD.source, "g"))) {
    if (/^\d+$/.test(match[0])) continue;
    const word = match[0].toLowerCase().replaceAll("’", "'");
    counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  return counts;
}

function numbersMatch(source, output) {
  const expected = Array.from(source.matchAll(new RegExp(NUMBER_SOURCE, "g"))).map((match) => ({
    start: match.index,
    value: match[0]
  }));
  if (expected.length === 0) return !new RegExp(NUMBER_SOURCE).test(output);
  const repeats = new Set();
  for (const match of source.matchAll(new RegExp(REPEAT.source, "g"))) {
    repeats.add(match.index + match[0].lastIndexOf("2"));
  }
  if (repeats.size === 0) {
    const actual = Array.from(output.matchAll(new RegExp(NUMBER_SOURCE, "g")), (match) => numberKey(match[0]));
    return JSON.stringify(expected.map((entry) => numberKey(entry.value))) === JSON.stringify(actual);
  }
  let positions = new Set([0]);
  for (const match of output.matchAll(new RegExp(EVENT.source, "g"))) {
    const token = match[0];
    if (token === "ៗ") {
      const next = new Set(positions);
      for (const position of positions) {
        if (position < expected.length && repeats.has(expected[position].start)) next.add(position + 1);
      }
      positions = next;
    } else {
      positions = new Set(
        Array.from(positions)
          .filter((position) => position < expected.length && numberKey(expected[position].value) === numberKey(token))
          .map((position) => position + 1)
      );
      if (positions.size === 0) return false;
    }
  }
  return positions.has(expected.length);
}

export function matchesInput(source, output) {
  if (typeof source !== "string" || typeof output !== "string" || !SUPPORTED.test(output)) return false;
  const normalizedSource = translateKhmerDigits(source).toLowerCase().replaceAll("−", "-");
  const normalizedOutput = translateKhmerDigits(output);
  if (/[+-](?![0-9])/.test(normalizedOutput)) return false;
  if (/[A-Za-z]/.test(normalizedOutput)) {
    const expected = wordCounts(normalizedSource);
    for (const [word, count] of wordCounts(normalizedOutput)) {
      if (count > (expected.get(word) ?? 0)) return false;
    }
  }
  return numbersMatch(normalizedSource, normalizedOutput);
}

export function canonicalCandidateKey(text) {
  let value = translateKhmerDigits(dropCommas(text));
  if (new RegExp(NUMBER_SOURCE).test(value)) {
    value = value.replace(new RegExp(NUMBER_SOURCE, "g"), (number) => numberKey(number));
    value = value.replace(/(?<=\d)\s+(?=\d)/g, "|");
  }
  return value.replace(/\s/gu, "").toLocaleLowerCase("und").replaceAll("្ដ", "្ត").replaceAll("ឲ", "ឱ");
}
