import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { archivePageContext } from "../../../archive-ui/server";
import { dayKey } from "../../../../lib/collection/config";
import { readBrandBoard } from "../../../../lib/archive/xhs-board";
import LiveBoard from "./live-board";

export const dynamic = "force-dynamic";
export const metadata = { title: "品牌官号看板 · AUSPEX" };
export default async function Page() {
  const ctx = await archivePageContext();
  if (!ctx) redirect("/login");
  if (!ctx.admin) notFound();
  let board;
  try {
    board = readBrandBoard(dayKey());
  } catch {
    return (
      <main>
        <Link href="/admin/collection">返回自动采集</Link>
        <p>暂时无法读取公司巡检库。请检查采集目录后刷新。</p>
      </main>
    );
  }
  return <LiveBoard board={board} />;
}
