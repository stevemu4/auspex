import { requireArchiveEditor } from "../../../../lib/archive/sharing";
import { archiveContext, failure, json } from "../../../../lib/archive/access";
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await archiveContext();
    requireArchiveEditor(ctx);
    const { repo } = ctx;
    const job = await repo.job((await params).id);
    if (!job) throw new Error("NOT_FOUND");
    return json(job);
  } catch (e) {
    return failure(e);
  }
}
