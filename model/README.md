# Samdei Translit browser model

This module runs the pinned Apache-2.0 Samdei Type Mini v4.0 encoder and cached step decoder locally in a browser Worker with `onnxruntime-web`'s WebAssembly CPU backend. Input text is never sent to a server. The only browser requests are static same-origin files: ONNX graphs, vocabulary, word LM, configuration, and ONNX Runtime's WASM module.

## Run

Requirements: Node.js 20+ and a current Chrome-family browser.

```sh
npm install
npm run dev
```

Open the printed local URL and try `bat`, `nh yut bontic`, or `Chan`.

```sh
npm test
npm run build
npm run test:browser
```

`test:browser` launches the locally installed Google Chrome in headless mode, loads the real model and assets through the demo page, and requires a non-empty model result. Set `CHROME_BIN` when Chrome is installed elsewhere.

See `COMPARISON.md` for measured browser/Python candidates, scores, timing, payload size, and the documented KhmerCut parity boundary.

## API

```ts
import { createModelProvider } from "samdei-translit-model";

const model = createModelProvider({
  assetBaseUrl: "/model",
  wasmPaths: "/ort/",
});

const result = await model.generate("nh yut bontic");
```

The provider loads and verifies the pinned files once, runs the encoder once per unique piece, keeps decoder self-attention KV caches across steps, and returns up to 32 complete paths with log scores. Repeated pieces within one request are decoded once. Calls are asynchronous and the included `model.worker.ts` demonstrates the Worker protocol.

For the default Vite demo, `npm run prepare:ort` copies the two required ONNX Runtime WASM files to `public/ort`. Copy the same files to a same-origin static directory in another application and set `wasmPaths` accordingly.

The packaged distribution already contains the complete `dist/model/` and `dist/ort/` trees. Copy them to your application's static assets before loading a provider. With Vite, the tested consumer sets `resolve.conditions` to include `onnxruntime-web-use-extern-wasm`, so the build uses the already-copied static WASM rather than emitting a duplicate. Install together with the core using `npm install samdei-translit samdei-translit-model`.

## Current parity boundary

- Raw ONNX beam search follows Python 0.1.5's stable top-`2k` selection, EOS stopping rule, length-normalized final ordering, and raw log-probability scores.
- Mini's word-bigram formula and weights are ported. Browser token boundaries come from `Intl.Segmenter("km")`; Python uses the Apache-2.0 KhmerCut CRF model. Therefore final word-LM reranking is not claimed to be identical. Set `useWordLm: false` for direct ONNX beam comparison.
- UTN #61 normalization/validity filtering is intentionally left to the higher-level transliteration core. This module reports real model outputs and never inserts a placeholder candidate.
- WASM CPU is the supported baseline. WebGPU is not enabled because the fixed int8 graphs and browser/provider support need a separate compatibility and accuracy pass; the status field reports `onnxruntime-web/wasm` explicitly.

## Assets and privacy

Pinned size and SHA-256 checks run before parsing or session creation. The word LM keeps its gzip bytes but uses the static filename suffix `.gz.bin`, preventing servers from transparently decompressing it before the integrity check. The model payload is about 8.2 MiB compressed/on disk, plus ONNX Runtime's WASM. Host all runtime files yourself if the page must work without any internet connection after initial installation. See `NOTICE`, `THIRD_PARTY_NOTICES.md`, `public/model/NOTICE`, `public/model/LICENSE`, and the upstream runtime notices in `public/ort/`.
