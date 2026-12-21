import { RetryBoard } from "./retry-board";
import Link from "next/link";
import { AccountAuth } from "../../../archive-ui/account-auth";
import { notFound } from "next/navigation";
import { archivePageContext } from "../../../archive-ui/server";
import { dayKey } from "../../../../lib/collection/config";
import { baseArchiveStore } from "../../../../lib/archive/store";
import { readBrandBoard, sameCheck, type CheckReceipt } from "../../../../lib/archive/xhs-board";
import { ownsPrivateRooms } from "../../../../lib/archive/private-rooms";
import LiveBoard from "./live-board";

export const dynamic = "force-dynamic";
export const metadata = { title: "品牌官号看板 · AUSPEX" };
export default async function Page() {
  const ctx = await archivePageContext();
  if (!ctx) return <AccountAuth />;
  if (!ctx.admin) notFound();
  const canViewHistory = ownsPrivateRooms(ctx.user);
  let board;
  try {
    board = readBrandBoard(dayKey());
    const receipt = await baseArchiveStore()
      .get<CheckReceipt>("operations-v1/xhs-check.json")
      .catch(() => null);
    if (receipt && sameCheck(board.scheduled, receipt)) board.receipt = receipt;
  } catch {
    return (
      <main>
        {canViewHistory && <Link href="/admin/collection/brands/history">历史笔记与图片</Link>}
        <Link href="/admin/collection">返回自动采集</Link>
        <p>暂时无法读取公司巡检库。请检查采集目录后刷新。</p>
        <RetryBoard />
      </main>
    );
  }
  return <LiveBoard board={board} canViewHistory={canViewHistory} />;
}
