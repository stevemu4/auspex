import { requireArchiveEditor } from "../../../lib/archive/sharing";
import { boundedForm } from "../../../lib/archive/bounded-request";
import { archiveContext, failure, json, sameOrigin } from "../../../lib/archive/access";
import { ingest } from "../../../lib/archive/ingest";
export const runtime = "nodejs";
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const ctx = await archiveContext();
    requireArchiveEditor(ctx);
    const { repo, ownerId, user } = ctx;
    if (Number(request.headers.get("content-length")) > 5 * 1024 * 1024)
      return json({ error: "本次上传超过 5 MB，请分张上传" }, 413);
    const job = await ingest(repo, ownerId, await boundedForm(request), user.id);
    return json({ ...job, jobId: job.id }, 202);
  } catch (e) {
    return failure(e);
  }
}
