import { Transliterator, type ModelProvider, type Mode } from "samdei-translit";

const isKhmer = new URLSearchParams(location.search).get("lang") === "km";
const strings = isKhmer ? {
  roman: "ស៊ីងខ្មែរ", mode: "របៀបប្រើ", generate: "បង្ហាញជម្រើស",
  privacy: "កម្មវិធីទាញយកម៉ូដែលនៅពេលប្រើលើកដំបូង (ប្រហែល 23 MB)។ អត្ថបទរបស់អ្នកនៅតែលើឧបករណ៍នេះ។",
  ready: "រួចរាល់។", loading: "កំពុងបង្កើតជម្រើស…", model: "ម៉ូដែលដំណើរការលើឧបករណ៍នេះ។",
  fallback: "ប្រើវចនានុក្រម និងក្បួនបម្លែង។", noResults: "រកមិនឃើញជម្រើស។",
  disclaimer: "សាកល្បង។ សូមពិនិត្យឈ្មោះ លេខ និងការសរសេរមុននឹងប្រើ។",
  options: ["ស្វ័យប្រវត្តិ", "សារ", "ឈ្មោះ", "ទីកន្លែង"]
} : {
  roman: "Romanized Khmer", mode: "Mode", generate: "Get suggestions",
  privacy: "The browser downloads the local model on first use (about 23 MB). Your text stays on this device.",
  ready: "Ready.", loading: "Generating suggestions…", model: "Model running on this device.",
  fallback: "Using dictionary and rules.", noResults: "No suggestions found.",
  disclaimer: "Preview. Check names, numbers, and spellings before use.",
  options: ["Auto", "Text", "Name", "Place"]
};

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const form = byId<HTMLFormElement>("convert");
const input = byId<HTMLTextAreaElement>("roman");
const mode = byId<HTMLSelectElement>("mode");
const button = byId<HTMLButtonElement>("generate");
const status = byId<HTMLElement>("status");
const candidates = byId<HTMLOListElement>("candidates");
document.documentElement.lang = isKhmer ? "km" : "en";
byId("roman-label").textContent = strings.roman;
byId("mode-label").textContent = strings.mode;
button.textContent = strings.generate;
byId("privacy").textContent = strings.privacy;
byId("disclaimer").textContent = strings.disclaimer;
status.textContent = strings.ready;
[...mode.options].forEach((option, index) => { option.textContent = strings.options[index]; });

class WorkerProvider implements ModelProvider {
  private worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  private nextId = 0;
  private pending = new Map<number, { resolve: (value: any) => void; reject: (error: Error) => void }>();
  private ready: Promise<unknown>;

  constructor() {
    this.worker.onmessage = ({ data }) => {
      const request = this.pending.get(data.id);
      if (!request) return;
      this.pending.delete(data.id);
      if (data.ok) request.resolve(data.result);
      else request.reject(new Error(data.error));
    };
    this.worker.onerror = () => {
      for (const request of this.pending.values()) request.reject(new Error("Model Worker unavailable"));
      this.pending.clear();
    };
    const assetBaseUrl = new URL("./model/", location.href).href;
    const wasmPaths = new URL("./ort/", location.href).href;
    this.ready = this.request("init", { assetBaseUrl, wasmPaths });
  }

  private request(type: string, body: object): Promise<any> {
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ id, type, ...body });
    });
  }

  async generate(input: string) {
    await this.ready;
    return this.request("generate", { input });
  }
}

let engine: Transliterator | undefined;
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (button.disabled) return;
  button.disabled = true;
  status.textContent = strings.loading;
  candidates.replaceChildren();
  try {
    engine ??= new Transliterator({ modelProvider: new WorkerProvider() });
    const result = await engine.candidates(input.value, { mode: mode.value as Mode, maxCandidates: 5 });
    status.textContent = result.candidates.length ? (result.model_status.used ? strings.model : strings.fallback) : strings.noResults;
    status.dataset.model = result.model_status.status;
    for (const candidate of result.candidates) {
      const item = document.createElement("li");
      const text = document.createElement("span");
      text.className = "khmer";
      text.lang = "km";
      text.textContent = candidate.text;
      const rank = document.createElement("span");
      rank.className = "rank";
      rank.textContent = `#${candidate.rank}`;
      item.append(text, rank);
      item.dataset.sources = candidate.sources.join(",");
      candidates.append(item);
    }
  } catch (error) {
    status.textContent = error instanceof Error ? error.message : strings.noResults;
    status.dataset.model = "error";
  } finally {
    button.disabled = false;
  }
});
