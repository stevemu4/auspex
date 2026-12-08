import { traced } from "../../../../../lib/archive/telemetry";
import { archiveStore } from "../../../../../lib/archive/store";
import { authenticateXhs } from "../../../../../lib/archive/xhs-ingest";
import { readSharingPolicy } from "../../../../../lib/archive/sharing";
import { CollectionStore } from "../../../../../lib/collection/state";
import { claimJob, completeJob, readJob, publicJob } from "../../../../../lib/archive/xhs-manual";
import { json } from "../../../../../lib/archive/access";
export const dynamic = "force-dynamic";
async function collector(request: Request) {
  const owner = authenticateXhs(request, process.env),
    store = archiveStore();
  if ((await readSharingPolicy(store))?.ownerId !== owner) throw Error("FORBIDDEN");
  return new CollectionStore(store, owner);
}
function problem(e: unknown) {
  const code = e instanceof Error ? e.message : "";
  const status =
    (
      { UNAUTHORIZED: 401, FORBIDDEN: 403, INVALID_FIELDS: 400, VERSION_CONFLICT: 409 } as Record<
        string,
        number
      >
    )[code] || 503;
  return json({ error: status === 503 ? "UNAVAILABLE" : code }, status);
}
async function handleGET(request: Request) {
  try {
    const job = publicJob(await readJob(await collector(request)));
    return json({ id: job?.status === "queued" ? job.id : null });
  } catch (e) {
    return problem(e);
  }
}
async function handlePOST(request: Request) {
  try {
    const store = await collector(request);
    const raw = await request.text();
    if (raw.length > 4096) throw Error("INVALID_FIELDS");
    const body = JSON.parse(raw);
    const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
    if (!body || !uuid.test(body.id) || !uuid.test(body.claim)) throw Error("INVALID_FIELDS");
    if (body.action === "claim")
      return json({ ok: true, detailLimit: await claimJob(store, body.id, body.claim) });
    else if (body.action === "finish") await completeJob(store, body.id, body.claim, body.result);
    else throw Error("INVALID_FIELDS");
    return json({ ok: true });
  } catch (e) {
    return problem(e instanceof SyntaxError ? Error("INVALID_FIELDS") : e);
  }
}

export function GET(request: Request) {
  return traced("manual-queue", () => handleGET(request));
}

export function POST(request: Request) {
  return traced("manual-update", () => handlePOST(request));
}
