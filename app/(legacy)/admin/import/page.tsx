import { notFound, redirect } from "next/navigation";
import { ownsPrivateRooms } from "../../../../lib/archive/private-rooms";
import { archiveContext } from "../../../../lib/archive/access";
import { previewEnabled } from "../../../../lib/archive/store";
import { SiteHeader } from "../../../archive-ui/site-chrome";
import { TableImport } from "./table-import";
export const dynamic = "force-dynamic";
export default async function ImportPage() {
  const ctx = await archiveContext().catch((e) => {
    if (e.message === "UNAUTHORIZED") return null;
    throw e;
  });
  if (!ctx) redirect("/login");
  if (!ctx.admin) notFound();
  const viewer = { ...ctx.user, isAdmin: true, privateRooms: ownsPrivateRooms(ctx.user) };
  return (
    <>
      <SiteHeader viewer={viewer} preview={previewEnabled()} />
      <TableImport />
    </>
  );
}
