import { requireArchiveEditor } from "../../../../../lib/archive/sharing";
import { archiveContext, failure, json, sameOrigin } from "../../../../../lib/archive/access";
import { commit } from "../../../../../lib/archive/ingest";
export async function POST(request: Request, { params }: { params: Promise<{ jobId: string }> }) {
  try {
    sameOrigin(request);
    const ctx = await archiveContext();
    requireArchiveEditor(ctx);
    const { repo, ownerId } = ctx;
    return json(await commit(repo, ownerId, (await params).jobId, await request.json()));
  } catch (e) {
    return failure(e);
  }
}
