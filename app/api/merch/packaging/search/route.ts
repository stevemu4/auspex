import { boundedBody } from "../../../../../lib/archive/limited-body";
import { archiveContext, failure, json } from "../../../../../lib/archive/access";
import { assertSameOrigin } from "../../../../../lib/archive/origin";
import { requirePrivateRoomOwner } from "../../../../../lib/archive/private-rooms";
import { merchFor } from "../../../../../lib/merch/catalog";
import { catalogEntries } from "../../../../../lib/packaging/records";
import {
  visualIndex,
  queryVector,
  similarities,
  extractPaletteFromImage,
  similaritiesByPalette,
} from "../../../../../lib/packaging/inference";
import { calibratedColorBonus } from "../../../../../lib/packaging/color";

export const dynamic = "force-dynamic";
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

let decoding = false;
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const ctx = await archiveContext();
    requirePrivateRoomOwner(ctx.user);
    const ct = request.headers.get("content-type") || "";
    const index = await visualIndex();
    if (!index) throw Error("IMAGE_DISABLED");
    const { catalog, photos } = merchFor(ctx);
    const allowed = new Set(
      catalogEntries(catalog.rows, photos, () => undefined).flatMap((row) =>
        row.photos.map((p) => p.id),
      ),
    );

    // Mode 1: Multipart image upload (以图搜图 — upload local photo/screenshot)
    if (ct.startsWith("multipart/form-data")) {
      if (decoding) return json({ error: "另一张参考图正在处理，请稍后重试" }, 429);
      decoding = true;
      try {
        const data = await boundedBody(request, MAX_UPLOAD_BYTES + 16384);
        const form = await new Response(new Uint8Array(data), {
          headers: { "Content-Type": ct },
        }).formData();
        const file = form.get("image");
        if (!(file instanceof File) || file.size === 0 || file.size > MAX_UPLOAD_BYTES)
          throw Error("INVALID_FIELDS");
        const buf = Buffer.from(await file.arrayBuffer());
        const palette = await extractPaletteFromImage(buf);
        return json({
          mode: "upload-palette",
          palette,
          hits: similaritiesByPalette(index, allowed, palette).slice(0, 24),
        });
      } catch {
        throw Error("INVALID_FIELDS");
      } finally {
        decoding = false;
      }
    }

    if (!ct.startsWith("application/json")) throw Error("INVALID_FIELDS");
    const rawBody = (await boundedBody(request, 16384)).toString("utf8");
    if (rawBody.length > 4096) throw Error("INVALID_FIELDS");
    let input: Record<string, unknown> | null = null;
    try {
      input = JSON.parse(rawBody) as Record<string, unknown>;
    } catch {
      input = null;
    }
    const q = typeof input?.query === "string" ? input.query.trim() : "";
    const id = typeof input?.photo === "string" ? input.photo : "";
    if (q.length > 160 || id.length > 100 || !!q === !!id) throw Error("INVALID_FIELDS");

    if (id) {
      if (!allowed.has(id) || !index.has(id)) throw Error("NOT_FOUND");
      const feature = index.get(id)!;
      const vector = Array.from(feature.vector, (n) => n / 10000);
      return json({ mode: "similar-photo", hits: similarities(index, allowed, vector, "") });
    }

    // Mode 2: Text semantic search via CLIP text encoder, with graceful local palette/style scoring fallback
    try {
      const vector = await queryVector(q);
      return json({ mode: "clip-text", hits: similarities(index, allowed, vector, q) });
    } catch {
      // If text ONNX encoder is unavailable (e.g. local preview or low memory), rank by style & color palette cues
      const colorHits = Array.from(allowed)
        .flatMap((pid) => {
          const f = index.get(pid);
          if (!f) return [];
          const cBonus = calibratedColorBonus(q, f.palette);
          const styleMatch =
            (f.style && q.includes(f.style.slice(0, 2))) ||
            (f.secondaryStyle && q.includes(f.secondaryStyle.slice(0, 2)))
              ? 0.06
              : 0;
          const val = cBonus + styleMatch;
          return val > 0 ? [{ id: pid, value: Math.round((0.3 + val) * 10000) / 10000 }] : [];
        })
        .sort((a, b) => b.value - a.value);
      if (colorHits.length) {
        return json({ mode: "palette-style-fallback", hits: colorHits });
      }
      throw Error("IMAGE_DISABLED");
    }
  } catch (e) {
    return failure(e);
  }
}
