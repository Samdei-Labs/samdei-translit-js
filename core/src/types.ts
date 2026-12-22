export type Mode = "auto" | "text" | "name" | "place";
export type Source =
  | "user_dictionary"
  | "registered_person"
  | "registered_place"
  | "dictionary"
  | "samdei_model"
  | "keyboard_lexicon"
  | "phonetic"
  | "syllable_rule"
  | "repetition_rule"
  | "literal";

export interface ModelCandidate {
  text: string;
  score: number;
  sources: string[];
}

export interface ModelStatus {
  used: boolean;
  available: boolean;
  status: string;
  backend: string;
  version: string;
  piece_count: number;
  configured?: boolean;
  partial_used?: boolean;
  detail?: string;
}

export interface ModelProvider {
  generate(input: string): Promise<{
    candidates: ModelCandidate[];
    model_status: ModelStatus;
  }>;
}

export interface RegistryEntry {
  source: "registered_person" | "registered_place";
  roman: string;
  khmer: string;
}

export type RegistryProvider = () =>
  | Iterable<RegistryEntry | readonly [RegistryEntry["source"], string, string]>
  | Promise<Iterable<RegistryEntry | readonly [RegistryEntry["source"], string, string]>>;

export interface Reason {
  source: Source;
  source_rank: number;
  covered_tokens: number;
  details: string[];
}

export interface Candidate {
  rank: number;
  text: string;
  score: number;
  sources: Source[];
  reasons?: Reason[];
}

export interface Result {
  input: string;
  mode: Mode;
  model_status: ModelStatus;
  candidates: Candidate[];
  has_more: boolean;
}

export interface CandidateOptions {
  mode?: Mode;
  maxCandidates?: number;
  explain?: boolean;
}

export type DictionaryInput = Record<string, string | readonly string[]>;

export interface DictionaryStore {
  entries(keys?: readonly string[]): Promise<Array<readonly [string, string]>>;
  putMany(entries: ReadonlyArray<readonly [string, string]>, maximum: number): Promise<number>;
  clear?(): Promise<void>;
}

export interface TransliteratorOptions {
  dictionaryStore?: DictionaryStore;
  modelProvider?: ModelProvider | null;
  registry?: RegistryProvider | null;
}
