import { defineConfig } from "vite";
import { readFile } from "node:fs/promises";

const ortModule = new URL("./public/ort/ort-wasm-simd-threaded.mjs", import.meta.url);

export default defineConfig({
  plugins: [
    {
      name: "serve-ort-wasm-module",
      configureServer(server) {
        // Dynamic import adds ?import. Vite intentionally rejects importing a
        // public/ file, so serve this unmodified Emscripten runtime first.
        server.middlewares.use(async (request, response, next) => {
          if (request.url?.startsWith("/ort/ort-wasm-simd-threaded.mjs")) {
            response.setHeader("Content-Type", "text/javascript; charset=utf-8");
            response.end(await readFile(ortModule));
            return;
          }
          next();
        });
      },
    },
  ],
  build: {
    target: "es2022",
    lib: {
      entry: "src/index.ts",
      formats: ["es"],
      fileName: "samdei-translit-model",
    },
    rollupOptions: {
      external: ["onnxruntime-web", "onnxruntime-web/wasm"],
    },
  },
  server: {
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
    },
  },
});
