# Integrated browser verification

Status: local prototype validated on Apple Silicon with Chrome 159 and the same fixed Mini v4.0 assets as Samdei Translit Python 0.1.5. Browser inference uses ONNX Runtime Web 1.31.1 (single-thread WASM in a Web Worker). The reference is the installed 0.1.5 Python public API (Python 3.13, ONNX Runtime 1.32.0, KhmerCut 0.2.0). Each case uses the same query, mode, and maximum of five candidates.

## Results

- First-place candidate: 9/10 exact string matches.
- Complete returned list, including order: 7/10 exact matches.
- Candidate overlap: 45/47 returned Python strings are also in the browser lists across the ten inputs. The two unmatched strings differ in whitespace around the signed number; the two spellings are present in both lists.
- The `bat` first-place result includes evidence from `dictionary`, `samdei_model`, and `syllable_rule`, with identical final scores to Python for all five candidates.
- `nh yut bontic` restores the Python first-place spelling after dictionary/rule/model fusion, even though the browser model alone puts it second.
- After the first model inference, Chrome networking was disabled. All nine other cases and a personal-dictionary mixture continued working, with zero additional requests. Initial loading used only the local HTTP origin and static asset requests.
- The personal-dictionary example `pp` → `ភ្នំពេញ` combined with `tov phsar` produces `ភ្នំពេញ ទៅ ផ្សារ` with the evidence `user_dictionary`, `dictionary`, `samdei_model`, `syllable_rule`.
- IndexedDB persistence across reload and the 390×844 layout also passed.

| Query | Mode | Browser #1 | Python #1 | Full list | Common | Browser ms | Python ms |
| --- | --- | --- | --- | --- | ---: | ---: | ---: |
| `bat` | auto | បាត់ | បាត់ | Same | 5/5 | 358 | 270.6 |
| `nh yut bontic` | text | ខ្ញុំយឺតបន្តិច | ខ្ញុំយឺតបន្តិច | Same | 5/5 | 57 | 10.8 |
| `Chan` | name | ច័ន្ទ | ច័ន្ទ | Same | 5/5 | 55 | 3.1 |
| `Chan Sophea` | name | ចាន់ សុភា | ចាន់ សុភា | Same | 5/5 | 61 | 8.6 |
| `kreun` | auto | ក្រើន | ក្រើន | Same | 5/5 | 60 | 5.5 |
| `chren2` | text | ច្រើនៗ | ច្រើនៗ | Different | 5/5 | 60 | 4.3 |
| `orkun 😊` | auto | អរគុណ 😊 | អរគុណ 😊 | Different | 5/5 | 62 | 5.8 |
| `bat -12.50 riel` | text | បាត់-12.50រៀល | បាត -12.50 រៀល | Different | 3/5 | 59 | 9.2 |
| `pp tov phsar` | place | ភ្នំពេញ ទៅផ្សារ | ភ្នំពេញ ទៅផ្សារ | Same | 2/2 | 62 | 6.2 |
| `sousdey` | auto | សួស្តី | សួស្តី | Same | 5/5 | 59 | 5.3 |

Times are one measurement from the real browser demo and installed Python API. `bat` includes cold model load and both browser/Python initialization. The browser duration includes Playwright UI submission and polling, while Python measures the API call. These are not directly comparable microbenchmarks.

## Candidate-by-candidate rankings and final scores

The final score is the public candidate-fusion score, separate from the Mini model's raw log score.

### `bat` (auto)

| Rank | Browser candidate | Score | Python candidate | Score |
| ---: | --- | ---: | --- | ---: |
| 1 | បាត់ | 0.613636 | បាត់ | 0.613636 |
| 2 | បាទ | 0.562500 | បាទ | 0.562500 |
| 3 | បាត | 0.519231 | បាត | 0.519231 |
| 4 | បទ | 0.482143 | បទ | 0.482143 |
| 5 | បាច់ | 0.300000 | បាច់ | 0.300000 |

### `nh yut bontic` (text)

| Rank | Browser candidate | Score | Python candidate | Score |
| ---: | --- | ---: | --- | ---: |
| 1 | ខ្ញុំយឺតបន្តិច | 0.575758 | ខ្ញុំយឺតបន្តិច | 0.613636 |
| 2 | ខ្ញុំយុតបន្តិច | 0.561616 | ខ្ញុំយុតបន្តិច | 0.523737 |
| 3 | ខ្ញុំយូតបន្តិច | 0.442659 | ខ្ញុំយូតបន្តិច | 0.442659 |
| 4 | ខ្ញុំយត់បន្តិច | 0.384615 | ខ្ញុំយត់បន្តិច | 0.384615 |
| 5 | ញយឺតបន្តិច | 0.188515 | ញយឺតបន្តិច | 0.188515 |

### `Chan` (name)

| Rank | Browser candidate | Score | Python candidate | Score |
| ---: | --- | ---: | --- | ---: |
| 1 | ច័ន្ទ | 0.471212 | ច័ន្ទ | 0.471212 |
| 2 | ចាន់ | 0.466883 | ចាន់ | 0.466883 |
| 3 | ចាន | 0.438462 | ចាន | 0.438462 |
| 4 | ឈាន | 0.261538 | ឈាន | 0.261538 |
| 5 | ចន្ទ | 0.226667 | ចន្ទ | 0.226667 |

### `Chan Sophea` (name)

| Rank | Browser candidate | Score | Python candidate | Score |
| ---: | --- | ---: | --- | ---: |
| 1 | ចាន់ សុភា | 0.345455 | ចាន់ សុភា | 0.345455 |
| 2 | ចាន់ សោភា | 0.316667 | ចាន់ សោភា | 0.316667 |
| 3 | ច័ន្ទសភា | 0.309091 | ច័ន្ទសភា | 0.309091 |
| 4 | ចន សុភា | 0.303703 | ចន សុភា | 0.303703 |
| 5 | ចាន សុភា | 0.296429 | ចាន សុភា | 0.296429 |

### `kreun` (auto)

| Rank | Browser candidate | Score | Python candidate | Score |
| ---: | --- | ---: | --- | ---: |
| 1 | ក្រើន | 0.428828 | ក្រើន | 0.428828 |
| 2 | ក្រិន | 0.375000 | ក្រិន | 0.375000 |
| 3 | គ្រឿន | 0.363199 | គ្រឿន | 0.363199 |
| 4 | ក្រឿន | 0.323437 | ក្រឿន | 0.323437 |
| 5 | គ្រិន | 0.321429 | គ្រិន | 0.321429 |

### `chren2` (text)

| Rank | Browser candidate | Score | Python candidate | Score |
| ---: | --- | ---: | --- | ---: |
| 1 | ច្រើនៗ | 0.659091 | ច្រើនៗ | 0.659091 |
| 2 | ច្រើនៗៗ | 0.416667 | ច្រើនៗ។ | 0.416667 |
| 3 | ច្រើនៗ។ | 0.384615 | ច្រើនៗ៖ | 0.384615 |
| 4 | ច្រើនៗ៖ | 0.357143 | ច្រើនៗៗ | 0.357143 |
| 5 | ច្រេនៗ | 0.112879 | ច្រេនៗ | 0.112879 |

### `orkun 😊` (auto)

| Rank | Browser candidate | Score | Python candidate | Score |
| ---: | --- | ---: | --- | ---: |
| 1 | អរគុណ 😊 | 0.590909 | អរគុណ 😊 | 0.590909 |
| 2 | ឲ្យគុណ 😊 | 0.375000 | ឲ្យគុណ 😊 | 0.375000 |
| 3 | អរគុណ៖ 😊 | 0.346154 | ប្រគុណ 😊 | 0.346154 |
| 4 | ប្រគុណ 😊 | 0.321429 | អរគុណ៖ 😊 | 0.321429 |
| 5 | អុរកុន 😊 | 0.068182 | អុរកុន 😊 | 0.068182 |

### `bat -12.50 riel` (text)

| Rank | Browser candidate | Score | Python candidate | Score |
| ---: | --- | ---: | --- | ---: |
| 1 | បាត់-12.50រៀល | 0.573351 | បាត -12.50 រៀល | 0.563986 |
| 2 | បាត-12.50រៀល | 0.526107 | បាត់ -12.50 រៀល | 0.535472 |
| 3 | បាទ-១២.៥០រៀល | 0.209921 | បាទ-១២.៥០រៀល | 0.209921 |
| 4 | បទ-១២.៥០រៀល | 0.180208 | បទ-១២.៥០រៀល | 0.180208 |
| 5 | បត-១២.៥០រៀល | 0.095833 | បត-១២.៥០រៀល | 0.095833 |

### `pp tov phsar` (place)

| Rank | Browser candidate | Score | Python candidate | Score |
| ---: | --- | ---: | --- | ---: |
| 1 | ភ្នំពេញ ទៅផ្សារ | 0.309091 | ភ្នំពេញ ទៅផ្សារ | 0.309091 |
| 2 | ភ្នំពេញ៖ ទៅផ្សារ | 0.283333 | ភ្នំពេញ៖ ទៅផ្សារ | 0.283333 |

### `sousdey` (auto)

| Rank | Browser candidate | Score | Python candidate | Score |
| ---: | --- | ---: | --- | ---: |
| 1 | សួស្តី | 0.409091 | សួស្តី | 0.409091 |
| 2 | សោះដី | 0.409091 | សោះដី | 0.409091 |
| 3 | សូស្តី | 0.346154 | សូស្តី | 0.346154 |
| 4 | សោះដៃ | 0.062500 | សោះដៃ | 0.062500 |
| 5 | សោះទី | 0.057692 | សោះទី | 0.057692 |

## Differences and release readiness

The core originally used locale-aware sorting in the lattice/rule ranking, whereas Python uses Unicode string order. That difference changed tie-breaking for `Chan Sophea`. Direct comparison followed by a Python-style coverage tuple comparison fixes the ordering for that case. Final scores are formatted to six decimal places.

The remaining observed differences are chiefly model ranking and formatting. `chren2` and `orkun 😊` keep the same candidate sets with different positions for alternatives. `bat -12.50 riel` preserves the sign and decimal value in every result, but the first two spellings swap and the browser Mini emits different whitespace. The browser model's `Intl.Segmenter` word-LM boundaries differ from Python KhmerCut CRF, and native/WASM quantized kernels can also affect close hypotheses. Full SIL/UTN #61 normalization parity remains unverified.

Local package checks completed: core 8 unit tests, model 7 unit tests, both builds, strict TypeScript declaration checks, integrated real-Chrome offline smoke and Python comparison, and `npm pack --dry-run` for both private package manifests. The model package retains generated declarations, model license/NOTICE, and the version-matched ONNX Runtime MIT license and third-party notices. The dry run reports roughly 26 KB of compressed core and 10.9 MB of compressed model package (about 23.9 MB unpacked).

This was the initial ten-case prototype verification. The JavaScript 0.1.0 release subsequently expanded the Python corpus to 60 cases, tested Firefox and native Safari in addition to Chrome and WebKit, and verified installation into a separate consumer using the tarballs. See the source repository's `RELEASE-VERIFICATION.md` for those results. Mobile Safari and first-load memory on lower-end devices remain outside this test set. The browser has to load the static assets once before the offline phase.

## Reproduce locally

From `core/`:

```sh
npm --prefix ../model ci
npm test
SAMDEI_PYTHON=/path/to/python-with-samdei-translit-0.1.5 npm run test:browser
npm run demo:integrated
```

Open `http://127.0.0.1:4173` and enable **Use local neural model**. The comparison script prints the browser/Python ranks, scores, evidence, and offline verification as JSON.
