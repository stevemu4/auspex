import { notFound } from "next/navigation";
import { ownsPrivateRooms } from "../../lib/archive/private-rooms";
import { archivePageContext } from "../archive-ui/server";
import { ArchiveLogin } from "../archive-ui/archive-app";
import { SiteHeader } from "../archive-ui/site-chrome";
import { previewEnabled } from "../../lib/archive/store";
import { merchFor } from "../../lib/merch/catalog";
import MerchReader from "./reader";

export const dynamic = "force-dynamic";
export const metadata = { title: "周边策划室 · AUSPEX" };

export default async function MerchPage() {
  const ctx = await archivePageContext();
  if (!ctx) return <ArchiveLogin />;
  if (!ownsPrivateRooms(ctx.user)) notFound();
  const { user, admin, canEdit } = ctx;
  return (
    <>
      <SiteHeader
        viewer={{
          privateRooms: true,
          displayName: user.displayName,
          email: user.email,
          isAdmin: admin,
          canEditArchive: canEdit,
        }}
        preview={previewEnabled()}
      />
      <MerchReader {...merchFor(ctx)} />
    </>
  );
}
