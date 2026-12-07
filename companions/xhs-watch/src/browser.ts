import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type BrowserContext, type Page } from 'playwright';
import type { Config } from './config.ts';
import { acquireProfileLock } from './profile-lock.ts';
import { GUARD_FN, LOGIN_FN, NOTE_FN, PROFILE_FN, type Guard, type NoteResult, type ProfileResult } from './extract/inpage.ts';

/** 打开专用的持久化浏览器配置（data/browser-profile），与日常用的 Chrome 完全分开。 */
export async function openBrowser(cfg: Config, opts: { headless?: boolean; handleSignals?: boolean } = {}): Promise<BrowserContext> {
  mkdirSync(cfg.profileDir, { recursive: true });
  const base = {
    chromiumSandbox: true,
    headless: opts.headless ?? cfg.headless,
    handleSIGINT: opts.handleSignals ?? true,
    handleSIGTERM: opts.handleSignals ?? true,
    viewport: { width: 1360, height: 900 },
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    ...(cfg.chromePath ? { executablePath: cfg.chromePath } : {}),
  };
  const release = acquireProfileLock(cfg.profileDir);
  try {
    // Never silently switch browser engines when a profile is busy or Chrome fails.
    const ctx = await chromium.launchPersistentContext(cfg.profileDir, {
      ...base, ...(!cfg.chromePath && cfg.browserChannel ? {channel:cfg.browserChannel} : {}),
    });
    ctx.once('close',release);
    const close=ctx.close.bind(ctx);
    ctx.close=async(...args:Parameters<typeof close>)=>{try{await close(...args);}finally{release();}};
    return ctx;
  } catch(e) {release();throw e;}
}

const call = <T>(page: Page, fn: string, ...args: unknown[]) =>
  page.evaluate(`(${fn})(window, document, ...${JSON.stringify(args)})`) as Promise<T>;

export const guard = (page: Page) => call<Guard>(page, GUARD_FN);
export const loggedIn = (page: Page) => call<boolean | null>(page, LOGIN_FN);
export const readProfile = (page: Page) => call<ProfileResult>(page, PROFILE_FN);
export const readNote = (page: Page, noteId: string) => call<NoteResult>(page, NOTE_FN, noteId);

/** 打开页面并等内容出现：轮询直到 ready() 为真、或页面被拦（登录/验证）、或超时。 */
export async function openAndWait<T>(page: Page, url: string, ready: () => Promise<T | null>, timeoutMs = 30_000, dwellMs = 0): Promise<{ guard: Guard; value: T | null }> {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45_000 });
  if (dwellMs > 0) await page.waitForTimeout(dwellMs);
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const g = await guard(page).catch(() => 'ok' as Guard);
    if (g !== 'ok') return { guard: g, value: null };
    const v = await ready().catch(() => null);
    if (v) return { guard: 'ok', value: v };
    if (Date.now() > deadline) return { guard: 'ok', value: null };
    await page.waitForTimeout(800);
  }
}

/** 存一份现场：HTML + 整页截图，页面改版时拿来对照修选择器。 */
export async function snapshot(cfg: Config, page: Page, label: string): Promise<string> {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const dir = join(cfg.dataDir, 'snapshots', `${stamp}-${label.replace(/[^\w一-龥-]+/g, '_').slice(0, 60)}`);
  mkdirSync(dir, { recursive: true });
  try { writeFileSync(join(dir, 'page.html'), await page.content()); } catch { /* 页面可能已关闭 */ }
  try { await page.screenshot({ path: join(dir, 'page.png'), fullPage: true }); } catch { /* 同上 */ }
  writeFileSync(join(dir, 'url.txt'), page.url());
  return dir;
}

export type SessionState = 'authenticated' | 'login-required' | 'blocked' | 'unknown';

/** Initial SSR loggedIn=false is not expiry. Wait for hydration; require positive evidence. */
export async function waitForSession(page:Page,opts:{timeoutMs?:number;settleMs?:number;pollMs?:number}={}):Promise<SessionState> {
  const start=Date.now(),deadline=start+(opts.timeoutMs??20000),settle=opts.settleMs??3000;
  let authenticatedSince:number|null=null,loginSince:number|null=null;
  while(Date.now()<deadline){
    const g=await guard(page).catch(()=>null);
    if(g==='blocked')return 'blocked';
    const now=Date.now();
    if(g==='login'){
      loginSince??=now;authenticatedSince=null;
      if(now-loginSince>=settle)return 'login-required';
    }else{
      loginSince=null;
      const logged=await loggedIn(page).catch(()=>null);
      const rendered=await page.evaluate(()=>!!document.body?.innerText.trim()).catch(()=>false);
      if(g==='ok'&&logged===true&&rendered){
        authenticatedSince??=now;
        if(now-authenticatedSince>=settle)return 'authenticated';
      }else authenticatedSince=null;
    }
    await page.waitForTimeout(opts.pollMs??500);
  }
  return 'unknown';
}

/** Closing the last login window on macOS may leave the browser process alive. */
export async function waitForLoginWindowClose(ctx:BrowserContext){
  await new Promise<void>(resolve=>{
    let finished=false;
    const finish=()=>{if(finished)return;finished=true;clearInterval(timer);resolve();};
    const timer=setInterval(()=>{if(!ctx.pages().length)void ctx.close().finally(finish);},300);
    ctx.once('close',finish);
    if(!ctx.pages().length)void ctx.close().finally(finish);
  });
}
