export type PlanAgentTicket = {
  version: 1;
  jobId: string;
  conversationId: string;
  ownerId: string;
  inputHash: string;
  expiresAt: number;
};

const encoder = new TextEncoder();
const JOB_ID_PATTERN = /^job_[A-Za-z0-9_-]{16,40}$/;
const CONVERSATION_ID_PATTERN = /^plan_[A-Za-z0-9_-]{16,30}$/;
const INPUT_HASH_PATTERN = /^[a-f0-9]{64}$/;

function toBase64Url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(value: string) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/");
  const normalized = padded + "=".repeat((4 - (padded.length % 4)) % 4);
  const binary = atob(normalized);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function importSigningKey(secret: string) {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

export async function hashPlanInput(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value.trim()));
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export function isValidPlanTicketPayload(value: unknown): value is PlanAgentTicket {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const payload = value as Partial<PlanAgentTicket>;
  return (
    payload.version === 1 &&
    typeof payload.jobId === "string" &&
    JOB_ID_PATTERN.test(payload.jobId) &&
    typeof payload.conversationId === "string" &&
    CONVERSATION_ID_PATTERN.test(payload.conversationId) &&
    typeof payload.ownerId === "string" &&
    payload.ownerId.length >= 8 &&
    payload.ownerId.length <= 100 &&
    typeof payload.inputHash === "string" &&
    INPUT_HASH_PATTERN.test(payload.inputHash) &&
    typeof payload.expiresAt === "number" &&
    Number.isFinite(payload.expiresAt)
  );
}

export async function signPlanAgentTicket(payload: PlanAgentTicket, secret: string) {
  if (!secret || !isValidPlanTicketPayload(payload)) {
    throw new Error("PLAN_AGENT_TICKET_INVALID");
  }
  const encodedPayload = toBase64Url(encoder.encode(JSON.stringify(payload)));
  const signature = await crypto.subtle.sign(
    "HMAC",
    await importSigningKey(secret),
    encoder.encode(encodedPayload),
  );
  return `${encodedPayload}.${toBase64Url(new Uint8Array(signature))}`;
}

export async function verifyPlanAgentTicket(token: string, secret: string) {
  if (!token || !secret) return null;
  const [encodedPayload, encodedSignature, extra] = token.split(".");
  if (!encodedPayload || !encodedSignature || extra) return null;

  try {
    const valid = await crypto.subtle.verify(
      "HMAC",
      await importSigningKey(secret),
      fromBase64Url(encodedSignature),
      encoder.encode(encodedPayload),
    );
    if (!valid) return null;

    const payload = JSON.parse(new TextDecoder().decode(fromBase64Url(encodedPayload))) as unknown;
    if (!isValidPlanTicketPayload(payload) || payload.expiresAt <= Date.now()) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}
