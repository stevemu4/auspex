"use client";
import { useState, type ReactNode, type ComponentProps } from "react";
import { useSearchParams } from "next/navigation";
import StudioUsage from "../../admin/studio/usage";
import StudioApiSettings from "../../studio/StudioApiSettings";
import s from "./admin.module.css";
import "../../studio/studio.css";
export function UsageSwitch({
  children,
  ...props
}: { children: ReactNode } & ComponentProps<typeof StudioUsage>) {
  const params = useSearchParams();
  const [studio, setStudio] = useState(params.get("feature") === "studio");
  return (
    <>
      <div className={s.viewHeading}>
        <h2>AI 费用与用量</h2>
        <label className={s.scope}>
          查看功能
          <select
            value={studio ? "studio" : "general"}
            onChange={(e) => setStudio(e.target.value === "studio")}
          >
            <option value="general">研究、分析与采集</option>
            <option value="studio">AI 创作室</option>
          </select>
        </label>
      </div>
      {studio ? (
        <div className="studio-admin studio-integrated">
          <StudioUsage {...props} />
          <details className={s.disclosure}>
            <summary>创作室 API 与计价设置</summary>
            <StudioApiSettings />
          </details>
        </div>
      ) : (
        children
      )}
    </>
  );
}
