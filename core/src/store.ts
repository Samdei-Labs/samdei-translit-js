// @ts-nocheck -- JS-compatible TypeScript runtime; the checked API is in types.ts/index.d.ts.
import { TransliterationInputError } from "./errors.js";

const pairId = (roman, khmer) => `${roman}\u0000${khmer}`;

export class InMemoryDictionaryStore {
  constructor(initial = []) {
    this._entries = [];
    const seen = new Set();
    for (const [roman, khmer] of initial) {
      const id = pairId(roman, khmer);
      if (!seen.has(id)) this._entries.push([roman, khmer]);
      seen.add(id);
    }
  }

  async entries(keys) {
    const wanted = keys == null ? null : new Set(keys);
    return this._entries.filter(([roman]) => wanted == null || wanted.has(roman)).map((pair) => [...pair]);
  }

  async putMany(entries, maximum) {
    const merged = this._entries.map((pair) => [...pair]);
    const seen = new Set(merged.map(([roman, khmer]) => pairId(roman, khmer)));
    let added = 0;
    for (const [roman, khmer] of entries) {
      const id = pairId(roman, khmer);
      if (seen.has(id)) continue;
      seen.add(id);
      merged.push([roman, khmer]);
      added += 1;
    }
    if (merged.length > maximum) throw new TransliterationInputError("user dictionary is full");
    this._entries = merged;
    return added;
  }

  async clear() {
    this._entries = [];
  }
}

export class IndexedDbDictionaryStore {
  constructor({ databaseName = "samdei-translit", storeName = "user-words" } = {}) {
    if (typeof indexedDB === "undefined") {
      throw new TransliterationInputError("IndexedDB is unavailable; use InMemoryDictionaryStore instead");
    }
    this.databaseName = databaseName;
    this.storeName = storeName;
    this._database = null;
  }

  async _open() {
    if (this._database) return this._database;
    this._database = await new Promise((resolve, reject) => {
      const request = indexedDB.open(this.databaseName, 1);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(this.storeName)) {
          const store = database.createObjectStore(this.storeName, { keyPath: "id" });
          store.createIndex("roman", "roman", { unique: false });
        }
      };
      request.onerror = () => reject(request.error ?? new Error("unable to open IndexedDB"));
      request.onsuccess = () => resolve(request.result);
    });
    return this._database;
  }

  async entries(keys) {
    const database = await this._open();
    const rows = await new Promise((resolve, reject) => {
      const transaction = database.transaction(this.storeName, "readonly");
      const request = transaction.objectStore(this.storeName).getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error("unable to read IndexedDB"));
    });
    const wanted = keys == null ? null : new Set(keys);
    return rows.filter((row) => wanted == null || wanted.has(row.roman)).map((row) => [row.roman, row.khmer]);
  }

  async putMany(entries, maximum) {
    const database = await this._open();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(this.storeName, "readwrite");
      const store = transaction.objectStore(this.storeName);
      const request = store.getAllKeys();
      let added = 0;
      let capacityError = null;
      request.onerror = () => reject(request.error ?? new Error("unable to inspect IndexedDB"));
      request.onsuccess = () => {
        const existing = new Set(request.result);
        const pending = [];
        for (const [roman, khmer] of entries) {
          const id = pairId(roman, khmer);
          if (existing.has(id)) continue;
          existing.add(id);
          pending.push({ id, roman, khmer });
        }
        if (existing.size > maximum) {
          capacityError = new TransliterationInputError("user dictionary is full");
          transaction.abort();
          return;
        }
        added = pending.length;
        for (const row of pending) store.add(row);
      };
      transaction.oncomplete = () => resolve(added);
      transaction.onabort = () => reject(capacityError ?? transaction.error ?? new Error("IndexedDB transaction aborted"));
      transaction.onerror = () => reject(transaction.error ?? new Error("unable to write IndexedDB"));
    });
  }

  async clear() {
    const database = await this._open();
    await new Promise((resolve, reject) => {
      const transaction = database.transaction(this.storeName, "readwrite");
      transaction.objectStore(this.storeName).clear();
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error("unable to clear IndexedDB"));
    });
  }
}
