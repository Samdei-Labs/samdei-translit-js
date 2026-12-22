import { createModelProvider, type ModelProvider } from "samdei-translit-model";

let provider: ModelProvider | undefined;
self.addEventListener("message", async ({ data }) => {
  try {
    if (data.type === "init") {
      provider = createModelProvider({ assetBaseUrl: data.assetBaseUrl, wasmPaths: data.wasmPaths });
      self.postMessage({ id: data.id, ok: true });
    } else if (data.type === "generate" && provider) {
      self.postMessage({ id: data.id, ok: true, result: await provider.generate(data.input) });
    } else throw new Error("Model Worker not initialized");
  } catch (error) {
    self.postMessage({ id: data.id, ok: false, error: error instanceof Error ? error.message : String(error) });
  }
});
