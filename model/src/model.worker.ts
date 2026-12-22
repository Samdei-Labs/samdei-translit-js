/// <reference lib="webworker" />
import { createModelProvider, type CreateModelProviderOptions, type ModelProvider } from "./model-provider";

type Request =
  | { id: number; type: "init"; options: CreateModelProviderOptions }
  | { id: number; type: "generate"; input: string };

let provider: ModelProvider | undefined;

self.onmessage = async (event: MessageEvent<Request>) => {
  const request = event.data;
  try {
    if (request.type === "init") {
      provider = createModelProvider(request.options);
      self.postMessage({ id: request.id, ok: true });
      return;
    }
    if (!provider) throw new Error("worker is not initialized");
    self.postMessage({ id: request.id, ok: true, result: await provider.generate(request.input) });
  } catch (error) {
    self.postMessage({
      id: request.id,
      ok: false,
      error: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
    });
  }
};
