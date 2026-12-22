import { createModelProvider } from "/model-runtime/samdei-translit-model.js";

let provider = null;

self.addEventListener("message", async (event) => {
  const request = event.data;
  try {
    if (request.type === "init") {
      provider = createModelProvider({
        assetBaseUrl: request.assetBaseUrl,
        wasmPaths: request.wasmPaths
      });
      self.postMessage({ id: request.id, ok: true, result: null });
      return;
    }
    if (request.type !== "generate" || provider === null) throw new Error("model worker is not initialized");
    self.postMessage({ id: request.id, ok: true, result: await provider.generate(request.input) });
  } catch (error) {
    self.postMessage({
      id: request.id,
      ok: false,
      error: error instanceof Error ? `${error.name}: ${error.message}` : String(error)
    });
  }
});
