import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';

export interface Account { brand: string; entityId: string; profileUrl: string }

export interface Config {
  root: string;
  dataDir: string;
  profileDir: string;
  homeUrl: string;
  allowedHosts: string[];
  ingestUrl: string;
  ingestToken: string;
  ingestTarget: 'aihot' | 'auspex';
  maxDetailPerDay: number;
  lookbackDays: number;
  firstRunDetails: number;
  jitterMinutes: number;
  scheduleTimes: string[];
  browserChannel: string;
  chromePath: string;
  headless: boolean;
  notifyOnNew: boolean;
  webhookUrl: string;
  webhookKind: 'feishu' | 'wecom' | 'plain';
  /** 所有等待时间乘以这个系数；只给测试用（XHS_TIME_SCALE=0.001） */
  timeScale: number;
  accounts: Account[];
}

const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) ? Number(v) : d);
const bool = (v: string | undefined, d: boolean) => (v === undefined || v === '' ? d : /^(1|true|yes)$/i.test(v));

/** 读取 .env（不覆盖已存在的环境变量）和 accounts.yaml。 */
export function loadConfig(root?: string, env: NodeJS.ProcessEnv = process.env): Config {
  root = resolve(root || env.XHS_ROOT || fileURLToPath(new URL('../', import.meta.url)));
  const envFile = resolve(root, env.XHS_ENV_FILE || '.env');
  if (existsSync(envFile)) {
    for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (m && env[m[1]] === undefined) env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
    }
  }
  const dataDir = resolve(root, env.XHS_DATA_DIR || 'data');
  const allowedHosts = (env.XHS_ALLOWED_HOSTS || 'www.xiaohongshu.com,xiaohongshu.com').split(',').map(s => s.trim()).filter(Boolean);
  const accountsFile = resolve(root, env.XHS_ACCOUNTS_FILE || 'accounts.yaml');
  const accounts = existsSync(accountsFile) ? parseAccounts(readFileSync(accountsFile, 'utf8'), allowedHosts) : [];
  const kind = (env.WEBHOOK_KIND || 'feishu').toLowerCase();
  const ingestTarget = env.INGEST_TARGET || (env.AUSPEX_INGEST_URL ? 'auspex' : 'aihot');
  if (!['auspex', 'aihot'].includes(ingestTarget)) throw new Error('INGEST_TARGET 只能是 auspex 或 aihot');
  return {
    root,
    dataDir,
    profileDir: resolve(dataDir, 'browser-profile'),
    homeUrl: env.XHS_HOME_URL || 'https://www.xiaohongshu.com/explore',
    allowedHosts,
    ingestTarget: ingestTarget as 'aihot' | 'auspex',
    ingestUrl: (ingestTarget === 'auspex' ? env.AUSPEX_INGEST_URL : env.AIHOT_INGEST_URL) || '',
    ingestToken: (ingestTarget === 'auspex' ? env.AUSPEX_INGEST_TOKEN : env.AIHOT_INGEST_TOKEN) || '',
    maxDetailPerDay: num(env.MAX_DETAIL_PER_DAY, 80),
    lookbackDays: num(env.LOOKBACK_DAYS, 7),
    firstRunDetails: num(env.FIRST_RUN_DETAILS, 5),
    jitterMinutes: num(env.SCHEDULE_JITTER_MINUTES, 15),
    scheduleTimes: (env.SCHEDULE_TIMES || '09:40,14:40,21:40').split(',').map(s => s.trim()).filter(s => /^\d{2}:\d{2}$/.test(s)),
    browserChannel: env.BROWSER_CHANNEL ?? 'chrome',
    chromePath: env.CHROME_PATH || '',
    headless: bool(env.HEADLESS, false),
    notifyOnNew: bool(env.NOTIFY_ON_NEW, true),
    webhookUrl: env.WEBHOOK_URL || '',
    webhookKind: kind === 'wecom' || kind === 'plain' ? kind : 'feishu',
    timeScale: num(env.XHS_TIME_SCALE, 1),
    accounts,
  };
}

/** 校验账号清单：只允许小红书主页地址，entityId 只能是小写字母数字和短横线。 */
export function parseAccounts(text: string, allowedHosts: string[]): Account[] {
  const list = parseYaml(text);
  if (!Array.isArray(list)) throw new Error('accounts.yaml 应该是一个列表');
  const seen = new Set<string>();
  return list.map((a, i) => {
    const where = `accounts.yaml 第 ${i + 1} 项`;
    if (!a || typeof a.brand !== 'string' || typeof a.entityId !== 'string' || typeof a.profileUrl !== 'string') throw new Error(`${where} 缺少 brand / entityId / profileUrl`);
    if (!/^[a-z0-9-]{1,60}$/.test(a.entityId)) throw new Error(`${where} 的 entityId 只能用小写字母、数字和短横线`);
    if (seen.has(a.entityId)) throw new Error(`${where} 的 entityId 重复：${a.entityId}`);
    seen.add(a.entityId);
    let url: URL;
    try { url = new URL(a.profileUrl); } catch { throw new Error(`${where} 的 profileUrl 不是合法地址`); }
    if (!allowedHosts.includes(url.host) || !url.pathname.startsWith('/user/profile/')) throw new Error(`${where} 的 profileUrl 必须是小红书账号主页（/user/profile/…）`);
    url.search = '';
    url.hash = '';
    return { brand: a.brand.trim(), entityId: a.entityId, profileUrl: url.toString() };
  });
}
