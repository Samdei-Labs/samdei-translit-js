# JavaScript 0.1.0 release verification

The following were measured on Apple Silicon on 2026-12-22 using the fixed Apache-2.0 Mini v4.0 model, ONNX Runtime Web 1.31.1 CPU WASM, and the core's dictionary and rules.

| Browser | Integrated local inference |
| --- | --- |
| Chrome 159.0.8154.113 | 60 cases; warm inference with networking disabled; no unexpected requests |
| Firefox 162.0.1 | 10 cases; warm offline inference; no unexpected requests |
| WebKit 27.2 | 10 cases; warm offline inference; no unexpected requests |
| Safari 27.0.1 | Actual native Safari UI verified with `bat`, `nh yut bontic 😊`, and `Chan Sophea`; model status `used` and fused model evidence displayed |

## Python compatibility

Chrome was compared against the installed Python 0.1.5 public API using 60 cases including short messages, places, names, emoji, long model pieces, numbers, and repetition. 53/60 exact first strings matched; 57/60 canonical first spellings matched; 37/60 exact ordered lists matched; 280/297 Python candidate strings also occurred in Chrome's lists. These are agreement measurements on a small representative fixture, not ground-truth transliteration accuracy.

All 294 returned browser candidates passed the Python UTN #61 validity check. The Python copy guard found no inconsistencies in the 279 candidates whose input was accepted by its plain Roman normalizer. The remaining 15 candidates contained emoji or literal segments and were checked separately by the browser's emoji retention tests. Differences remain in model ranking, candidate whitespace and the handling of close alternative name spellings. Python's KhmerCut CRF segmentation is not distributed here because the model's redistribution terms were not confirmed; the browser word LM uses `Intl.Segmenter` instead.

The Firefox ten-case comparison returned 9/10 exact first strings, 8/10 exact ordered lists, and 46/47 overlapping Python strings. WebKit had 9/10 first-string and 8/10 ordered-list agreement on the same cases. The test suite verifies a candidate with dictionary, model and syllable-rule sources, a personal-dictionary/model mixture, IndexedDB persistence, a 390×844 viewport, and post-load offline operation.

## Distribution checks

- Core unit tests: 8. Model unit tests: 7. Type declarations and both builds checked.
- The packages were packed as local npm tarballs and installed into an isolated consumer. Its TypeScript check and production Vite build passed, using the installed package imports and copied static model/runtime assets.
- The product-page demo is a static bilingual embed using those installed packages. Both English and Khmer versions passed real-model inference, zero external requests, and warm offline inference in Chrome 159, Firefox 162 and WebKit 27.2, under a static HTTP server without cross-origin isolation headers. The model and runtime notices are retained and the model loads when the visitor requests suggestions.
- The final dependency audit reported zero known vulnerabilities.
- The public GitHub release tarballs were installed into a second clean consumer from their download URLs. Both SHA-512 integrity values matched the locally verified tarballs and the production build passed.
- Registry publication completed for `samdei-translit@0.1.0` and `samdei-translit-model@0.1.0`; both `latest` tags point to 0.1.0. The public npm metadata and a third clean npm consumer matched the locally verified SHA-512 tarball integrity. TypeScript, production Vite build, and embedded real-model/offline browser tests passed in Chrome 159, Firefox 162 and WebKit 27.2 for both languages. All generated demo files were identical to the local and GitHub-release builds.
- After the site's deployment succeeded, the published English and Khmer product pages were tested in Chrome 159. Both displayed the same three-source first candidate for `bat` and continued generating `nh yut bontic` while the browser's networking was disabled. Zero unexpected requests were made.
- The final site deployment also served the npm install links on both product pages. One repeated cold-load smoke attempt reached its 120-second timeout, so each deployed language page was retried separately with static-request diagnostics. Both reruns completed with real model evidence and a successful offline conversion. Direct public asset checks served the 14,848,852-byte WASM in about 18.5 seconds and the 5,281,632-byte encoder in about 5 seconds in this network environment; initial load time depends on the connection.

See the JSON-generating comparison scripts under `core/scripts/` for reproduction and the pinned checksums in `model/src/model-provider.ts` for the model integrity checks.
