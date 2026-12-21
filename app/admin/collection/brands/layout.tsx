import { AccountAuth } from "../../../archive-ui/account-auth";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { ownsPrivateRooms } from "../../../../lib/archive/private-rooms";
import { previewEnabled } from "../../../../lib/archive/store";
import { archivePageContext } from "../../../archive-ui/server";
import { SiteHeader } from "../../../archive-ui/site-chrome";

export default async function BrandBoardLayout({ children }: { children: ReactNode }) {
  const ctx = await archivePageContext();
  if (!ctx) return <AccountAuth />;
  if (!ctx.admin) notFound();
  return (
    <>
      <SiteHeader
        viewer={{
          displayName: ctx.user.displayName,
          email: ctx.user.email,
          isAdmin: ctx.admin,
          canEditArchive: ctx.canEdit,
          privateRooms: ownsPrivateRooms(ctx.user),
        }}
        preview={previewEnabled()}
      />
      <div className="brand-board-room">{children}</div>
    </>
  );
}
