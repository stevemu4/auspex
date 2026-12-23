import {revisitSlots} from "./revisit-budget.ts";
import {recordLikes,revisits,focusAccounts} from "./trend-store.ts";
import {classifyVisible,saveAvatar} from "./trend-capture.ts";
import { join } from 'node:path';
import {writeFileSync} from 'node:fs';
import type { Page } from 'playwright';
import { loadConfig, type Account, type Config } from './config.ts';
import { openAndWait, openBrowser, waitForSession, readNote, readProfile, snapshot } from './browser.ts';
import { cleanDesc, type ProfileResult } from './extract/inpage.ts';
import { notify } from './notify.ts';
import { verifiedBatch } from "./source-check.ts";
import { pushNotes } from './push.ts';
import { writeReport } from './report.ts';
import { Store, type NoteRecord } from './store.ts';
import { fromTimestamp, parseCount, parsePublished, shanghaiDate } from './time.ts';

export interface RunOptions { dry?: boolean; scheduled?: boolean; only?: string; headless?: boolean; detailLimit?: number; profileDwellMs?: number }
export interface RunSummary { mode: string; accountsOk: number; accountsFailed: number; newNotes: NoteRecord[]; pushed: number; error: string | null; aborted: boolean; detailsLimited: boolean }

const rand = (min: number, max: number) => min + Math.random() * (max - min);

/** 一次巡检。返回汇总；被登录墙/安全验证拦住时 aborted=true。 */
export async function runOnce(cfg: Config, opts: RunOptions = {}): Promise<RunSummary> {
  const mode = opts.dry ? 'dry' : opts.scheduled ? 'scheduled' : 'once';
  const pause = (minS: number, maxS: number) => new Promise(r => setTimeout(r, rand(minS, maxS) * 1000 * cfg.timeScale));
  const nowIso = () => new Date().toISOString();
  const accounts = cfg.accounts.filter(a => !opts.only || a.entityId === opts.only);
  if (!accounts.length) throw new Error(opts.only ? `accounts.yaml 里没有 ${opts.only}` : '还没有配置账号：复制 accounts.example.yaml 为 accounts.yaml 并填写');

  // dry 模式用内存库：不把笔记记成「已见」，以免之后正式运行时漏推
  const store = new Store(opts.dry ? ':memory:' : join(cfg.dataDir, 'xhs.db'));
  const company=cfg.ingestUrl==="http://127.0.0.1:39763/api/ingest/xhs";
  const persist = opts.dry ? null : store;
  const runId = store.startRun(mode, nowIso());
  const summary: RunSummary = { mode, accountsOk: 0, accountsFailed: 0, newNotes: [], pushed: 0, error: null, aborted: false, detailsLimited: false };

  if (opts.scheduled && cfg.jitterMinutes > 0) {
    const wait = rand(0, cfg.jitterMinutes * 60);
    console.log(`定时启动，随机等待 ${Math.round(wait / 60)} 分钟`);
    await new Promise(r => setTimeout(r, wait * 1000 * cfg.timeScale));
  }

  let ctx: Awaited<ReturnType<typeof openBrowser>>;
  try { ctx = await openBrowser(cfg, { headless: opts.headless }); } catch(e) {
    summary.error=e instanceof Error&&e.message==='BROWSER_PROFILE_IN_USE'?'BROWSER_PROFILE_IN_USE':'BROWSER_START_FAILED'; summary.aborted=true;
    store.finishRun(runId,{finishedAt:nowIso(),accountsOk:0,accountsFailed:0,newNotes:0,pushed:0,error:summary.error});
    if(persist)writeReport(cfg,store); store.close();
    await notify(cfg,'error','巡检暂未启动',summary.error==='BROWSER_PROFILE_IN_USE'?'专用登录窗口或另一轮巡检正在使用登录资料；本次跳过，不需要重新登录。':'浏览器启动失败，请检查安装；不能据此判断登录过期。',{dedupeKey:summary.error});
    return summary;
  }
  const page = ctx.pages()[0] ?? (await ctx.newPage());
  const stop = async (reason: string, p: Page, label: string) => {
    const dir = "已记录状态";
    if(reason.includes("安全验证") && cfg.ingestUrl==="http://127.0.0.1:39763/api/ingest/xhs")persist?.db.prepare("UPDATE xhs_quota SET daily_limit=90 WHERE id=1 AND daily_limit=120").run();
    summary.error = reason;
    summary.aborted = true;
    const advice=reason==='需要登录'?'请使用登录助手恢复登录。':reason.includes('安全验证')?'本轮已停止，没有继续请求；请稍后检查专用浏览器中的提示，不代表登录已丢失。':'未确认登录状态，先检查页面加载和网络，不需要立即重新登录。';
    await notify(cfg, 'error', '巡检已停止', `${reason}。${advice}现场快照：${dir}`,{dedupeKey:reason});
  };

  try {
    // 1. 登录检查
    await page.goto(cfg.homeUrl,{waitUntil:'domcontentloaded',timeout:45000});
    const session=await waitForSession(page);
    if(!opts.dry)writeFileSync(join(cfg.dataDir,'session-health.json'),JSON.stringify({checkedAt:nowIso(),state:session,checkedAfterBrowserRestart:true}),{mode:0o600});
    if(session!=='authenticated')await stop(session==='login-required'?'需要登录':session==='blocked'?'遇到安全验证或访问受限':'页面尚未能确认登录状态',page,'home');

    let opened = 0;
    const trendsOn=!!persist && company;
    const freshLimit=opts.detailLimit??Infinity;
    const lookbackMs = cfg.lookbackDays * 86400_000;
    const shuffled = [...accounts].sort(() => Math.random() - 0.5);

    for (const [i, acc] of shuffled.entries()) {
      if (summary.aborted) break;
      if (i > 0) await pause(20, 60);
      let lastCount: string | null = null;
      const profileId = new URL(acc.profileUrl).pathname.split('/')[3];
      const res = await openAndWait<ProfileResult>(page, acc.profileUrl, async () => {
        const r = await readProfile(page);
        if (r.profileId === profileId && r.followersRaw) lastCount = r.followersRaw;
        return r.notes.length && (!trendsOn || r.profileId===profileId) ? r : null;
      }, 30_000, opts.profileDwellMs);
      if (res.guard !== 'ok') { await stop(res.guard === 'login' ? '需要登录' : '遇到安全验证或访问受限', page, acc.entityId); break; }
      if (lastCount) persist?.recordFollowers(profileId, acc.entityId, acc.brand, nowIso(), lastCount);
      if (!res.value) {
        summary.accountsFailed++;
        persist?.db.prepare("INSERT OR IGNORE INTO run_unread_brands(run_id,brand) VALUES(?,?)").run(runId, acc.brand);
        const dir = await snapshot(cfg, page, `${acc.entityId}-empty`);
        console.log(`${acc.brand}：主页上没读到笔记，已存快照 ${dir}`);
        continue;
      }
      summary.accountsOk++;
      if(trendsOn && res.value.profileId===profileId){
        const at=nowIso();
        recordLikes(store.db,profileId,acc.brand,res.value.notes,at);
        await saveAvatar(page,store.db,acc.brand,cfg.dataDir,at).catch(()=>{});
      }
      const cards = res.value.notes.filter(c => c.href);
      const fresh = cards.filter(c => !store.hasNote(c.noteId));
      const firstTime = !store.accountKnown(acc.entityId);
      // 首次巡检：只打开前几篇非置顶笔记，其余记为基线，不补历史
      const toOpen = firstTime ? fresh.filter(c => !c.sticky).slice(0, cfg.firstRunDetails) : fresh;
      if (firstTime) for (const c of fresh) if (!toOpen.includes(c)) store.markSeen(c.noteId, acc.entityId, acc.brand, c.href!, c.title, 'skipped_baseline', nowIso());
      console.log(`${acc.brand}：可见 ${cards.length} 篇，新 ${fresh.length} 篇，打开 ${toOpen.length} 篇${firstTime ? '（首次巡检）' : ''}`);

      for (const card of toOpen) {
        if (opened >= freshLimit || store.detailOpens(shanghaiDate(Date.now())) >= store.dailyDetailLimit(cfg.maxDetailPerDay)) {
          summary.detailsLimited = true;
          console.log("本次可用详情次数已用完，继续巡检其他品牌主页");
          break;
        }
        await pause(5, 15);
        const tab = await ctx.newPage();
        try {
          if (!store.reserveDetailOpen(shanghaiDate(Date.now()), cfg.maxDetailPerDay)) {
            summary.detailsLimited = true;
            break;
          }
          opened++;
          const r = await openAndWait(tab, card.href!, async () => {
            const n = await readNote(tab, card.noteId);
            return n.title || n.desc ? n : null;
          }, 20_000);
          if (r.guard !== 'ok') { await stop(r.guard === 'login' ? '需要登录' : '遇到安全验证或访问受限', tab, `${acc.entityId}-note`); break; }
          if (!r.value) { const dir = trendsOn ? "未保存页面内容" : await snapshot(cfg, tab, `${acc.entityId}-${card.noteId}`); console.log(`  笔记 ${card.noteId} 没读到内容，已存快照 ${dir}`); continue; }
          const n = r.value;
          if(trendsOn && (!profileId||n.authorId!==profileId)){
            // Do not create a branded record or send uncertain material for analysis.
            summary.error ||= "笔记作者待核";
            console.log("作者与目标账号未核实，暂不接收",card.noteId);
            continue;
          }
          const pub = fromTimestamp(n.timeMs) ?? parsePublished(n.dateText);
          const old = pub ? Date.now() - Date.parse(pub.iso) > lookbackMs : card.sticky;
          const rec: NoteRecord = {
            noteId: card.noteId, account: acc.entityId, brand: acc.brand, url: card.href!,
            title: n.title || card.title, body: cleanDesc(n.desc), tags: n.tags, images: n.images,
            publishedRaw: n.dateText, publishedAt: pub?.iso ?? null, precision: pub?.precision ?? null,
            likes: parseCount(n.likes), collects: parseCount(n.collects), comments: parseCount(n.comments),
            firstSeenAt: nowIso(), pushedAt: null, pushStatus: old ? 'skipped_old' : 'pending',
          };
          store.saveNote(trendsOn?{...rec,verifiedProfile:profileId}:rec);
          if(trendsOn && !old && focusAccounts.includes(acc.entityId))await classifyVisible(tab,store.db,cfg,rec.noteId,acc.entityId).catch(()=>{});
          if (!old) summary.newNotes.push(rec);
          console.log(`  ${old ? '（太旧，不推）' : '新'} ${rec.title}  ${rec.publishedAt ?? rec.publishedRaw}`);
        } finally {
          await tab.close().catch(() => {});
        }
        if (summary.aborted) break;
      }
      if (summary.aborted) break;
    }
    if(trendsOn && opts.scheduled && !summary.aborted){
      const allowed=new Set(cfg.accounts.map(a=>a.entityId));
      const extra=revisitSlots(store.dailyDetailLimit(cfg.maxDetailPerDay));
      // Re-read published links only for active accounts, within the daily reservation limit.
      const due=revisits(store.db,nowIso(),extra);
      const retry=store.db.prepare(`SELECT n.note_id,n.account,n.url,0 hour FROM comment_batches c JOIN notes n USING(note_id) WHERE c.state='pending' AND julianday(?)-julianday(c.at)>1.0/24 AND julianday(?)-julianday(n.first_seen_at)<7 ORDER BY c.at LIMIT ?`).all(nowIso(),nowIso(),extra) as typeof due;
      const seen=new Set<string>();
      const queue=[...due,...retry].filter(row=>{if(seen.has(row.note_id))return false;seen.add(row.note_id);return true}).slice(0,extra);
      for(const row of queue){
        if(!focusAccounts.includes(row.account)||!allowed.has(row.account))continue;
        let u:URL;try{u=new URL(row.url)}catch{continue}
        if(u.origin!=="https://www.xiaohongshu.com" || !u.pathname.split("/").includes(row.note_id))continue;
        if(!store.reserveDetailOpen(shanghaiDate(Date.now()),cfg.maxDetailPerDay))break;
        const tab=await ctx.newPage();
        try{
          const r=await openAndWait(tab,u.href,async()=>{const n=await readNote(tab,row.note_id);return n.title||n.desc?n:null},20000);
          if(r.guard!=="ok"){await stop(r.guard==="login"?"需要登录":"遇到安全验证或访问受限",tab,row.account);break}
          if(!r.value)continue;
          const n=r.value;
          if(!cfg.accounts.some(a=>a.entityId===row.account && new URL(a.profileUrl).pathname.split("/")[3]===n.authorId))continue;
          if(row.hour)store.db.prepare("INSERT OR IGNORE INTO note_snapshots VALUES(?,?,?,?,?,?)").run(row.note_id,row.hour,nowIso(),parseCount(n.likes),parseCount(n.collects),parseCount(n.comments));
          await classifyVisible(tab,store.db,cfg,row.note_id,row.account).catch(()=>{});
        }finally{await tab.close().catch(()=>{})}
      }
    }
  } catch (e) {
    summary.error = (e as Error).message;
    await notify(cfg, 'error', '巡检出错', summary.error);
  } finally {
    await ctx.close().catch(() => {});
  }

  // 2. 推送（含之前失败待补推的）
  if (!opts.dry && cfg.ingestUrl && cfg.ingestToken) {
    const all=store.toPush();
    const pending=company?verifiedBatch(store.db,all,cfg.accounts):all;
    if(all.length!==pending.length)summary.error ||= "笔记作者待核";
    if (pending.length) {
      const results = await pushNotes(pending, { target: cfg.ingestTarget, url: cfg.ingestUrl, token: cfg.ingestToken, timeScale: cfg.timeScale, log: console.log });
      for (const r of results) store.setPushResult(r.noteId, r.status, r.status === 'ok' ? nowIso() : null, r.permanent===true);
      summary.pushed = results.filter(r => r.status === 'ok').length;
      const failed = results.filter(r => r.status === 'failed').length;
      if (failed) {
        summary.error ||= `${failed} 条笔记推送失败`;
        await notify(cfg, 'warn', '有笔记没推送成功', `${failed} 条推送到 ${cfg.ingestTarget === 'auspex' ? 'AUSPEX' : 'AIHOT'} 失败，临时故障将重试，隔离记录请查看巡检报告`);
      }
    }
  }

  const isolated = store.quarantinedPushes().length;
  if (isolated) summary.error ||= `有 ${isolated} 条笔记隔离待核，详见巡检报告`;
  // 3. 健康检查与提醒
  if (!summary.aborted && !summary.error && summary.accountsOk === 0) {
    summary.error = '所有账号都没读到笔记';
    await notify(cfg, 'error', '可能是小红书页面改版了', '所有账号主页都没读到笔记，快照在 data/snapshots/ 里，拿给 Codex 对照修改 src/extract/inpage.ts');
  } else if (!summary.aborted && summary.newNotes.length && cfg.notifyOnNew && !opts.dry) {
    const brands = [...new Set(summary.newNotes.map(n => n.brand))].join('、');
    await notify(cfg, 'info', `${summary.newNotes.length} 条新笔记`, `${brands}。打开 data/report.html 查看`);
  }
  store.finishRun(runId, { finishedAt: nowIso(), accountsOk: summary.accountsOk, accountsFailed: summary.accountsFailed, newNotes: summary.newNotes.length, pushed: summary.pushed, error: summary.error });
  if (persist && summary.error && !summary.aborted && store.consecutiveFailures() >= 2) {
    await notify(cfg, 'error', '连续多次巡检失败', `最近一次：${summary.error}`);
  }
  if (persist) writeReport(cfg, store);
  store.close();
  return summary;
}

// —— 命令行入口 ——
if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('run.ts')) {
  const args = process.argv.slice(2);
  const only = args.includes('--account') ? args[args.indexOf('--account') + 1] : undefined;
  const cfg = loadConfig();
  runOnce(cfg, { dry: args.includes('--dry'), scheduled: args.includes('--scheduled'), only, headless: args.includes('--headless') ? true : undefined })
    .then(s => {
      if (s.mode === 'dry') console.log(JSON.stringify(s.newNotes, null, 2));
      console.log(`完成：账号成功 ${s.accountsOk}，失败 ${s.accountsFailed}，新笔记 ${s.newNotes.length}，推送 ${s.pushed}${s.error ? `，错误：${s.error}` : ''}`);
      if (s.mode !== 'dry') console.log(`状态页：${join(cfg.dataDir, 'report.html')}`);
      process.exit(s.aborted ? 2 : s.error ? 1 : 0);
    })
    .catch(e => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
}

export type { Account };
