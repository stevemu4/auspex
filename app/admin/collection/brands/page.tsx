import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { archivePageContext } from "../../../archive-ui/server";
import { dayKey } from "../../../../lib/collection/config";
import { readBrandBoard } from "../../../../lib/archive/xhs-board";
import { ownsPrivateRooms } from "../../../../lib/archive/private-rooms";
import LiveBoard from "./live-board";

export const dynamic = "force-dynamic";
export const metadata = { title: "品牌官号看板 · AUSPEX" };
export default async function Page() {
  const ctx = await archivePageContext();
  if (!ctx) redirect("/login");
  if (!ctx.admin) notFound();
  const history =
    ctx.admin && ownsPrivateRooms(ctx.user) ? (
      <nav
        aria-label="历史资料"
        style={{
          background: "#151717",
          padding: "9px clamp(16px, 2.4vw, 36px)",
          textAlign: "right",
        }}
      >
        <Link
          href="/admin/collection/brands/history"
          prefetch={false}
          style={{ color: "#c0e79e", fontSize: 14 }}
        >
          历史笔记与图片
        </Link>
      </nav>
    ) : null;
  let board;
  try {
    board = readBrandBoard(dayKey());
  } catch {
    return (
      <main>
        {history}
        <Link href="/admin/collection">返回自动采集</Link>
        <p>暂时无法读取公司巡检库。请检查采集目录后刷新。</p>
      </main>
    );
  }
  return (
    <>
      {history}
      <LiveBoard board={board} />
    </>
  );
}
