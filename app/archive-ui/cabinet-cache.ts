import type { CaseRecord, CaseSummary } from "../../lib/archive/domain";
import { api } from "./archive-api.ts";
type Snapshot = {
  brandRows: Record<string, CaseSummary[]>;
  records: Record<string, CaseRecord>;
  failedBrands: Record<string, boolean>;
  errors: Record<string, string>;
};
// Each server directory revision gets a separate bucket so old requests can only update their original cache.
export class CabinetCache {
  readonly receivedAt = performance.now();
  private state: Snapshot = { brandRows: {}, records: {}, failedBrands: {}, errors: {} };
  private readonly subscribers = new Set<() => void>();
  private readonly pendingBrands = new Map<string, Promise<void>>();
  private readonly pendingCases = new Set<string>();
  constructor(version: number, request: typeof api = api) {
    this.version = version;
    this.request = request;
  }
  readonly version: number;
  private readonly request: typeof api;
  shouldRefresh(now: number, ttl: number) {
    return now - this.receivedAt > ttl;
  }
  snapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.subscribers.add(listener);
    return () => {
      this.subscribers.delete(listener);
    };
  };
  private update(patch: Partial<Snapshot>) {
    this.state = { ...this.state, ...patch };
    this.subscribers.forEach((notify) => notify());
  }
  async brand(id: string, hover: boolean) {
    if (Object.hasOwn(this.state.brandRows, id)) return;
    let pending = this.pendingBrands.get(id);
    if (!pending) {
      pending = this.request<CaseSummary[]>(
        "/api/archive/brand-cases/" + encodeURIComponent(id) + (hover ? "?prefetch=1" : ""),
      )
        .then((rows) => {
          this.update({
            brandRows: { ...this.state.brandRows, [id]: rows },
            failedBrands: { ...this.state.failedBrands, [id]: false },
          });
        })
        .finally(() => this.pendingBrands.delete(id));
      this.pendingBrands.set(id, pending);
    }
    try {
      await pending;
    } catch {
      if (!hover) this.update({ failedBrands: { ...this.state.failedBrands, [id]: true } });
    }
  }
  async record(id: string) {
    if (Object.hasOwn(this.state.records, id) || this.pendingCases.has(id)) return;
    this.pendingCases.add(id);
    try {
      const row = await this.request<CaseRecord>("/api/archive/cases/" + encodeURIComponent(id));
      this.update({
        records: { ...this.state.records, [id]: row },
        errors: { ...this.state.errors, [id]: "" },
      });
    } catch {
      this.update({ errors: { ...this.state.errors, [id]: "案卷暂时无法读取，请重试" } });
    } finally {
      this.pendingCases.delete(id);
    }
  }
}
