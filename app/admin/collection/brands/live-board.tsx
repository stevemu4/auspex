"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import type { Board } from "../../../../lib/archive/xhs-board";
import BoardView from "./view";

export default function LiveBoard({ board }: { board: Board }) {
  const router = useRouter();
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
  return <BoardView board={board} />;
}
