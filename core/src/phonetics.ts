// @ts-nocheck -- JS-compatible TypeScript runtime; the checked API is in types.ts/index.d.ts.
const VOWELS = new Set("aeiou");
const CONFUSIONS = [new Set("kg"), new Set("td"), new Set("bp"), new Set("vw"), new Set("cj"), new Set("iy")];

export function phoneticKey(value) {
  let result = value.replaceAll(" ", "").replaceAll("'", "");
  for (const [oldValue, newValue] of [
    ["chh", "ch"], ["kh", "k"], ["ph", "p"], ["th", "t"], ["sh", "s"],
    ["ee", "i"], ["ey", "ei"], ["ou", "u"], ["oo", "u"], ["w", "v"]
  ]) {
    result = result.replaceAll(oldValue, newValue);
  }
  return result.replace(/(.)\1+/g, "$1");
}

function skeleton(value) {
  return Array.from(phoneticKey(value)).filter((character) => !VOWELS.has(character)).join("");
}

export function weightedDistance(a, b) {
  const substitution = (x, y) => {
    if (x === y) return 0;
    if ((VOWELS.has(x) && VOWELS.has(y)) || CONFUSIONS.some((pair) => pair.has(x) && pair.has(y))) return 0.45;
    return 1;
  };
  const rows = [Array.from({ length: b.length + 1 }, (_, index) => index)];
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    const previous = rows.at(-1);
    for (let j = 1; j <= b.length; j += 1) {
      let cost = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + substitution(a[i - 1], b[j - 1]));
      if (i > 1 && j > 1 && a[i - 2] === b[j - 1] && b[j - 2] === a[i - 1]) {
        cost = Math.min(cost, rows.at(-2)[j - 2] + 0.7);
      }
      row.push(cost);
    }
    rows.push(row);
  }
  return rows.at(-1).at(-1);
}

export function matchCost(query, candidate) {
  if (query === candidate) return 0;
  const a = phoneticKey(query);
  const b = phoneticKey(candidate);
  if (Math.min(a.length, b.length) < 4) return null;
  if (a === b) return 0.12;
  if (Math.abs(a.length - b.length) > 1) return null;
  const distance = weightedDistance(a, b);
  const querySkeleton = skeleton(query);
  const sameSkeleton = querySkeleton.length >= 2 && querySkeleton === skeleton(candidate);
  let threshold = Math.min(a.length, b.length) < 7 ? 1 : 1.6;
  if (sameSkeleton) threshold += 0.35;
  if (distance > threshold) return null;
  return distance + (sameSkeleton ? 0.1 : 0.3);
}
