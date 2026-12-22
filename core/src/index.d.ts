export type Mode = "auto" | "text" | "name" | "place";
export type Source = "user_dictionary" | "registered_person" | "registered_place" | "dictionary" | "samdei_model" | "keyboard_lexicon" | "phonetic" | "syllable_rule" | "repetition_rule" | "literal";

export interface ModelCandidate { text: string; score: number; sources: string[]; }
export interface ModelStatus { used: boolean; available: boolean; status: string; backend: string; version: string; piece_count: number; configured?: boolean; partial_used?: boolean; detail?: string; }
export interface ModelProvider { generate(input: string): Promise<{ candidates: ModelCandidate[]; model_status: ModelStatus }>; }
export interface RegistryEntry { source: "registered_person" | "registered_place"; roman: string; khmer: string; }
export type RegistryProvider = () => Iterable<RegistryEntry | readonly [RegistryEntry["source"], string, string]> | Promise<Iterable<RegistryEntry | readonly [RegistryEntry["source"], string, string]>>;
export interface Reason { source: Source; source_rank: number; covered_tokens: number; details: string[]; }
export interface Candidate { rank: number; text: string; score: number; sources: Source[]; reasons?: Reason[]; }
export interface Result { input: string; mode: Mode; model_status: ModelStatus; candidates: Candidate[]; has_more: boolean; }
export interface CandidateOptions { mode?: Mode; maxCandidates?: number; explain?: boolean; }
export type DictionaryInput = Record<string, string | readonly string[]>;
export interface DictionaryStore { entries(keys?: readonly string[]): Promise<Array<readonly [string, string]>>; putMany(entries: ReadonlyArray<readonly [string, string]>, maximum: number): Promise<number>; clear?(): Promise<void>; }
export interface TransliteratorOptions { dictionaryStore?: DictionaryStore; modelProvider?: ModelProvider | null; registry?: RegistryProvider | null; }

export declare class TransliterationInputError extends Error {}
export declare class InMemoryDictionaryStore implements DictionaryStore {
  constructor(initial?: ReadonlyArray<readonly [string, string]>);
  entries(keys?: readonly string[]): Promise<Array<readonly [string, string]>>;
  putMany(entries: ReadonlyArray<readonly [string, string]>, maximum: number): Promise<number>;
  clear(): Promise<void>;
}
export interface IndexedDbDictionaryStoreOptions { databaseName?: string; storeName?: string; }
export declare class IndexedDbDictionaryStore implements DictionaryStore {
  constructor(options?: IndexedDbDictionaryStoreOptions);
  entries(keys?: readonly string[]): Promise<Array<readonly [string, string]>>;
  putMany(entries: ReadonlyArray<readonly [string, string]>, maximum: number): Promise<number>;
  clear(): Promise<void>;
}
export declare class NullModelProvider implements ModelProvider {
  generate(input: string): Promise<{ candidates: ModelCandidate[]; model_status: ModelStatus }>;
}
export declare class Transliterator {
  readonly dictionaryStore: DictionaryStore;
  modelProvider: ModelProvider;
  registry: RegistryProvider | null;
  constructor(options?: TransliteratorOptions);
  register(roman: string, khmer: string): Promise<{ roman: string; khmer: string }>;
  registerMany(mapping: DictionaryInput): Promise<number>;
  candidates(text: string, options?: CandidateOptions): Promise<Result>;
}

export declare function candidates(text: string, options?: CandidateOptions): Promise<Result>;
export declare function normalizeRoman(text: string): string;
export declare function normalizeKhmer(text: string): string;
export declare function canonicalCandidateKey(text: string): string;
export declare function validCandidate(text: string): boolean;
export declare function matchesInput(source: string, output: string): boolean;
export declare function phoneticKey(value: string): string;
export declare function weightedDistance(a: string, b: string): number;
export declare function matchCost(query: string, candidate: string): number | null;
export declare function syllableCandidates(roman: string): Array<readonly [string, number]>;
export declare const BUILTIN_DICTIONARY: Readonly<Record<string, readonly string[]>>;
export declare const VERSION: "0.1.0";
