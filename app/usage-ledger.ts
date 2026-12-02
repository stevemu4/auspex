// Append-only daily ledger. Every contender must claim the SAME next sequence
// with onlyIfNew. A loser reloads the ledger before deciding whether quota remains.
// Refunds are immutable markers for a specific claim; late/repeated refunds never
// remove a newer request. No lock expiry or blind deletion is required.
export type UsageReservation = { sequence: number; id: string };
type Claim = { id: string; reservedAt: string };
type LedgerStore = {
  get(key: string, options: { type: "json"; consistency: "strong" }): Promise<unknown>;
  list(options: { prefix: string; consistency: "strong" }): Promise<{ blobs: { key: string }[] }>;
  setJSON(key: string, value: unknown, options: { onlyIfNew: true }): Promise<unknown>;
};

export function usageLedger(store: LedgerStore, ownerId: string, date: string) {
  const prefix = `usage-ledger/${ownerId}/${date}/`;
  const key = (kind: string, sequence: number) =>
    `${prefix}${kind}/${String(sequence).padStart(12, "0")}.json`;
  const read = (path: string) => store.get(path, { type: "json", consistency: "strong" });
  async function snapshot() {
    const { blobs } = await store.list({ prefix, consistency: "strong" });
    const claims = new Set<number>();
    const refunds = new Set<number>();
    let latest = 0;
    for (const blob of blobs) {
      const match = /^(claims|refunds)\/(\d+)\.json$/.exec(blob.key.slice(prefix.length));
      if (!match) continue;
      const sequence = Number(match[2]);
      if (!Number.isSafeInteger(sequence) || sequence < 1) throw new Error("INVALID_QUOTA_LEDGER");
      if (match[1] === "claims") {
        claims.add(sequence);
        latest = Math.max(latest, sequence);
      } else refunds.add(sequence);
    }
    return { latest, count: [...claims].filter((sequence) => !refunds.has(sequence)).length };
  }
  return {
    snapshot,
    async reserve(limit: number, legacyCount: number) {
      const id = crypto.randomUUID();
      for (let attempt = 0; attempt < 128; attempt += 1) {
        const state = await snapshot();
        const count = legacyCount + state.count;
        if (count >= limit) return { allowed: false, requestCount: count, reservation: undefined };
        const sequence = state.latest + 1;
        const claim: Claim = { id, reservedAt: new Date().toISOString() };
        try {
          await store.setJSON(key("claims", sequence), claim, { onlyIfNew: true });
        } catch (error) {
          // The SDK may retry a successful PUT whose response was lost, then
          // report 412. Read back before treating a conflict as another winner.
          const written = (await read(key("claims", sequence))) as Claim | null;
          if (written?.id !== id) {
            if ((error as { code?: unknown })?.code === "PRECONDITION_FAILED" && written) continue;
            throw error; // uncertain storage: fail closed, never claim another ticket
          }
        }
        return { allowed: true, requestCount: count + 1, reservation: { sequence, id } };
      }
      throw new Error("QUOTA_CONTENTION_RETRY");
    },
    async refund(reservation: UsageReservation) {
      if (
        !Number.isSafeInteger(reservation.sequence) ||
        reservation.sequence < 1 ||
        !reservation.id
      )
        throw new Error("INVALID_QUOTA_RESERVATION");
      const claim = (await read(key("claims", reservation.sequence))) as Claim | null;
      if (!claim || claim.id !== reservation.id) throw new Error("QUOTA_RESERVATION_MISMATCH");
      const refundKey = key("refunds", reservation.sequence);
      try {
        await store.setJSON(
          refundKey,
          { id: reservation.id, refundedAt: new Date().toISOString() },
          { onlyIfNew: true },
        );
      } catch (error) {
        const written = (await read(refundKey)) as { id: string } | null;
        if (written?.id !== reservation.id) throw error;
      }
    },
  };
}
