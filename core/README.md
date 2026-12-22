# Samdei Translit for JavaScript

An offline-first TypeScript candidate library based on the public Samdei Translit 0.1.5 source. It converts Khmer written with Roman letters into ranked Khmer spellings without uploading input to a server.

This initial JavaScript release uses the 133-key/146-spelling curated dictionary plus phonetic and finite-state syllable rules. A compatible Mini v4.0 `ModelProvider` can be injected; the included development demo connects to the sibling `../model` project and runs inference in a Web Worker.

The package names are `samdei-translit` (core) and `samdei-translit-model` (optional neural model). Both use JavaScript version 0.1.0 and were compared against Python 0.1.5.

```sh
npm install samdei-translit samdei-translit-model
```

From a local release checkout, the same packages can be installed using their generated `.tgz` files.

## What works

- `auto`, `text`, `name`, and `place` modes.
- 1–20 candidates (`5` by default), stable deduplication and ranked evidence.
- Personal dictionary registration in memory or IndexedDB (opt-in browser persistence).
- Separate authorized person/place registry callback.
- Pronunciation keys, weighted Damerau–Levenshtein matching, Khmer syllable transitions, multi-token lattice, repetition rule, and source fusion.
- Signed numbers, grouped/decimal numbers, punctuation, and original emoji positions.
- Input limits: 160 code points, 24 tokens including emoji, 40 characters per token.
- Model output revalidation before it can enter the result list.
- A mobile-friendly blue/white demo that shows evidence and model status.

There are no runtime dependencies in `core`. Source implementations are JS-compatible `.ts` modules so the local build only copies them to `.js`; the checked public TypeScript contract lives in `src/types.ts` and `src/index.d.ts`.

## Run locally

Node.js 20 or newer is required.

```sh
npm test
npm run demo
```

Open `http://127.0.0.1:4173`. The demo initially shows `Model: disabled` and still generates dictionary/rule candidates. If the sibling `../model` project and its built files are present, select **Use local neural model** to load fixed local assets in a Worker. The linked model name identifies the [pinned Samdei Type Mini v4.0 release](https://huggingface.co/samdei/samdei-type-mini/tree/26b97d4d30f8490926726cf1b70e821245a2655e). No input is sent to a server; browser requests are only for same-origin static JS, WASM, ONNX, vocabulary, configuration, and word-LM files.

To build both modules and open the integrated demo from a clean checkout:

```sh
npm --prefix ../model ci
npm run demo:integrated
```

The full browser check uses a locally installed Chrome and the sibling model project's development dependency:

```sh
npm run test:browser
```

It builds both modules and checks the 390×844 layout, real Mini v4.0 fusion, ten representative inputs, personal-dictionary/model fusion, and IndexedDB persistence across reload. After the first model inference, it disables networking for all remaining conversions and requires zero requests. To include the exact Python 0.1.5 candidate comparison, set `SAMDEI_PYTHON` to an interpreter with the pinned package installed:

```sh
SAMDEI_PYTHON=/path/to/python npm run test:browser
```

See [INTEGRATION.md](INTEGRATION.md) for the measured comparison and release-readiness assessment.

## TypeScript API

```ts
import {
  IndexedDbDictionaryStore,
  Transliterator,
  type ModelProvider,
} from "samdei-translit";

const modelProvider: ModelProvider | null = null; // inject the browser model when available
const engine = new Transliterator({
  dictionaryStore: new IndexedDbDictionaryStore({ databaseName: "my-app-translit" }),
  modelProvider,
  registry: async () => [
    { source: "registered_person", roman: "Dara", khmer: "ដារ៉ា" },
    { source: "registered_place", roman: "Dara", khmer: "តារា" },
  ],
});

await engine.register("pp", "ភ្នំពេញ");
const result = await engine.candidates("pp tov phsar 😊", {
  mode: "place",
  maxCandidates: 5,
  explain: true,
});
```

The injection boundary is:

```ts
export interface ModelProvider {
  generate(input: string): Promise<{
    candidates: Array<{ text: string; score: number; sources: string[] }>;
    model_status: {
      used: boolean;
      available: boolean;
      status: string;
      backend: string;
      version: string;
      piece_count: number;
      detail?: string;
    };
  }>;
}
```

With no provider, `model_status.status` is `disabled`; dictionary/rule generation remains live. Invalid or inconsistent model strings are filtered by the core.

To enable Mini in a browser application, import the model provider from the separate package:

```ts
import { Transliterator } from "samdei-translit";
import { createModelProvider } from "samdei-translit-model";

const engine = new Transliterator({
  modelProvider: createModelProvider({
    assetBaseUrl: new URL("./model/", document.baseURI).href,
    wasmPaths: new URL("./ort/", document.baseURI).href,
  }),
});
const result = await engine.candidates("bat", { explain: true });
```

Copy `dist/model/` and `dist/ort/` from the installed `samdei-translit-model` package to your application's static files. Use HTTPS or localhost so model SHA-256 verification is available. For a responsive interface, create the provider in a module Web Worker and inject a client implementing the same async interface. The `../site-demo/` source and `scripts/package-consumer.mjs` are a tested consumer example using only the installed npm packages.

## Storage and privacy

`InMemoryDictionaryStore` is the default and does not persist. `IndexedDbDictionaryStore` persists plain Roman/Khmer pairs only after the caller explicitly selects it. Each store is limited to 2,000 pairs. The library contains no contacts, personal records, secrets, telemetry, or network client.

Applications should explain browser storage to users and provide a way to clear it. The model's first use fetches only files hosted by the same application. Hosting those files locally makes the application usable without an external service.

## Python 0.1.5 compatibility boundary

See [COMPATIBILITY.md](COMPATIBILITY.md). The public dictionary, rule tables, phonetic distance, lattice policy, ranking weights, modes, candidate cap, and safety limits were ported. Browser output can still differ because this prototype uses a conservative JavaScript Khmer structural check instead of the complete SIL/UTN #61 normalizer, and the browser model word-LM uses `Intl.Segmenter("km")` rather than Python KhmerCut's CRF model.

## Licensing

The ported Samdei Translit code and curated dictionary are Apache-2.0. The source release uses the expression `Apache-2.0 AND MIT` because its full normalization path includes SIL Global code; the original `LICENSE`, `LICENSE-SIL.txt`, and `NOTICE` are retained here. The fixed Mini v4.0 assets and their notices remain in the sibling model module. ONNX Runtime Web retains its MIT license. Do not remove the model `LICENSE`, model `NOTICE`, or third-party notices when assembling a distribution.
