import { archiveContext, failure, json, sameOrigin } from "../../../../lib/archive/access";
import { saveSharingPolicy } from "../../../../lib/archive/sharing";
import { listStoredUsers } from "../../../platform-storage";
import { previewEnabled } from "../../../../lib/archive/store";
import { BlobCaseRepository } from "../../../../lib/archive/repository";

async function accounts() {
  if (previewEnabled())
    return [
      { id: "local-preview", email: "preview@example.invalid" },
      { id: "local-preview-reader", email: "reader@example.invalid" },
      { id: "local-preview-editor", email: "editor@example.invalid" },
    ];
  return (await listStoredUsers()).map(({ id, email }) => ({ id, email }));
}
async function view(ctx: Awaited<ReturnType<typeof archiveContext>>) {
  const users = await accounts();
  const source = new BlobCaseRepository(ctx.store, ctx.policy?.ownerId || ctx.user.id);
  return {
    policy: ctx.policy,
    users,
    cases: (await source.list()).map(({ id, brandName, title }) => ({ id, brandName, title })),
    owner: users.find((u) => u.id === (ctx.policy?.ownerId || ctx.user.id)),
  };
}
export async function GET() {
  try {
    const ctx = await archiveContext();
    if (!ctx.admin) throw new Error("FORBIDDEN");
    return json(await view(ctx));
  } catch (e) {
    return failure(e);
  }
}
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const ctx = await archiveContext();
    if (!ctx.admin) throw new Error("FORBIDDEN");
    const text = await request.text();
    if (text.length > 200000) throw new Error("INVALID_FIELDS");
    const body = JSON.parse(text);
    const users = await accounts();
    const expectedVersion = Number(body.version);
    const old = ctx.policy;
    const input = {
      ownerId: old?.ownerId || ctx.user.id,
      selection: old?.selection || ("selected" as const),
      caseIds: old?.caseIds || [],
      editorIds: old?.editorIds || [],
    };
    if (body.action === "sharing") {
      if (!["all", "selected"].includes(body.selection) || !Array.isArray(body.caseIds))
        throw new Error("INVALID_FIELDS");
      const ids = new Set(
        (await new BlobCaseRepository(ctx.store, input.ownerId).list()).map((c) => c.id),
      );
      if (body.caseIds.some((id: unknown) => typeof id !== "string" || !ids.has(id)))
        throw new Error("INVALID_FIELDS");
      input.selection = body.selection;
      input.caseIds = body.caseIds;
    } else if (body.action === "editor") {
      if (!old) throw new Error("INVALID_FIELDS");
      if (!users.some((u) => u.id === body.userId) || typeof body.enabled !== "boolean")
        throw new Error("INVALID_FIELDS");
      input.editorIds = body.enabled
        ? [...new Set([...input.editorIds, body.userId])]
        : input.editorIds.filter((id) => id !== body.userId);
    } else throw new Error("INVALID_FIELDS");
    ctx.policy = await saveSharingPolicy(
      ctx.store,
      { id: ctx.user.id, admin: ctx.admin },
      input,
      expectedVersion,
    );
    return json(await view(ctx));
  } catch (e) {
    return failure(e);
  }
}
