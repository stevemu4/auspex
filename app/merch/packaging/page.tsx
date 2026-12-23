import { createHash } from "node:crypto";
import { notFound } from "next/navigation";
import { SiteHeader } from "../../archive-ui/site-chrome";
import { archivePageContext } from "../../archive-ui/server";
import { ArchiveLogin } from "../../archive-ui/archive-app";
import { ownsPrivateRooms } from "../../../lib/archive/private-rooms";
import { previewEnabled } from "../../../lib/archive/store";
import { merchFor } from "../../../lib/merch/catalog";
import { catalogEntries } from "../../../lib/packaging/records";
import { visualIndex } from "../../../lib/packaging/inference";
import Library from "./library";
export const metadata = { title: "包材图鉴 · AUSPEX" };
export const dynamic = "force-dynamic";
export default async function PackagingPage() {
  const ctx = await archivePageContext();
  if (!ctx) return <ArchiveLogin />;
  if (!ownsPrivateRooms(ctx.user)) notFound();
  const { catalog, photos } = merchFor(ctx);
  const index = await visualIndex();
  const rows = catalogEntries(catalog.rows, photos, (id) => {
    const item = index?.get(id);
    return item
      ? {
          visual: item.visual,
          style: item.style,
          secondaryStyle: item.secondaryStyle,
          palette: item.palette,
        }
      : undefined;
  });
  const scope = createHash("sha256")
    .update(
      JSON.stringify([
        ctx.user.id,
        ctx.ownerId,
        ctx.canEdit,
        ctx.policy?.selection,
        ctx.policy?.caseIds,
      ]),
    )
    .digest("hex");
  return (
    <>
      <SiteHeader
        preview={previewEnabled()}
        viewer={{
          privateRooms: true,
          displayName: ctx.user.displayName,
          email: ctx.user.email,
          isAdmin: ctx.admin,
          canEditArchive: ctx.canEdit,
        }}
      />
      <Library key={scope} scope={scope} initial={rows} through={catalog.checkedThrough} />
    </>
  );
}
