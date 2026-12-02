// Read-only visual fixture from the actual workbench component; no auth/model calls.
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
const root = process.cwd();
const temp = path.join(root, ".style-qa");
await fs.mkdir(temp, { recursive: true });
const out = path.resolve(root, "../../outputs");
const form = {
  brand: "林里",
  project: "秋季 IP 联名",
  campaign: "与某 IP 的联名，9 月 12 日上线，覆盖华南 300 家门店",
  timeline: "",
  copy: "",
  product: "",
  price: "",
  visual: "",
  experience: "",
  media: "",
  kol: "",
  ugc: "",
  feedback: "",
  others: "",
};
const result = {
  brand: "林里",
  campaign_name: "秋季 IP 联名",
  overall_confidence: "medium",
  executive_summary:
    "这是一场以门店为主阵地的联名拉新：用限定周边制造到店理由，用小红书素人笔记完成扩散，核心意图是在开学季抢回学生客群。",
  project_snapshot: {
    project_type: "IP 联名 · 限定周边",
    timing: "2026 年 9 月 12 日 – 10 月 8 日",
    budget_level: "中等（推测）",
    inferred_theme: "把一杯柠檬茶变成社交货币",
    core_mechanism: ["买两杯送盲盒挂件", "门店打卡墙", "小红书话题征集"],
  },
  business_objectives: [
    {
      rank: 1,
      objective: "开学季学生客群拉新",
      rationale: "上线日期卡在开学后第二周，门店集中在高校周边。",
      confidence: "推定",
    },
    { rank: 2, objective: "提升客单价", rationale: "赠品门槛设为两杯。", confidence: "推测" },
    {
      rank: 3,
      objective: "为冬季新品预热",
      rationale: "仅有一条评论提及，证据不足。",
      confidence: "臆测",
    },
  ],
  strategy_architecture: {
    master_idea: "手打的快乐，挂在包上",
    core_opportunity: "学生群体对限定周边的收集欲",
    narrative_logic: "从产品到周边再到社交展示",
    product_story: "鸭屎香柠檬茶作为主推",
    experience_role: "门店是内容生产现场",
  },
  sections: [],
};
for (const name of [
  "app/export-document.ts",
  "app/temporal-facts.ts",
  "app/research-form-merge.ts",
  "shared/agent-ticket.ts",
]) {
  const dest = path.join(temp, name.replace(/\.ts$/, ".mjs"));
  await fs.mkdir(path.dirname(dest), { recursive: true });
  await fs.writeFile(
    dest,
    ts.transpileModule(await fs.readFile(path.join(root, name), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    }).outputText,
  );
}
const source = await fs.readFile(path.join(root, "app/reverse-brief-app.tsx"), "utf8");
let panels = "";
for (const mode of ["evidence", "brief"]) {
  let code = source
    .replace(
      'import Image from "next/image";',
      `import React from 'react'; const Image=({src,alt,width,height,className})=>React.createElement('img',{src,alt,width,height,className});`,
    )
    .replace(
      "useState<FormState>(EMPTY_FORM)",
      `useState<FormState>({...EMPTY_FORM,...${JSON.stringify(form)}})`,
    )
    .replace(
      "useState<BriefResult | null>(null)",
      `useState<BriefResult | null>(${JSON.stringify(result)})`,
    )
    .replace(
      'useState<"idle" | "loading" | "done" | "error">("idle")',
      'useState<"idle" | "loading" | "done" | "error">("done")',
    )
    .replace(
      'useState<"evidence" | "brief">("evidence")',
      `useState<"evidence" | "brief">("${mode}")`,
    );
  let js = ts
    .transpileModule(code, {
      compilerOptions: {
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    })
    .outputText.replace(/from "(\.{1,2}\/[^".]+)"/g, 'from "$1.mjs"');
  const file = path.join(temp, `app/${mode}.mjs`);
  await fs.writeFile(file, js);
  const { ReverseBriefApp } = await import(pathToFileURL(file));
  panels += `<section id="${mode}" ${mode === "brief" ? "hidden" : ""}>${renderToStaticMarkup(React.createElement(ReverseBriefApp, { viewer: { id: "visual-fixture", email: "preview@example.invalid", displayName: "W", isAdmin: false } }))}</section>`;
}
const cssFiles = await fs.readdir(path.join(root, ".next/static/chunks")).catch(() => []);
let css = "";
for (const name of cssFiles.filter((n) => n.endsWith(".css"))) {
  const value = await fs.readFile(path.join(root, ".next/static/chunks", name), "utf8");
  if (value.includes(".evidence-studio")) css += value;
}
if (!css) {
  const dir = path.join(root, ".next/static/css");
  for (const name of await fs.readdir(dir)) {
    if (!name.endsWith(".css")) continue;
    const value = await fs.readFile(path.join(dir, name), "utf8");
    if (value.includes(".evidence-studio")) css += value;
  }
}
if (!css) throw new Error("No compiled workbench CSS found");
for (const match of [...panels.matchAll(/src="(\/brand\/[^"?]+)"/g)]) {
  const content = await fs.readFile(path.join(root, "public", match[1]));
  const type = match[1].endsWith(".svg") ? "image/svg+xml" : "image/png";
  panels = panels.replaceAll(
    `src="${match[1]}"`,
    `src="data:${type};base64,${content.toString("base64")}"`,
  );
}
const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>AUSPEX 墨黑配色预览 · 示例内容</title><style>${css}\n.preview-note{position:relative;z-index:60;background:#141413;color:#f8f7f3;font:12px/1.5 Arial,'PingFang SC',sans-serif;padding:10px 24px;display:flex;gap:16px;align-items:center;flex-wrap:wrap}.preview-note button{color:inherit;border:1px solid #777;background:none;padding:4px 12px;border-radius:4px;cursor:pointer}[hidden]{display:none!important}</style><body><aside class="preview-note"><span>本地配色预览 · 虚构示例 · 只读展示，无模型调用</span><button data-preview="evidence">证据工作台</button><button data-preview="brief">方案总览</button></aside>${panels}<script>document.querySelectorAll('[data-preview]').forEach(b=>b.onclick=()=>{for(const id of ['evidence','brief'])document.getElementById(id).hidden=id!==b.dataset.preview;window.scrollTo(0,0)});document.querySelectorAll('form').forEach(f=>f.onsubmit=e=>e.preventDefault());</script></body></html>`;
await fs.writeFile(path.join(out, "AUSPEX-墨黑配色预览.html"), html);
console.log("Rendered evidence and brief fixtures from actual component and production CSS");
await fs.rm(temp, { recursive: true, force: true });
