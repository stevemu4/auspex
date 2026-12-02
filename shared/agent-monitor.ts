import { verify } from "node:crypto";
export type Agent = {
  id: "consumer" | "project" | "contract";
  running: boolean;
  health: "healthy" | "attention" | "limited" | "down";
  connection: "connected" | "disconnected" | "unknown";
  pending: number | null;
  attention: number | null;
  lastSuccessAt: number | null;
  lastSuccessDate: string | null;
  taskScope: "daily" | "queue" | "summary";
  dataReadable: boolean;
  usage: {
    calls: number;
    failures: number;
    lowerCny: number;
    upperCny: number;
    unpriced: number;
  } | null;
};
export type Packet = {
  observedAt: number;
  agents: Agent[];
  website?: { ok: boolean; checkedAt: number; httpStatus: number | null };
};
export type Sample = { at: number; states: { id: string; health: string }[] };
export type MonitorState = { packet: Packet; receivedAt: number; history: Sample[] };
export const STALE_MS = 180000;
export function freshness(at: number | null, now = Date.now()) {
  return at === null ? "missing" : now - at > STALE_MS ? "stale" : "fresh";
}
const object = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const keys = (v: Record<string, unknown>, allowed: string[]) =>
  Object.keys(v).every((k) => allowed.includes(k));
const count = (n: unknown): n is number =>
  typeof n === "number" && Number.isSafeInteger(n) && n >= 0 && n <= 100000;
const time = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n > 0;
export function parsePacket(value: unknown): Packet {
  const fail = () => {
    throw new Error("invalid_packet");
  };
  if (
    !object(value) ||
    !keys(value, ["observedAt", "agents", "website"]) ||
    !time(value.observedAt) ||
    !Array.isArray(value.agents) ||
    value.agents.length !== 3
  )
    return fail();
  const ids = new Set();
  for (const a of value.agents) {
    if (
      !object(a) ||
      !keys(a, [
        "id",
        "running",
        "health",
        "connection",
        "pending",
        "attention",
        "lastSuccessAt",
        "lastSuccessDate",
        "taskScope",
        "dataReadable",
        "usage",
      ])
    )
      return fail();
    if (!["consumer", "project", "contract"].includes(String(a.id)) || ids.has(a.id)) return fail();
    ids.add(a.id);
    if (
      typeof a.running !== "boolean" ||
      typeof a.dataReadable !== "boolean" ||
      !["healthy", "attention", "limited", "down"].includes(String(a.health)) ||
      !["connected", "disconnected", "unknown"].includes(String(a.connection)) ||
      !["daily", "queue", "summary"].includes(String(a.taskScope))
    )
      return fail();
    if (
      !(a.pending === null || count(a.pending)) ||
      !(a.attention === null || count(a.attention)) ||
      !(a.lastSuccessAt === null || time(a.lastSuccessAt)) ||
      !(
        a.lastSuccessDate === null ||
        (typeof a.lastSuccessDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(a.lastSuccessDate))
      )
    )
      return fail();
    if (a.usage !== null) {
      if (
        !object(a.usage) ||
        !keys(a.usage, ["calls", "failures", "lowerCny", "upperCny", "unpriced"])
      )
        return fail();
      for (const k of ["calls", "failures", "lowerCny", "upperCny", "unpriced"])
        if (
          typeof a.usage[k] !== "number" ||
          !Number.isFinite(a.usage[k]) ||
          (a.usage[k] as number) < 0
        )
          return fail();
    }
  }
  if (value.website !== undefined) {
    const w = value.website;
    if (
      !object(w) ||
      !keys(w, ["ok", "checkedAt", "httpStatus"]) ||
      typeof w.ok !== "boolean" ||
      !time(w.checkedAt) ||
      !(
        w.httpStatus === null ||
        (count(w.httpStatus) && w.httpStatus >= 100 && w.httpStatus <= 599)
      )
    )
      return fail();
  }
  return value as Packet;
}
// Bind a signature to this one purpose, not a general request or session.
export const signingMessage = (body: string) => Buffer.from("auspex-agent-monitor:v1\n" + body);
export function validSignature(body: string, signature: string | null, key: string) {
  if (!signature || !/^[A-Za-z0-9_-]{86}$/.test(signature)) return false;
  try {
    return verify(null, signingMessage(body), key, Buffer.from(signature, "base64url"));
  } catch {
    return false;
  }
}
export function updateState(
  previous: MonitorState | null,
  packet: Packet,
  now = Date.now(),
): MonitorState {
  if (packet.observedAt > now + 30000 || now - packet.observedAt > 120000)
    throw new Error("clock_out_of_range");
  if (previous && previous.packet.observedAt >= packet.observedAt) return previous;
  // Replay cannot extend freshness: signed observation time bounds the receipt.
  const receivedAt = Math.min(now, packet.observedAt);
  const history = (previous?.history ?? []).filter(
    (x) => x.at > now - 86400000 && Math.floor(x.at / 1800000) !== Math.floor(receivedAt / 1800000),
  );
  history.push({
    at: receivedAt,
    states: packet.agents.map((a) => ({ id: a.id, health: a.health })),
  });
  return { packet, receivedAt, history: history.slice(-48) };
}
