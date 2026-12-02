export class MemoryLedger {
  data = new Map();
  async get(k) {
    return structuredClone(this.data.get(k) ?? null);
  }
  async setJSON(k, v, options = {}) {
    if (options.onlyIfNew && this.data.has(k)) throw Error("PRECONDITION_FAILED");
    this.data.set(k, structuredClone(v));
  }
  async list({ prefix }) {
    return {
      blobs: [...this.data.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })),
    };
  }
}
