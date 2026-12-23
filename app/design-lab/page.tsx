import { notFound } from "next/navigation";
import { SiteHeader } from "../archive-ui/site-chrome";
import { archivePageContext } from "../archive-ui/server";
import { ownsPrivateRooms } from "../../lib/archive/private-rooms";
import { previewEnabled } from "../../lib/archive/store";
import { DesignLabClient } from "./lab";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "视觉方向对比实验室 · AUSPEX Next",
  description: "三种差异化视觉方向（观兆画报 / 茶饮终端 / 器物策展室）与旧版基线可交互原型对比",
};

export default async function DesignLabPage() {
  if (process.env.NODE_ENV !== "development") notFound();
  const ctx = await archivePageContext();
  const viewer = ctx
    ? {
        displayName: ctx.user.displayName,
        email: ctx.user.email,
        isAdmin: ctx.admin,
        canEditArchive: ctx.canEdit,
        privateRooms: ownsPrivateRooms(ctx.user),
      }
    : undefined;
  return (
    <>
      <SiteHeader viewer={viewer} preview={previewEnabled()} />
      <DesignLabClient />
    </>
  );
}
