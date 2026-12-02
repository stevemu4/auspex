"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
export function StorageRefresh() {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const router = useRouter();
  return (
    <>
      <button
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError("");
          try {
            const r = await fetch("/api/admin/storage", { method: "POST" });
            if (!r.ok) throw Error();
            router.refresh();
          } catch {
            setError("统计暂未完成，请稍后重试");
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "正在统计容量…" : "重新统计容量"}
      </button>
      {error && <small role="alert">{error}</small>}
    </>
  );
}
