"use client";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
export function RetryBoard() {
  const router = useRouter();
  const [busy, run] = useTransition();
  return (
    <button type="button" disabled={busy} onClick={() => run(() => router.refresh())}>
      {busy ? "正在重试…" : "重新读取巡检库"}
    </button>
  );
}
