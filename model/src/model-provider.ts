// Import the WASM-only entry. The default entry also registers WebGPU/WebNN and
// selects the larger JSEP runtime even when the session asks for WASM only.
import * as ort from "onnxruntime-web/wasm";

const PAD = 0;
const BOS = 1;
const EOS = 2;
const UNK = 3;
const SPECIALS = ["<pad>", "<s>", "</s>", "<unk>"];
const MAX_INPUT_CHARS = 249;
const DEFAULT_BEAM = 5;
const DEFAULT_MAX_LENGTH = 200;
const COMPLETE_WIDTH = 32;
const BACKOFF = 0.4;

const PINNED_ASSETS: Record<string, { bytes: number; sha256: string }> = {
  "rerank.json": {
    bytes: 976,
    sha256: "b0068250fba1f60c533e2e383a974c2c34319129d17828068b293b58696e851b",
  },
  "onnx/vocab.json": {
    bytes: 3366,
    sha256: "27dd60aa791eeb7741f160b0ffb7b29795611b8205e6f7e8debba91465f74834",
  },
  "onnx/encoder_kv.int8.onnx": {
    bytes: 5_281_632,
    sha256: "78a84190e2cff005e34b64cc0c8e5cc15420feb456a850f8a70430bfa5ae9658",
  },
  "onnx/decoder_step.int8.onnx": {
    bytes: 2_113_091,
    sha256: "ca791897d8bb30b380bddcc5b0a1a1332d7a38bf44903f556d3fa69547f342d1",
  },
  "lm/wordfull_nowiki_p25.json.gz": {
    bytes: 1_213_177,
    sha256: "6acd33fa23ef4b0c77318d53823212a46cdc87eb21d786603421453886ef4051",
  },
};

// A .bin suffix prevents development/static servers from transparently
// decompressing the pinned gzip before Web Crypto can verify its bytes.
const FETCH_PATHS: Record<string, string> = {
  "lm/wordfull_nowiki_p25.json.gz": "lm/wordfull_nowiki_p25.json.gz.bin",
};

export interface ModelCandidate {
  text: string;
  score: number;
  sources: string[];
}

export interface ModelStatus {
  used: boolean;
  available: boolean;
  status: "used" | "no_candidates" | "unavailable" | "error";
  backend: string;
  version: string;
  piece_count: number;
  detail?: string;
}

export interface ModelResult {
  candidates: ModelCandidate[];
  model_status: ModelStatus;
}

export interface ModelProvider {
  generate(input: string): Promise<ModelResult>;
}

export interface CreateModelProviderOptions {
  /** URL containing rerank.json, onnx/, and lm/. */
  assetBaseUrl: string;
  /** URL containing ort-wasm-simd-threaded.{mjs,wasm}. */
  wasmPaths?: string;
  beamSize?: number;
  maxLength?: number;
  verifyAssets?: boolean;
  useWordLm?: boolean;
  fetch?: typeof globalThis.fetch;
}

interface VocabMeta {
  src_vocab: string[];
  tgt_vocab: string[];
  layers: number;
  heads: number;
  head_dim: number;
}

interface RerankConfig {
  version: string;
  beam: number;
  chunk_max_words: number;
  word_lm: string;
  rerank_weights: { word: number; oov: number };
}

interface WordLmJson {
  format: string;
  version: number;
  total: number;
  unigrams: Record<string, number>;
  bigrams: [string, string, number][];
}

interface RawCandidate {
  text: string;
  score: number;
}

interface RuntimeState {
  config: RerankConfig;
  meta: VocabMeta;
  srcVocab: Vocab;
  tgtVocab: Vocab;
  encoder: ort.InferenceSession;
  decoder: ort.InferenceSession;
  lm?: WordLanguageModel;
}

export class AssetIntegrityError extends Error {
  constructor(readonly asset: string, message: string) {
    super(`${asset}: ${message}`);
    this.name = "AssetIntegrityError";
  }
}

export class Vocab {
  readonly itos: string[];
  private readonly stoi: Map<string, number>;

  constructor(chars: string[]) {
    this.itos = [...SPECIALS, ...chars.filter((char) => !SPECIALS.includes(char))];
    this.stoi = new Map(this.itos.map((char, index) => [char, index]));
  }

  encode(input: string): number[] {
    const chars = Array.from(input).slice(0, MAX_INPUT_CHARS);
    return [...chars.map((char) => this.stoi.get(char) ?? UNK), EOS];
  }

  decode(ids: number[]): string {
    const output: string[] = [];
    for (const id of ids) {
      if (id === EOS) break;
      if (id >= SPECIALS.length && id < this.itos.length) output.push(this.itos[id]);
    }
    return output.join("");
  }
}

/** Published Mini chunking rule: 8 words maximum, and a break after punctuation. */
export function chunkSource(input: string, maxWords = 8): string[] {
  const output: string[] = [];
  let current: string[] = [];
  for (const token of input.split(/\s+/u).filter(Boolean)) {
    current.push(token);
    if (current.length >= maxWords || /[,.;:?!។]$/u.test(token)) {
      output.push(current.join(" "));
      current = [];
    }
  }
  if (current.length) output.push(current.join(" "));
  return output.length ? output : [input];
}

/** Keep the best distinct complete paths while joining independently decoded pieces. */
export function combinePieceCandidates(lists: RawCandidate[][]): RawCandidate[] {
  let beam: RawCandidate[] = [{ text: "", score: 0 }];
  for (const options of lists) {
    const paths = new Map<string, RawCandidate>();
    for (const prefix of beam) {
      for (const option of options) {
        if (!option.text.trim() || !Number.isFinite(option.score)) continue;
        const text = `${prefix.text} ${option.text}`.trim();
        const key = text.normalize("NFC").replace(/\s+/gu, " ");
        const candidate = { text, score: prefix.score + option.score };
        if (!paths.has(key) || candidate.score > paths.get(key)!.score) paths.set(key, candidate);
      }
    }
    beam = [...paths.values()].sort((a, b) => b.score - a.score).slice(0, COMPLETE_WIDTH);
    if (!beam.length) return [];
  }
  return beam;
}

/**
 * Mini's published bigram scoring formula. Tokenization uses the platform Khmer
 * Intl.Segmenter, not Python KhmerCut; callers can disable this reranker when
 * exact raw ONNX parity is more important than approximate browser reranking.
 */
export class WordLanguageModel {
  private readonly bigrams: Map<string, number>;
  private readonly segmenter = new Intl.Segmenter("km", { granularity: "word" });

  constructor(
    private readonly unigrams: Record<string, number>,
    bigrams: [string, string, number][],
    private readonly total: number,
  ) {
    this.bigrams = new Map(bigrams.map(([a, b, count]) => [this.key(a, b), count]));
  }

  static fromJson(value: WordLmJson): WordLanguageModel {
    if (value.format !== "samdei-type-wordlm") throw new Error("unsupported word LM format");
    return new WordLanguageModel(value.unigrams, value.bigrams, value.total);
  }

  tokens(text: string): string[] {
    return [...this.segmenter.segment(text)]
      .map((item) => item.segment)
      .filter((token) => !/^\s+$/u.test(token));
  }

  logprob(text: string): { logprob: number; oov: number } {
    const tokens = ["<s>", ...this.tokens(text), "</s>"];
    const vocabularySize = Object.keys(this.unigrams).length + 1;
    let logprob = 0;
    let oov = 0;
    for (let index = 0; index + 1 < tokens.length; index += 1) {
      const a = tokens[index];
      const b = tokens[index + 1];
      const bigram = this.bigrams.get(this.key(a, b)) ?? 0;
      if (bigram && this.unigrams[a]) {
        logprob += Math.log(bigram / this.unigrams[a]);
      } else {
        const unigram = this.unigrams[b] ?? 0;
        if (!unigram) oov += 1;
        logprob += Math.log(BACKOFF) + Math.log((unigram + 0.1) / (this.total + 0.1 * vocabularySize));
      }
    }
    return { logprob, oov };
  }

  private key(a: string, b: string): string {
    return `${a}\u0000${b}`;
  }
}

function makeInt64(values: number[]): BigInt64Array {
  return BigInt64Array.from(values, BigInt);
}

function repeatBatch(tensor: ort.Tensor, count: number): ort.Tensor {
  const input = tensor.data as Float32Array;
  const rowLength = input.length / tensor.dims[0];
  const output = new Float32Array(rowLength * count);
  for (let index = 0; index < count; index += 1) output.set(input.subarray(0, rowLength), index * rowLength);
  return new ort.Tensor("float32", output, [count, ...tensor.dims.slice(1)]);
}

function sliceBatch(tensor: ort.Tensor, count: number): ort.Tensor {
  const input = tensor.data as Float32Array;
  const rowLength = input.length / tensor.dims[0];
  return new ort.Tensor("float32", input.slice(0, rowLength * count), [count, ...tensor.dims.slice(1)]);
}

function gatherRows(tensor: ort.Tensor, rows: number[]): ort.Tensor {
  const input = tensor.data as Float32Array;
  const rowLength = input.length / tensor.dims[0];
  const output = new Float32Array(rowLength * rows.length);
  rows.forEach((row, index) => output.set(input.subarray(row * rowLength, (row + 1) * rowLength), index * rowLength));
  return new ort.Tensor("float32", output, [rows.length, ...tensor.dims.slice(1)]);
}

async function beamSearch(
  state: RuntimeState,
  input: string,
  beamSize: number,
  maxLength: number,
): Promise<RawCandidate[]> {
  const ids = state.srcVocab.encode(input);
  const encoderOutputs = await state.encoder.run({
    src: new ort.Tensor("int64", makeInt64(ids), [1, ids.length]),
  });
  const encoded = state.encoder.outputNames.map((name) => encoderOutputs[name]);
  const crossKeys = Array.from({ length: state.meta.layers }, (_, index) => repeatBatch(encoded[2 * index], beamSize));
  const crossValues = Array.from({ length: state.meta.layers }, (_, index) => repeatBatch(encoded[2 * index + 1], beamSize));

  let cacheKeys: ort.Tensor[] = Array.from({ length: state.meta.layers }, () =>
    new ort.Tensor("float32", new Float32Array(0), [1, state.meta.heads, 0, state.meta.head_dim]),
  );
  let cacheValues: ort.Tensor[] = Array.from({ length: state.meta.layers }, () =>
    new ort.Tensor("float32", new Float32Array(0), [1, state.meta.heads, 0, state.meta.head_dim]),
  );
  let sequences: number[][] = [[]];
  let scores = [0];
  const finished: { sequence: number[]; score: number; normalized: number }[] = [];
  const steps = Math.min(maxLength, 2 * ids.length + 10);

  for (let position = 0; position < steps; position += 1) {
    const active = sequences.length;
    const feeds: Record<string, ort.Tensor> = {
      tok: new ort.Tensor("int64", makeInt64(sequences.map((sequence) => sequence.at(-1) ?? BOS)), [active]),
      pos: new ort.Tensor("int64", makeInt64([position]), [1]),
    };
    for (let layer = 0; layer < state.meta.layers; layer += 1) {
      feeds[`pk${layer}`] = cacheKeys[layer];
      feeds[`pv${layer}`] = cacheValues[layer];
      feeds[`xk${layer}`] = sliceBatch(crossKeys[layer], active);
      feeds[`xv${layer}`] = sliceBatch(crossValues[layer], active);
    }

    const result = await state.decoder.run(feeds);
    const outputs = state.decoder.outputNames.map((name) => result[name]);
    const logits = outputs[0].data as Float32Array;
    const vocabularySize = outputs[0].dims.at(-1)!;
    const candidates: { parent: number; token: number; score: number; order: number }[] = [];
    let order = 0;
    for (let row = 0; row < active; row += 1) {
      const offset = row * vocabularySize;
      let maximum = -Infinity;
      for (let token = 0; token < vocabularySize; token += 1) maximum = Math.max(maximum, logits[offset + token]);
      let sum = 0;
      for (let token = 0; token < vocabularySize; token += 1) sum += Math.exp(logits[offset + token] - maximum);
      const normalizer = maximum + Math.log(sum);
      for (let token = 0; token < vocabularySize; token += 1) {
        candidates.push({ parent: row, token, score: scores[row] + logits[offset + token] - normalizer, order });
        order += 1;
      }
    }
    candidates.sort((a, b) => b.score - a.score || a.order - b.order);

    const kept: typeof candidates = [];
    for (const candidate of candidates.slice(0, 2 * beamSize)) {
      if (candidate.token === EOS) {
        const sequence = sequences[candidate.parent];
        finished.push({
          sequence,
          score: candidate.score,
          normalized: candidate.score / (sequence.length + 1),
        });
      } else if (kept.length < beamSize) {
        kept.push(candidate);
      }
    }
    if (!kept.length) break;

    const rows = kept.map((candidate) => candidate.parent);
    sequences = kept.map((candidate) => [...sequences[candidate.parent], candidate.token]);
    scores = kept.map((candidate) => candidate.score);
    cacheKeys = Array.from({ length: state.meta.layers }, (_, index) => gatherRows(outputs[1 + index], rows));
    cacheValues = Array.from({ length: state.meta.layers }, (_, index) => gatherRows(outputs[1 + state.meta.layers + index], rows));

    if (finished.length >= beamSize) {
      const rawCutoff = [...finished].sort((a, b) => b.score - a.score)[beamSize - 1].score;
      if (rawCutoff >= Math.max(...scores)) break;
    }
  }

  if (!finished.length && sequences.length) {
    finished.push({ sequence: sequences[0], score: scores[0], normalized: scores[0] });
  }
  return finished
    .sort((a, b) => b.normalized - a.normalized)
    .slice(0, beamSize)
    .map((candidate) => ({ text: state.tgtVocab.decode(candidate.sequence), score: candidate.score }));
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes.slice().buffer);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function decompressGzip(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes.slice().buffer]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function joinUrl(base: string, path: string): string {
  return `${base.replace(/\/+$/u, "")}/${path}`;
}

class BrowserModelProvider implements ModelProvider {
  private initialization?: Promise<RuntimeState>;
  private readonly fetchImpl: typeof globalThis.fetch;
  private readonly beamSize: number;
  private readonly maxLength: number;
  private readonly verifyAssets: boolean;
  private readonly useWordLm: boolean;

  constructor(private readonly options: CreateModelProviderOptions) {
    this.fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.beamSize = options.beamSize ?? DEFAULT_BEAM;
    this.maxLength = options.maxLength ?? DEFAULT_MAX_LENGTH;
    this.verifyAssets = options.verifyAssets ?? true;
    this.useWordLm = options.useWordLm ?? true;
  }

  async generate(input: string): Promise<ModelResult> {
    const status: ModelStatus = {
      used: false,
      available: false,
      status: "unavailable",
      backend: "onnxruntime-web/wasm",
      version: "v4.0",
      piece_count: 0,
    };
    try {
      const state = await (this.initialization ??= this.initialize());
      status.available = true;
      const restoredPunctuation = input.replace(/ +([,.;:?!])/gu, "$1");
      const pieces = chunkSource(restoredPunctuation, state.config.chunk_max_words);
      status.piece_count = pieces.length;
      const memo = new Map<string, RawCandidate[]>();
      for (const piece of new Set(pieces)) {
        const raw = await beamSearch(state, piece, this.beamSize, this.maxLength);
        const reranked = raw.map((candidate) => {
          if (!state.lm) return candidate;
          const word = state.lm.logprob(candidate.text);
          return {
            text: candidate.text,
            score:
              candidate.score +
              state.config.rerank_weights.word * word.logprob -
              state.config.rerank_weights.oov * word.oov,
          };
        });
        memo.set(piece, reranked.sort((a, b) => b.score - a.score));
      }
      const combined = combinePieceCandidates(pieces.map((piece) => memo.get(piece)!));
      const candidates = combined.map((candidate) => ({
        ...candidate,
        sources: state.lm ? ["samdei_model", "word_lm_intl"] : ["samdei_model"],
      }));
      return {
        candidates,
        model_status: {
          ...status,
          used: candidates.length > 0,
          status: candidates.length ? "used" : "no_candidates",
        },
      };
    } catch (error) {
      const unavailable = error instanceof AssetIntegrityError || error instanceof TypeError;
      return {
        candidates: [],
        model_status: {
          ...status,
          status: unavailable ? "unavailable" : "error",
          detail: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
        },
      };
    }
  }

  private async initialize(): Promise<RuntimeState> {
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.proxy = false;
    if (this.options.wasmPaths) ort.env.wasm.wasmPaths = this.options.wasmPaths;

    const [configBytes, vocabBytes, encoderBytes, decoderBytes, lmBytes] = await Promise.all([
      this.load("rerank.json"),
      this.load("onnx/vocab.json"),
      this.load("onnx/encoder_kv.int8.onnx"),
      this.load("onnx/decoder_step.int8.onnx"),
      this.useWordLm ? this.load("lm/wordfull_nowiki_p25.json.gz") : Promise.resolve(undefined),
    ]);
    const decoder = new TextDecoder();
    const config = JSON.parse(decoder.decode(configBytes)) as RerankConfig;
    const meta = JSON.parse(decoder.decode(vocabBytes)) as VocabMeta;
    const sessionOptions: ort.InferenceSession.SessionOptions = {
      executionProviders: ["wasm"],
      graphOptimizationLevel: "all",
      executionMode: "sequential",
    };
    const [encoder, decoderSession] = await Promise.all([
      ort.InferenceSession.create(encoderBytes, sessionOptions),
      ort.InferenceSession.create(decoderBytes, sessionOptions),
    ]);
    let lm: WordLanguageModel | undefined;
    if (lmBytes) {
      const json = JSON.parse(decoder.decode(await decompressGzip(lmBytes))) as WordLmJson;
      lm = WordLanguageModel.fromJson(json);
    }
    return {
      config,
      meta,
      srcVocab: new Vocab(meta.src_vocab),
      tgtVocab: new Vocab(meta.tgt_vocab),
      encoder,
      decoder: decoderSession,
      lm,
    };
  }

  private async load(path: string): Promise<Uint8Array> {
    const response = await this.fetchImpl(joinUrl(this.options.assetBaseUrl, FETCH_PATHS[path] ?? path));
    if (!response.ok) throw new TypeError(`${path}: HTTP ${response.status}`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (this.verifyAssets) {
      const expected = PINNED_ASSETS[path];
      if (!expected) throw new AssetIntegrityError(path, "not in the pinned manifest");
      if (bytes.byteLength !== expected.bytes) {
        throw new AssetIntegrityError(path, `expected ${expected.bytes} bytes, received ${bytes.byteLength}`);
      }
      const actual = await sha256(bytes);
      if (actual !== expected.sha256) throw new AssetIntegrityError(path, `SHA-256 ${actual}`);
    }
    return bytes;
  }
}

export function createModelProvider(options: CreateModelProviderOptions): ModelProvider {
  if (!options.assetBaseUrl) throw new TypeError("assetBaseUrl is required");
  return new BrowserModelProvider(options);
}

export default createModelProvider;

// Deliberately exported only for deterministic unit tests and parity probes.
export const internals = { PAD, BOS, EOS, UNK, MAX_INPUT_CHARS };
