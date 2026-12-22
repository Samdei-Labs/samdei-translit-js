// @ts-nocheck -- JS-compatible TypeScript runtime; the checked API is in types.ts/index.d.ts.
import { compareText } from "./normalization.js";

const ONSETS = {
  k: ["ក", "គ"], kh: ["ខ", "ឃ", "គ"], g: ["គ", "ក"], gh: ["ឃ"], ng: ["ង"],
  ch: ["ច", "ជ", "ឆ"], chh: ["ឆ", "ឈ"], j: ["ជ", "ច"], jh: ["ឈ"], nh: ["ញ"],
  d: ["ដ", "ទ"], dd: ["ឌ"], ddh: ["ឍ"], t: ["ត", "ទ"], tt: ["ទ"], th: ["ថ", "ធ", "ឋ"],
  tth: ["ធ"], n: ["ន", "ណ"], b: ["ប"], bh: ["ផ", "ភ"], p: ["ព", "ប"], ph: ["ផ", "ភ", "ព"],
  m: ["ម"], y: ["យ"], r: ["រ"], l: ["ល", "ឡ"], v: ["វ"], w: ["វ"], s: ["ស"], h: ["ហ"],
  f: ["ហ្វ"], c: ["ច", "ក"], "": ["អ"]
};

const CLUSTERS = {
  knh: ["ខ្ញ"], khn: ["ខ្ន"], khm: ["ខ្ម"], khl: ["ខ្ល"], khr: ["ខ្រ", "គ្រ"], chr: ["ច្រ", "ជ្រ"],
  chn: ["ច្ន", "ឆ្ន", "ជ្ន"], phl: ["ភ្ល"], phr: ["ព្រ", "ភ្រ"], thn: ["ថ្ន", "ធ្ន"], thm: ["ថ្ម"],
  thl: ["ថ្ល", "ធ្ល"], sng: ["ស្ង"], kr: ["ក្រ", "គ្រ"], kl: ["ក្ល", "ឃ្ល"], kn: ["ក្ន"], km: ["ក្ម"],
  kv: ["ក្វ"], pr: ["ប្រ", "ព្រ"], pl: ["ប្ល", "ភ្ល"], tr: ["ត្រ", "ទ្រ"], sr: ["ស្រ"], sl: ["ស្ល"],
  sm: ["ស្ម"], sn: ["ស្ន"], sp: ["ស្ព", "ស្ប"], st: ["ស្ត", "ស្ទ"], sk: ["ស្ក"], br: ["ប្រ"],
  gr: ["គ្រ"], jr: ["ជ្រ"], ml: ["ម្ល"], mr: ["ម្រ"], ps: ["ផ្ស"], pn: ["ផ្ន"], phn: ["ភ្ន"],
  tb: ["ត្ប"], chv: ["ឆ្វ"], chng: ["ឆ្ង"]
};

const NUCLEI = {
  a: ["ា", "", "័"], ar: ["ា", "ារ"], aa: ["ា"], ea: ["ា", "ៀ", "ែ"], e: ["េ", "ិ", "ែ", "ឹ", "ឺ"],
  i: ["ិ", "ី", "ឹ"], ei: ["ី", "ៃ", "េ"], ey: ["ី", "ៃ", "េ"], eu: ["ឺ", "ឹ", "ឿ", "ើ"],
  ue: ["ឹ", "ឺ", "ឿ"], ir: ["ឹ"], er: ["ើ", "ឺ"], o: ["ុ", "ូ", "ោ", ""], u: ["ុ", "ូ", "ួ"],
  ou: ["ូ", "ួ", "ោ", "ុ"], uo: ["ួ"], oo: ["ូ", "ោ"], oeu: ["ឿ", "ើ"], oe: ["ើ", "ឿ"],
  ie: ["ៀ", "ី"], ia: ["ៀ", "ា"], ae: ["ែ", "េ"], ai: ["ៃ"], ay: ["ៃ", "ាយ"], ao: ["ោ", "ៅ"],
  av: ["ៅ"], au: ["ៅ"], ov: ["ៅ"], om: ["ំ", "ុំ", "ុម"], um: ["ុំ", "ំ", "ុម"],
  am: ["ាំ", "ាម", "ំ"], ean: ["ាន", "ាំ", "ៀន"], oam: ["ាំ"], ah: ["ះ", "ាហ"],
  eah: ["ះ", "ាហ"], oh: ["ុះ", "ោះ"], uh: ["ុះ"], os: ["ុះ", "ោះ"], us: ["ុះ"],
  eh: ["េះ", "ះ"], ih: ["េះ"], es: ["េះ"], is: ["េះ"], uoh: ["ោះ"], uos: ["ោះ"],
  ouh: ["ោះ"], ous: ["ោះ"], ee: ["ី", "េ"], ua: ["ួ"], uy: ["ុយ", "ួយ"], oy: ["ោយ", "ុយ"]
};

const INDEPENDENT = {
  ei: ["ឥ", "ឦ"], i: ["ឥ", "ឦ"], e: ["ឥ", "ឯ"], eu: ["ឥ"], u: ["ឧ", "ឩ"], ov: ["ឪ"],
  ru: ["ឫ", "ឬ"], reu: ["ឫ", "ឬ"], leu: ["ឭ", "ឮ"], ae: ["ឯ"], ai: ["ឰ"], ao: ["ឱ", "ឲ"],
  av: ["ឳ"], aov: ["ឳ"]
};

const CODAS = {
  "": [""], k: ["ក", "គ", "ក់"], ng: ["ង"], nh: ["ញ"], ch: ["ច"], t: ["ត", "ទ", "ត់"],
  p: ["ប", "ព", "ប់"], m: ["ម"], n: ["ន", "ណ"], l: ["ល"], r: ["រ"], s: ["ស", "ះ"],
  h: ["ហ", "ះ"], y: ["យ"], v: ["វ"], w: ["វ"], b: ["ប"], d: ["ដ", "ត"]
};

const MAX_RULE_WORD = 24;
const BEAM = 32;
const STARTS = { ...ONSETS, ...CLUSTERS };
const transitionCache = new Map();
const candidateCache = new Map();

function best(items, limit = BEAM) {
  const table = new Map();
  for (const [text, cost] of items) table.set(text, Math.min(cost, table.get(text) ?? Number.POSITIVE_INFINITY));
  return Array.from(table.entries()).sort((a, b) => a[1] - b[1] || compareText(a[0], b[0])).slice(0, limit);
}

function transitions(word, start) {
  const cacheKey = `${word}\u0000${start}`;
  if (transitionCache.has(cacheKey)) return transitionCache.get(cacheKey);
  const out = [];
  for (const [roman, bases] of Object.entries(STARTS)) {
    if (!word.startsWith(roman, start)) continue;
    const middle = start + roman.length;
    for (const [vowel, marks] of Object.entries(NUCLEI)) {
      if (!word.startsWith(vowel, middle)) continue;
      const end = middle + vowel.length;
      for (const [final, endings] of Object.entries(CODAS)) {
        if (!word.startsWith(final, end)) continue;
        const stop = end + final.length;
        bases.forEach((base, i) => marks.forEach((mark, j) => endings.forEach((coda, k) => {
          if (final && mark && "យរមនំះ".includes(mark.at(-1))) return;
          let cost = 1.4 + 0.24 * i + 0.19 * j + 0.19 * k;
          if (final && Object.hasOwn(NUCLEI, vowel + final)) cost += 0.3;
          if (!final && mark === "័") return;
          if (final && stop < word.length && "aeiou".includes(word[stop])) cost += 0.6;
          if (!mark && !final) cost += 0.35;
          if (final && coda === "ះ" && mark.endsWith("ះ")) return;
          out.push([stop, base + mark + coda, cost]);
        })));
      }
    }
  }
  for (const [key, spellings] of Object.entries(INDEPENDENT)) {
    if (!word.startsWith(key, start)) continue;
    spellings.forEach((spelling, index) => out.push([start + key.length, spelling, 1.7 + 0.2 * index]));
  }
  const grouped = new Map();
  for (const [end, spelling, cost] of out) {
    if (!grouped.has(end)) grouped.set(end, []);
    grouped.get(end).push([spelling, cost]);
  }
  const result = Array.from(grouped.entries())
    .sort((a, b) => a[0] - b[0])
    .flatMap(([end, group]) => best(group, 16).map(([spelling, cost]) => [end, spelling, cost]));
  transitionCache.set(cacheKey, result);
  return result;
}

export function syllableCandidates(roman) {
  if (candidateCache.has(roman)) return candidateCache.get(roman).map((item) => [...item]);
  const word = roman.replaceAll("'", "");
  if (!/^[a-z]+$/.test(word) || word.length > MAX_RULE_WORD) return [];
  if (Object.hasOwn(STARTS, word)) {
    const direct = STARTS[word].map((base, index) => [base, 1.4 + 0.24 * index]);
    candidateCache.set(roman, direct);
    return direct.map((item) => [...item]);
  }
  const states = Array.from({ length: word.length + 1 }, () => []);
  states[0] = [["", 0]];
  for (let start = 0; start < word.length; start += 1) {
    if (states[start].length === 0) continue;
    states[start] = best(states[start]);
    for (const [end, spelling, cost] of transitions(word, start)) {
      states[end].push(...states[start].map(([prefix, previous]) => [prefix + spelling, previous + cost]));
    }
    states[start] = [];
  }
  const result = best(states.at(-1));
  candidateCache.set(roman, result);
  return result.map((item) => [...item]);
}
