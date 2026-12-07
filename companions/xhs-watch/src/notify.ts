import { execFile } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import type { Config } from './config.ts';

export type Level = 'info' | 'warn' | 'error';
export interface StatusEvent { at: string; level: Level; title: string; message: string }

/**
 * 提醒：
 * 1. 写进 data/status.json（本地状态页读它）；
 * 2. 弹系统通知（macOS / Windows / Linux）；
 * 3. 配了 WEBHOOK_URL 才额外推一份到群机器人。
 * 任何一步失败都不影响巡检本身。
 */
export async function notify(cfg: Config, level: Level, title: string, message: string, opts: { desktop?: boolean; dedupeKey?: string; now?: number } = {}) {
  const ev: StatusEvent = { at: new Date().toISOString(), level, title, message };
  appendStatus(cfg.dataDir, ev);
  const prefix = level === 'error' ? '⚠️ ' : '';
  console.log(`[${level}] ${title} — ${message}`);
  if(opts.dedupeKey && !claimNotification(cfg.dataDir,opts.dedupeKey,opts.now??Date.now()))return;
  if (opts.desktop !== false) await desktopNotify(`${prefix}xhs-watch：${title}`, message).catch(() => {});
  if (cfg.webhookUrl) await webhook(cfg, `${prefix}xhs-watch：${title}\n${message}`).catch(e => console.log(`群机器人发送失败：${(e as Error).message}`));
}

export function readStatus(dataDir: string): StatusEvent[] {
  const file = join(dataDir, 'status.json');
  if (!existsSync(file)) return [];
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return []; }
}
function appendStatus(dataDir: string, ev: StatusEvent) {
  mkdirSync(dataDir, { recursive: true });
  const list = [ev, ...readStatus(dataDir)].slice(0, 100);
  writeFileSync(join(dataDir, 'status.json'), JSON.stringify(list, null, 2));
}

function run(cmd: string, args: string[], env?: NodeJS.ProcessEnv) {
  return new Promise<void>((resolve, reject) => execFile(cmd, args, { timeout: 10_000, env: { ...process.env, ...env } }, err => (err ? reject(err) : resolve())));
}

/** 系统通知。文字一律通过参数或环境变量传，不拼进命令行。 */
export async function desktopNotify(title: string, message: string) {
  const t = title.slice(0, 120), m = message.slice(0, 300);
  if (process.platform === 'darwin') {
    await run('osascript', ['-e', 'on run argv', '-e', 'display notification (item 2 of argv) with title (item 1 of argv)', '-e', 'end run', t, m]);
  } else if (process.platform === 'win32') {
    const ps = `
$t = $env:XHS_NOTIFY_TITLE; $m = $env:XHS_NOTIFY_MESSAGE
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
$xml = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)
$texts = $xml.GetElementsByTagName('text')
$texts.Item(0).AppendChild($xml.CreateTextNode($t)) | Out-Null
$texts.Item(1).AppendChild($xml.CreateTextNode($m)) | Out-Null
$appId = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe'
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($appId).Show([Windows.UI.Notifications.ToastNotification]::new($xml))`;
    await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { XHS_NOTIFY_TITLE: t, XHS_NOTIFY_MESSAGE: m });
  } else {
    await run('notify-send', [t, m]);
  }
}

async function webhook(cfg: Config, text: string) {
  const body = cfg.webhookKind === 'feishu' ? { msg_type: 'text', content: { text } }
    : cfg.webhookKind === 'wecom' ? { msgtype: 'text', text: { content: text } }
    : { text };
  const res = await fetch(cfg.webhookUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

/** Keep every status record, but alert about an unchanged session problem at most once per day. */
export function claimNotification(dataDir:string,key:string,now=Date.now()) {
  mkdirSync(dataDir,{recursive:true});const file=join(dataDir,'notification-times.json');
  let seen:Record<string,number>={};try{seen=JSON.parse(readFileSync(file,'utf8'));}catch{}
  const id=createHash('sha256').update(key).digest('hex');
  if(seen[id]!==undefined&&now-seen[id]<86400000)return false;
  seen=Object.fromEntries(Object.entries(seen).filter(([,at])=>now-at<7*86400000));seen[id]=now;
  writeFileSync(file,JSON.stringify(seen),{mode:0o600});return true;
}
