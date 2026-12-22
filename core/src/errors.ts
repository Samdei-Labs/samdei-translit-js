// @ts-nocheck -- JS-compatible TypeScript runtime; the checked API is in types.ts/index.d.ts.
export class TransliterationInputError extends Error {
  constructor(message) {
    super(message);
    this.name = "TransliterationInputError";
  }
}
