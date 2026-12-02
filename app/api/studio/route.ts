import { cookies } from "next/headers";
import { createHash, randomUUID } from "node:crypto";
import { getCurrentUser } from "../../app-auth";
import { archiveStore, previewEnabled } from "../../../lib/archive/store";
import { json } from "../../../lib/archive/access";
import { publicConfig, readConfig } from "../../../lib/studio/settings";
import { generate, imageKey, uuid } from "../../../lib/studio/generate";
import { studioError, inputJSON } from "../../../lib/studio/http";
import { lockPlanJob } from "../../../shared/plan-execution";
import { atomicBlobStore } from "../../../shared/atomic-blob-store";
export const dynamic = "force-dynamic";
async function owner(create = false) {
  if (previewEnabled()) return "local-preview";
  const user = await getCurrentUser();
  if (user) return user.id;
  const jar = await cookies(),
    name = "auspex-studio-guest";
  let token = jar.get(name)?.value;
  if (!uuid(token)) {
    if (!create) return null;
    token = randomUUID();
    jar.set(name, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/api/studio",
      maxAge: 30 * 86400,
    });
  }
  return "guest-" + createHash("sha256").update(token).digest("hex");
}
export async function GET(r: Request) {
  try {
    const image = new URL(r.url).searchParams.get("image"),
      id = await owner(image === null);
    const store = archiveStore();
    if (image !== null) {
      const bytes = id && uuid(image) ? await store.binaryGet(imageKey(id, image)) : null;
      return bytes
        ? new Response(bytes, {
            headers: {
              "content-type": "image/png",
              "cache-control": "private, no-store",
              "x-content-type-options": "nosniff",
            },
          })
        : json({ error: "图片不存在或当前访问身份无权查看。" }, 404);
    }
    return json(publicConfig(await readConfig(store)));
  } catch (e) {
    return studioError(e);
  }
}
export async function POST(r: Request) {
  try {
    const input = await inputJSON(r),
      id = await owner();
    if (!id) return json({ error: "请刷新页面以建立访客会话。" }, 401);
    const store = archiveStore(),
      c = await readConfig(store);
    if (!c.enabled) return json({ error: "创作室 API 尚未启用。" }, 409);
    const ledger = atomicBlobStore(),
      release = await lockPlanJob(ledger, "studio", id, Date.now(), 150000);
    try {
      return json(await generate(store, id, c, input, ledger));
    } finally {
      await release();
    }
  } catch (e) {
    return studioError(e);
  }
}
