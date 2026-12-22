// @ts-nocheck -- JS-compatible TypeScript runtime; the checked API is in types.ts/index.d.ts.
import { TransliterationInputError } from "./errors.js";
import { MAX_INPUT_CHARS, MAX_INPUT_TOKENS, MAX_TOKEN_CHARS, normalizeRoman, numberSyntax } from "./normalization.js";

const EMOJI_ATOM = String.raw`\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?`;
const EMOJI = new RegExp(
  String.raw`^(?:${EMOJI_ATOM}(?:\u200D${EMOJI_ATOM})*|\p{Regional_Indicator}{2}|[0-9#*]\uFE0F?\u20E3|\u{1F3F4}[\u{E0061}-\u{E007A}]{2,7}\u{E007F})$`,
  "u"
);
const LITERAL = /^[0-9០-៩.,;:?!+\-−\s]+$/u;
const codePointLength = (value) => Array.from(value).length;

export function splitInput(text) {
  if (typeof text !== "string" || /^[\x00-\x7f]*$/.test(text) || codePointLength(text) > MAX_INPUT_CHARS) return null;
  const segments = Array.from(new Intl.Segmenter("und", { granularity: "grapheme" }).segment(text));
  const emoji = segments.filter((segment) => EMOJI.test(segment.segment));
  if (emoji.length === 0) return null;
  if (codePointLength(text.normalize("NFKC").trim()) > MAX_INPUT_CHARS) {
    throw new TransliterationInputError("normalized input too long");
  }
  const parts = [];
  let cursor = 0;
  for (const segment of emoji) {
    parts.push(text.slice(cursor, segment.index), segment.segment);
    cursor = segment.index + segment.segment.length;
  }
  parts.push(text.slice(cursor));
  return parts;
}

export function prepareParts(parts) {
  let count = 0;
  const prepared = [];
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index];
    if (index % 2 === 1) {
      count += 1;
      prepared.push({ text: part, weight: 0 });
      continue;
    }
    const controls = Array.from(part).filter((character) => /[\p{Cc}\p{Cf}\p{Cs}]/u.test(character) && !"\t\n\r".includes(character));
    if (controls.length) throw new TransliterationInputError("unsupported control character");
    const raw = part.trim();
    if (!raw) {
      prepared.push({ text: part ? " " : "", weight: 0 });
      continue;
    }
    const normalized = raw.normalize("NFKC");
    if (LITERAL.test(normalized)) {
      const checked = numberSyntax(normalized);
      if (/[+-](?![0-9])/.test(checked)) throw new TransliterationInputError("invalid signed number");
      const fields = Array.from(checked.matchAll(/[+-]?[0-9]+(?:[.,][0-9]+)*|[.,;:?!]/g), (match) => match[0]);
      if (fields.some((field) => codePointLength(field) > MAX_TOKEN_CHARS)) {
        throw new TransliterationInputError("numeric token too long");
      }
      count += fields.length;
      prepared.push({ text: part === raw ? part.replace(/\s+/gu, " ") : part.replace(/\s+/gu, " "), weight: 0 });
    } else {
      const weight = normalizeRoman(raw).split(" ").length;
      count += weight;
      prepared.push({ text: part, weight });
    }
  }
  if (count > MAX_INPUT_TOKENS) throw new TransliterationInputError("at most 24 tokens including emoji");
  return prepared;
}
