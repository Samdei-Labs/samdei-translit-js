import {
  IndexedDbDictionaryStore,
  InMemoryDictionaryStore,
  Transliterator
} from "../dist/index.js";

const byId = (id) => document.getElementById(id);
const memoryStore = new InMemoryDictionaryStore();
let activeStore = memoryStore;
let activeModel = null;
let engine = createEngine();
let conversionId = 0;

function createEngine() {
  return new Transliterator({
    dictionaryStore: activeStore,
    modelProvider: activeModel ?? globalThis.samdeiModelProvider ?? null,
    registry: globalThis.samdeiRegistry ?? null
  });
}

class WorkerModelProvider {
  constructor() {
    this.nextId = 1;
    this.pending = new Map();
    this.worker = new Worker(new URL("./model-provider.worker.js", import.meta.url), { type: "module" });
    this.worker.addEventListener("message", (event) => {
      const waiting = this.pending.get(event.data.id);
      if (!waiting) return;
      this.pending.delete(event.data.id);
      if (event.data.ok) waiting.resolve(event.data.result);
      else waiting.reject(new Error(event.data.error));
    });
    this.worker.addEventListener("error", (event) => {
      const error = new Error(event.message || "model Worker failed to load");
      for (const waiting of this.pending.values()) waiting.reject(error);
      this.pending.clear();
    });
    this.ready = this.request("init", {
      assetBaseUrl: new URL("/model-files/model", location.href).href,
      wasmPaths: new URL("/model-files/ort/", location.href).href
    });
  }

  request(type, value) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ id, type, ...value });
    });
  }

  async generate(input) {
    await this.ready;
    return this.request("generate", { input });
  }

  close() {
    this.worker.terminate();
    for (const waiting of this.pending.values()) waiting.reject(new Error("model Worker was closed"));
    this.pending.clear();
  }
}

function showError(error) {
  byId("error").hidden = false;
  byId("error").textContent = error instanceof Error ? error.message : String(error);
}

function clearError() {
  byId("error").hidden = true;
  byId("error").textContent = "";
}

function render(result) {
  const state = result.model_status;
  byId("status").textContent = `Model: ${state.status} · backend ${state.backend} · ${state.piece_count} piece(s) · ${result.candidates.length} result(s)`;
  const list = byId("results");
  list.replaceChildren();
  for (const candidate of result.candidates) {
    const item = document.createElement("li");
    item.className = "result";
    const line = document.createElement("div");
    line.className = "result-line";
    const khmer = document.createElement("span");
    khmer.className = "khmer";
    khmer.textContent = candidate.text;
    const score = document.createElement("span");
    score.className = "score";
    score.textContent = candidate.score.toFixed(6);
    line.append(khmer, score);
    const tags = document.createElement("div");
    tags.className = "tags";
    for (const source of candidate.sources) {
      const tag = document.createElement("span");
      tag.className = "tag";
      tag.textContent = source;
      tags.append(tag);
    }
    item.append(line, tags);
    if (candidate.reasons?.length) {
      const details = document.createElement("details");
      const summary = document.createElement("summary");
      summary.textContent = "Why this candidate";
      const reasons = document.createElement("ul");
      for (const reason of candidate.reasons) {
        const row = document.createElement("li");
        row.textContent = `${reason.source}: ${reason.details.join(", ")} (${reason.covered_tokens} token(s))`;
        reasons.append(row);
      }
      details.append(summary, reasons);
      item.append(details);
    }
    list.append(item);
  }
  if (!result.candidates.length) {
    const empty = document.createElement("li");
    empty.className = "result";
    empty.textContent = "No complete candidate was found.";
    list.append(empty);
  }
  list.dataset.revision = String(conversionId);
}

byId("convert-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const id = ++conversionId;
  clearError();
  try {
    const result = await engine.candidates(byId("input").value, {
      mode: byId("mode").value,
      maxCandidates: Number(byId("maximum").value),
      explain: byId("explain").checked
    });
    if (id === conversionId) render(result);
  } catch (error) {
    if (id === conversionId) showError(error);
  }
});

byId("dictionary-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  clearError();
  try {
    const registered = await engine.register(byId("roman").value, byId("khmer").value);
    byId("dictionary-message").textContent = `Added ${registered.roman} → ${registered.khmer}`;
    byId("roman").value = "";
    byId("khmer").value = "";
  } catch (error) {
    showError(error);
  }
});

byId("storage").addEventListener("change", () => {
  clearError();
  try {
    activeStore = byId("storage").value === "indexeddb"
      ? new IndexedDbDictionaryStore()
      : memoryStore;
    engine = createEngine();
    byId("dictionary-message").textContent = byId("storage").value === "indexeddb"
      ? "Entries will persist in this browser."
      : "Entries stay only in this tab.";
  } catch (error) {
    byId("storage").value = "memory";
    activeStore = memoryStore;
    engine = createEngine();
    showError(error);
  }
});

byId("use-model").addEventListener("change", async () => {
  clearError();
  byId("use-model").disabled = true;
  try {
    if (byId("use-model").checked) {
      activeModel = new WorkerModelProvider();
      await activeModel.ready;
      byId("dictionary-message").textContent = "Mini v4.0 is enabled; its local assets load on the first conversion.";
    } else {
      activeModel?.close?.();
      activeModel = null;
      byId("dictionary-message").textContent = "Mini v4.0 is disabled; dictionary and rules remain available.";
    }
    engine = createEngine();
    byId("convert-form").requestSubmit();
  } catch (error) {
    activeModel?.close?.();
    activeModel = null;
    byId("use-model").checked = false;
    engine = createEngine();
    showError(error);
  } finally {
    byId("use-model").disabled = false;
  }
});

byId("convert-form").requestSubmit();
