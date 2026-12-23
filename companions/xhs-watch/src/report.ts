import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Config } from './config.ts';
import { readStatus } from './notify.ts';
import type { Store } from './store.ts';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) : '—');
const STATUS: Record<string, string> = { ok: '已推送', pending: '待推送', failed: '推送失败', skipped_old: '太旧未推', skipped_paused: '信源已暂停', skipped_baseline: '基线' };

/** 生成 data/report.html：最近的运行、提醒和笔记。双击用浏览器打开即可，不需要任何服务。 */
export function writeReport(cfg: Config, store: Store): string {
  mkdirSync(cfg.dataDir, { recursive: true });
  const runs = store.runs(15), notes = store.recent(60), events = readStatus(cfg.dataDir).slice(0, 15);
  let session:{state:string;checkedAt:string}|null=null;
  try{session=JSON.parse(readFileSync(join(cfg.dataDir,'session-health.json'),'utf8'));}catch{}
  const sessionLabels:Record<string,string>={authenticated:'已确认登录，可复用现有登录资料','login-required':'页面明确要求登录',blocked:'访问受限或要求验证，不能据此判断登录资料已过期',unknown:'状态尚不明确，先检查页面加载，不要反复登录'};
  const isolated=store.quarantinedPushes();
  const last = runs[0];
  const health = !last ? '还没有运行记录' : last.error ? `上次运行出错：${last.error}` : `上次运行正常 · ${when(last.finishedAt)}`;
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>xhs-watch 状态</title><style>
:root{color-scheme:light dark;--bg:#f7f8f8;--card:#fff;--ink:#1f2d33;--muted:#6b7c83;--line:#e3e8ea;--ok:#2f7d63;--bad:#b4473a}
@media(prefers-color-scheme:dark){:root{--bg:#141819;--card:#1c2224;--ink:#e3eaec;--muted:#8fa0a6;--line:#2c3437}}
body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.6 -apple-system,"PingFang SC","Microsoft YaHei",sans-serif}
main{max-width:1000px;margin:auto;padding:28px 16px 60px}h1{font-size:22px;margin:0 0 4px}h2{font-size:15px;margin:28px 0 10px}
.health{padding:12px 16px;border-radius:10px;background:var(--card);border-left:4px solid ${last?.error ? 'var(--bad)' : 'var(--ok)'}}
table{width:100%;border-collapse:collapse;background:var(--card);border-radius:10px;overflow:hidden}
th,td{text-align:left;padding:8px 10px;border-bottom:1px solid var(--line);vertical-align:top}th{font-size:12px;color:var(--muted);font-weight:500}
td small{color:var(--muted)}a{color:inherit}.error{color:var(--bad)}.tbl{overflow-x:auto}
</style></head><body><main>
<h1>xhs-watch</h1><p style="color:var(--muted);margin:0 0 16px">生成于 ${esc(when(new Date().toISOString()))} · 盯 ${cfg.accounts.length} 个账号</p>
<div class="health">${esc(health)}</div>
${session&&sessionLabels[session.state]?`<p>最近登录检查：${esc(sessionLabels[session.state])} · ${esc(when(session.checkedAt))}。这不是采集完成记录。</p>`:""}
${isolated.length?`<p class="error">隔离待核 ${isolated.length} 条。修正内容后按 ID 执行 requeue.ts，下一轮重新核验作者并补投。</p><pre>${isolated.map(n=>esc(n.noteId)).join('\n')}</pre>`:''}
<h2>最近提醒</h2><div class="tbl"><table><tr><th>时间</th><th>内容</th></tr>${events.map(e => `<tr><td>${esc(when(e.at))}</td><td class="${e.level === 'error' ? 'error' : ''}"><b>${esc(e.title)}</b><br><small>${esc(e.message)}</small></td></tr>`).join('') || '<tr><td colspan="2">暂无</td></tr>'}</table></div>
<h2>最近笔记</h2><div class="tbl"><table><tr><th>品牌</th><th>笔记</th><th>发布</th><th>状态</th></tr>${notes.map(n => `<tr><td>${esc(n.brand)}</td><td><a href="${esc(n.url)}" target="_blank" rel="noreferrer">${esc(n.title || n.body.slice(0, 30) || n.noteId)}</a>${n.body ? `<br><small>${esc(n.body.slice(0, 80))}${n.body.length > 80 ? '…' : ''}</small>` : ''}</td><td>${esc(n.publishedAt ? when(n.publishedAt) : n.publishedRaw || '—')}</td><td>${esc(STATUS[n.pushStatus] ?? n.pushStatus)}</td></tr>`).join('') || '<tr><td colspan="4">暂无</td></tr>'}</table></div>
<h2>运行记录</h2><div class="tbl"><table><tr><th>开始</th><th>模式</th><th>账号 成功/失败</th><th>新笔记</th><th>推送</th><th>错误</th></tr>${runs.map(r => `<tr><td>${esc(when(r.startedAt))}</td><td>${esc(r.mode)}</td><td>${r.accountsOk} / ${r.accountsFailed}</td><td>${r.newNotes}</td><td>${r.pushed}</td><td class="error">${esc(r.error ?? '')}</td></tr>`).join('') || '<tr><td colspan="6">暂无</td></tr>'}</table></div>
</main></body></html>`;
  const file = join(cfg.dataDir, 'report.html');
  writeFileSync(file, html);
  return file;
}
