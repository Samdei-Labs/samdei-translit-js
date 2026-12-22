# Browser/Python comparison

Measured locally on 2026-12-22 on Apple Silicon with Google Chrome 159.0.8154.113. Browser inference used `onnxruntime-web` 1.31.1, its WASM CPU backend, one thread, a Web Worker, beam 5, and the fixed Mini v4.0 graphs. The reference was installed Samdei Translit 0.1.5 with Python 3.13, ONNX Runtime 1.32.0, NumPy 2.5.5, and KhmerCut 0.2.0.

These are point measurements, not a performance guarantee. Cold browser time includes fetching, SHA-256 verification, WASM/ONNX session creation, gzip decompression, and parsing the word LM.

| Input | Browser final top 3 (score) | Python 0.1.5 final top 3 (score) | Browser time | Python time |
| --- | --- | --- | --- | --- |
| `bat` | `បាត់` -5.1885; `បាទ` -6.1765; `បាត` -6.4883 | `បាត់` -5.1691; `បាទ` -6.2689; `បាត` -6.4813 | 312.1 ms cold | 23.0 ms warm |
| `nh yut bontic` | `ខ្ញុំយុតបន្តិច` -13.0891; `ខ្ញុំយឺតបន្តិច` -13.1840; `ខ្ញុំយត់បន្តិច` -13.2037 | `ខ្ញុំយឺតបន្តិច` -9.5278; `ខ្ញុំយុតបន្តិច` -11.9791; `ខ្ញុំយត់បន្តិច` -14.5925 | 27.5 ms warm | 5.2 ms warm |
| `Chan` | `ច័ន្ទ` -5.9890; `ចាន` -6.1537; `ចាន់` -7.0714 | `ច័ន្ទ` -5.9917; `ចាន` -6.1792; `ចាន់` -7.0149 | 15.8 ms warm | 1.8 ms warm |

All three browser runs returned real model candidates. `bat` and `Chan` have the same final five candidates in the same order as Python. `nh yut bontic` has the same final five-candidate set, but ranks the first two differently.

## Raw ONNX beam parity

With the word LM disabled, browser and Python produced the same five decoded strings for all three inputs. `bat` and `Chan` also had the same order. For `nh yut bontic`, both ranked `ខ្ញុំយុតបន្តិច` first, but the close second/third raw hypotheses were swapped. Browser raw scores for the first three were -2.4904, -2.5853, and -2.6049; Python's were -2.4619, -2.6272, and -2.6419. Native ONNX Runtime and browser WASM use different kernels and floating-point reduction paths, so exact accumulated log scores and near-tie beam order are not stable across providers or ONNX Runtime versions.

## Word LM boundary

The bigram counts, backoff formula, OOV penalty, and rerank weights match Python. The browser uses `Intl.Segmenter("km")`; Python uses KhmerCut's CRF model. That tokenizer difference explains the larger score and rank difference for `nh yut bontic`. It is disclosed in candidate `sources` as `word_lm_intl`.

An exact KhmerCut browser path was investigated with the MIT-licensed `web-crfsuite` runtime. It was not shipped: the KhmerCut repository and PyPI wheel declare Apache-2.0, but the public repository/wheel inspected here did not include a license file explicitly covering redistribution of the 17.7 MB CRF model. No unverified model asset or placeholder score remains in this prototype. Exact KhmerCut parity should follow only after the asset owner confirms the model's redistribution terms.

## Payload and privacy

- Mini model/config/LM/license assets: 8,624,663 bytes (about 8.2 MiB).
- ONNX Runtime WASM module and loader: 14,873,590 bytes (about 14.2 MiB).
- Total same-origin runtime files before application JavaScript: 23,498,253 bytes (about 22.4 MiB).
- Browser requests observed by the smoke test are local, same-origin static asset requests. Roman input is passed only to the local Worker and is never placed in a URL or sent to a service.
- `npm audit` reports zero known vulnerabilities for the final lockfile. The development server binds to `127.0.0.1` in the browser test.

Python initialized the complete decoder in about 74 ms in this run. Its installed KhmerCut dependency separately contains the 17.7 MB uncompressed CRF model; that file is not part of the 8.2 MiB Mini asset total and is not included in this browser prototype.
