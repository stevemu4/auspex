import type { archiveContext } from "./access";
import { visionConfigured } from "./model";
import { previewEnabled } from "./store";
/** One authenticated context per render; never cache a viewer's permissions. */
export async function archiveIndex({ repo, canEdit }: Awaited<ReturnType<typeof archiveContext>>) {
  return {
    ...(await repo.indexData()),
    canEdit,
    vision: visionConfigured(),
    model: !previewEnabled() && !!process.env.RBB_KEY,
  };
}
