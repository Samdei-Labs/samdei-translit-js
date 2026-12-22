# Product-page demo deployment

The demo is a static client application using the `samdei-translit` and `samdei-translit-model` npm packages. It imports both published packages and initializes Mini in a module Worker on the first conversion. It preserves the existing site's no-cookie and no-analytics policy. Only static model and runtime files are fetched from the site origin.

Build and test the packages from the JavaScript repository, then verify the released npm versions and build the demo from a separate registry installation:

```sh
npm --prefix model ci
npm run build
node core/scripts/package-consumer.mjs
node core/scripts/registry-verify.mjs
SAMDEI_INSTALL_SOURCE=registry node core/scripts/package-consumer.mjs
```

After the Samdei Labs website generator has produced a fresh public-site directory, stage the product-page changes before deployment:

```sh
SAMDEI_PRODUCT_SOURCE=/path/to/fresh/public \
SAMDEI_STATIC_DEMO="$PWD/release-artifacts/npm/site-demo-registry" \
SAMDEI_NPM_RELEASED=1 node core/scripts/stage-product-demo.mjs
```

Copy only `translit/index.html`, `translit/km/index.html`, `translit/demo-embed.css` and `translit/demo/` from the resulting `release-artifacts/product-site-release-preview/` into the website deployment directory. The two page files add a same-origin iframe, a browser demo section, and links to the JavaScript source and packages. The public-site generator should run this staging step again when its output is regenerated.

The demo needs HTTPS (or localhost for testing), correct `.wasm`/`.mjs` MIME types, and same-origin hosting of all model/runtime assets. It works without cross-origin isolation headers using a single WASM thread. Do not remove the bundled licenses and third-party notices. Verify the resulting product pages before deployment, then run `node core/scripts/live-product-smoke.mjs` against the deployed site.
