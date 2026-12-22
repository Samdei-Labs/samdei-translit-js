import type { ModelResult } from "./model-provider";

const input = document.querySelector<HTMLInputElement>("#input")!;
const runButton = document.querySelector<HTMLButtonElement>("#run")!;
const output = document.querySelector<HTMLPreElement>("#output")!;
const timing = document.querySelector<HTMLElement>("#timing")!;
const examples = document.querySelector<HTMLElement>("#examples")!;

const worker = new Worker(new URL("./model.worker.ts", import.meta.url), { type: "module" });
let nextId = 1;
const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();

worker.onmessage = (event) => {
  const message = event.data as { id: number; ok: boolean; result?: unknown; error?: string };
  const request = pending.get(message.id);
  if (!request) return;
  pending.delete(message.id);
  if (message.ok) request.resolve(message.result);
  else request.reject(new Error(message.error));
};

function request<T>(message: object): Promise<T> {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve: resolve as (value: unknown) => void, reject });
    worker.postMessage({ ...message, id });
  });
}

async function generate(): Promise<void> {
  document.body.dataset.smoke = "pending";
  runButton.disabled = true;
  output.textContent = "Loading Mini v4.0 and decoding locally…";
  const started = performance.now();
  try {
    const result = await request<ModelResult>({ type: "generate", input: input.value });
    const elapsed = performance.now() - started;
    timing.textContent = `${elapsed.toFixed(1)} ms (browser Worker, no input upload)`;
    output.textContent = JSON.stringify(result, null, 2);
    document.body.dataset.smoke = result.model_status.used ? "pass" : "fail";
  } catch (error) {
    output.textContent = error instanceof Error ? error.stack ?? error.message : String(error);
    document.body.dataset.smoke = "fail";
  } finally {
    runButton.disabled = false;
  }
}

for (const value of ["bat", "nh yut bontic", "Chan"]) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = value;
  button.addEventListener("click", () => {
    input.value = value;
    void generate();
  });
  examples.append(button);
}

runButton.addEventListener("click", () => void generate());
const parameters = new URLSearchParams(location.search);
await request({
  type: "init",
  options: { assetBaseUrl: "/model", wasmPaths: "/ort/", useWordLm: !parameters.has("raw") },
});
if (parameters.has("smoke")) void generate();
