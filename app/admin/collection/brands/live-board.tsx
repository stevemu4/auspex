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
  const [added, setAdded] = useState(0);
  if (previous !== board.notes) {
    const previousIds = new Set(previous.map((n) => n.id));
    const delta = board.notes.filter((n) => !previousIds.has(n.id)).length;
    setPrevious(board.notes);
    if (delta) setAdded(delta);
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
      {added > 0 && (
        <div className="board-arrivals" role="status">
          新收录 {added} 篇，选题参考已重新匹配。<button onClick={() => setAdded(0)}>收起</button>
        </div>
      )}
      <BoardView board={board} canViewHistory={canViewHistory} />
    </>
  );
}
