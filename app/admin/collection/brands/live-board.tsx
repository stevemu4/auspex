"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { Board } from "../../../../lib/archive/xhs-board";
import BoardView from "./view";

export default function LiveBoard({
  board,
  canViewHistory,
}: {
  board: Board;
  canViewHistory: boolean;
}) {
  const router = useRouter();
  const [previous, setPrevious] = useState(board.notes);
  const [added, setAdded] = useState<string[]>([]);
  if (previous !== board.notes) {
    const previousIds = new Set(previous.map((n) => n.id));
    const delta = board.notes.filter((n) => !previousIds.has(n.id)).map((n) => n.id);
    setPrevious(board.notes);
    if (delta.length) setAdded(delta);
  }
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    const timer = window.setInterval(refresh, 60000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [router]);
  return (
    <>
      {added.length > 0 && (
        <div className="board-arrivals" role="status">
          新收录 {added.length} 篇，选题参考已重新匹配。
          <button onClick={() => setAdded([])}>收起</button>
        </div>
      )}
      <BoardView arrivals={added} board={board} canViewHistory={canViewHistory} />
    </>
  );
}
