# Samdei Translit for JavaScript and TypeScript

Generate ranked Khmer spellings from Roman-letter input in a browser. The core uses the public Samdei Translit 0.1.5 dictionary and language rules. The optional model package runs the fixed Samdei Type Mini v4.0 model locally through ONNX Runtime Web and WebAssembly.

```sh
npm install samdei-translit samdei-translit-model
```

The 0.1.0 release also provides installable npm tarballs on [GitHub Releases](https://github.com/Samdei-Labs/samdei-translit-js/releases/tag/v0.1.0).

```ts
import { Transliterator } from "samdei-translit";
import { createModelProvider } from "samdei-translit-model";

const engine = new Transliterator({
  modelProvider: createModelProvider({
    assetBaseUrl: "/model/",
    wasmPaths: "/ort/",
  }),
});
const result = await engine.candidates("bat", { explain: true });
console.log(result.candidates.map(({ text }) => text));
```

Serve `dist/model/` and `dist/ort/` from the installed `samdei-translit-model` package as same-origin static files. Use HTTPS or localhost. To avoid blocking the interface during inference, use a Web Worker as in [`site-demo/`](site-demo/). The first model load requires about 23.5 MB of static files; subsequent requests work inside the loaded browser without transmitting input. The core can run independently when the model is omitted.

## Build and test from source

Node.js 20 or newer is required.

```sh
npm --prefix model ci
npm --prefix core test
npm --prefix model test
npm --prefix core run build:integrated
npm --prefix core run test:browser
npm --prefix core run demo:integrated
```

Open `http://127.0.0.1:4173/` and enable the local neural model. For browser and Python comparisons, see [`core/README.md`](core/README.md), [`core/INTEGRATION.md`](core/INTEGRATION.md), and [`RELEASE-VERIFICATION.md`](RELEASE-VERIFICATION.md).

To reproduce the standalone install and static product demo, run `node core/scripts/package-consumer.mjs` after building. The script packs the two modules, installs them in an isolated application, checks TypeScript and builds the demo. With `SAMDEI_INSTALL_SOURCE=github` or `SAMDEI_INSTALL_SOURCE=registry`, it repeats the installation using published packages and verifies that their SHA-512 integrity matches the locally verified tarballs.

## Compatibility and licensing

This is the initial JavaScript 0.1.0 release. Browser output is compared against the Python 0.1.5 package. It uses browser word segmentation for the Mini word LM and a conservative Khmer validation implementation. Candidate order and formatting can differ across environments. Always review important names, spellings, and quantities.

Samdei Translit and the fixed Mini assets are Apache-2.0; see each package's license and notices. ONNX Runtime Web is MIT licensed and its upstream notices accompany the copied runtime WASM and loader. The core also preserves the Python source release's SIL license notice.
