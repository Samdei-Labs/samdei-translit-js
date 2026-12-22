# Compatibility notes for Python 0.1.5

This file records what was verified instead of claiming byte-for-byte parity.

## Verified in the core test suite

| Area | Local browser-core result |
| --- | --- |
| Built-in dictionary | 133 keys and 146 spellings |
| `bat`, no model | First three are `បាត់`, `បាទ`, `បាត` |
| Dictionary sentence | `nh yut bontic` first is `ខ្ញុំយឺតបន្តិច` |
| Name mode | `Chan Sophea` produces ranked full-name alternatives |
| Rule-only unknown word | `kreun` includes `ក្រឺន` and `ក្រឹន` |
| Repetition | `chren2` includes `ច្រើនៗ` |
| Numbers | Sign, order, grouping, decimal value, and digit equivalence are checked |
| Emoji | Grapheme clusters retain their original positions |
| Registration | Batch validation is atomic; entries take priority |
| Person/place registry | `name` and `place` favor their matching ledger |
| Model boundary | Mock results are fused; malformed/number-inconsistent rows are rejected |
| Public cap | Stable prefixes for 1–20 candidates |

`npm test` currently covers these behaviors without calling a server or loading the real model.

## Verified in a real browser

`npm run test:browser` launches local Chrome with background networking disabled. It verifies:

1. Dictionary/rule output is visible while the model is disabled.
2. The sibling Mini v4.0 provider loads same-origin ONNX/WASM assets in a Worker.
3. A real model candidate is fused with dictionary/rule evidence.
4. An IndexedDB entry survives a page reload.
5. The 390×844 view has no horizontal overflow.
6. Nine warm comparison inputs and a personal-dictionary/model mixture work with networking disabled, with no additional requests.

The [integrated comparison](INTEGRATION.md) uses identical inputs, modes and limits on the browser demo and the installed Python 0.1.5 public API.

## Intentional or known differences

- The Python package includes the full SIL Khmer normalizer and UTN #61 checker. This core prototype implements NFC cleanup and a conservative supported-character/structure guard. It accepts the shipped dictionary and common registered spellings, but does not claim complete Khmer normalization parity.
- Python Mini v4.0 reranking uses KhmerCut CRF tokenization. The browser model uses `Intl.Segmenter("km")`, so real-model order and scores may differ. Scores remain request-local ranking values, not probabilities.
- The core does not bundle or auto-enable the model. The distribution must keep the fixed model assets and notices beside the model module and inject its `ModelProvider`.
- Python persistence uses SQLite. Browser persistence uses IndexedDB, with in-memory storage as the default.
- The browser provider is asynchronous, so `candidates()` and registration methods return promises.

No output is hard-coded for a particular input; tests exercise the general dictionary, lattice, distance, storage, filtering, and model-provider paths.
