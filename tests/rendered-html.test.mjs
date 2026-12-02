import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("isolates archive styles from the retained legacy workbench", async () => {
  const layout = await readFile(new URL("../app/layout.tsx", import.meta.url), "utf8");
  const legacy = await readFile(new URL("../app/(legacy)/layout.tsx", import.meta.url), "utf8");
  const login = await readFile(
    new URL("../app/archive-ui/account-auth.tsx", import.meta.url),
    "utf8",
  );
  assert.match(layout, /营销案例库/);
  assert.doesNotMatch(layout, /next\/font\/google|anthropic-refresh/);
  assert.match(legacy, /globals\.css/);
  assert.doesNotMatch(legacy, /redesign\.css|apple-refresh\.css|anthropic-refresh\.css/);
  assert.match(login, /api\/auth/);
  assert.match(login, /邮箱/);
});

test("uses shared glass accent while preserving evidence semantic tokens", async () => {
  const source = await readFile(new URL("../app/styles/workbench.css", import.meta.url), "utf8");
  // One token block, truthful names, no borrowed brand palettes.
  assert.equal(source.match(/^:root\s*\{/gm)?.length, 1);
  assert.match(source, /--accent:\s*var\(--ui-accent\)/i);
  assert.match(source, /--sign:\s*var\(--ui-warning\)/i);
  assert.doesNotMatch(source, /--violet|--studio-/);
  assert.doesNotMatch(source, /#d97757|#a94f36|#34317a/i);
  // Chinese-safe type and stable weights.
  const sizes = [...source.matchAll(/font-size:\s*([\d.]+)px/g)].map((match) => Number(match[1]));
  assert.ok(sizes.every((size) => size >= 12));
  assert.doesNotMatch(source, /font-weight:\s*(450|550|650|750)\b/);
  // Core surfaces and accessibility queries survived the merge.
  for (const selector of [".evidence-studio", ".readiness-panel", ".result-command"]) {
    assert.ok(source.includes(selector), selector);
  }
  assert.match(source, /prefers-reduced-motion/);
  assert.match(source, /prefers-reduced-transparency/);
  assert.match(source, /prefers-contrast/);
  // Only the real breakpoints remain.
  const widths = new Set([...source.matchAll(/max-width:\s*(\d+)px\)/g)].map((match) => match[1]));
  assert.deepEqual([...widths].sort(), ["1050", "1250", "560", "760"]);
});

test("ships the public-research assisted evidence workflow", async () => {
  const source = await readFile(new URL("../app/reverse-brief-app.tsx", import.meta.url), "utf8");
  assert.match(source, /\/api\/research/);
  assert.match(source, /分析对象（品牌）/);
  assert.match(source, /项目名/);
  assert.match(source, /检索并补全/);
  assert.match(source, /待手动补齐/);
  assert.match(source, /撤销本次补全/);
  assert.match(source, /已清除上一项目证据/);
  assert.match(source, /恢复上一项目/);
  assert.match(source, /项目时间锚点/);
  assert.match(source, /validateTemporalResult/);
  assert.match(source, /Powered by DeepSeek/);
  assert.match(source, /\/brand\/deepseek-mark\.svg/);
  assert.doesNotMatch(source, /DeepSeek V4 Pro/);
  assert.match(source, /使用说明/);
  assert.match(source, /五步完成一次营销反推/);
  assert.match(source, /证据先于结论/);
  assert.match(source, /aria-controls="usage-guide"/);
});

test("ships document exports instead of exposing raw JSON", async () => {
  const source = await readFile(new URL("../app/reverse-brief-app.tsx", import.meta.url), "utf8");
  const resultView = await readFile(
    new URL("../app/workbench/result-view.tsx", import.meta.url),
    "utf8",
  );
  assert.match(source + resultView, /复制到飞书/);
  assert.match(resultView, /导出完整 PDF/);
  assert.match(resultView, /下载 Markdown/);
  assert.doesNotMatch(source, /导出 JSON/);
});
