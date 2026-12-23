import type { NoteRecord, PushStatus } from './store.ts';

export interface PushOptions {
  target?: 'aihot' | 'auspex';
  url: string;
  token: string;
  /** 等待时间系数，测试用 */
  timeScale?: number;
  fetchImpl?: typeof fetch;
  log?: (msg: string) => void;
}
export interface PushOutcome { noteId: string; status: PushStatus; permanent?: boolean }

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

/** 一条笔记 → AIHOT 推送条目。body / images / tags 需要 AIHOT 侧支持，旧版会忽略这些字段。 */
export function toIngestItem(n: NoteRecord) {
  const title = n.title.trim() || n.body.replace(/\s+/g, ' ').trim().slice(0, 30) || '（无标题笔记）';
  return {
    title,
    url: n.url,
    ...(n.publishedAt ? { publishedAt: n.publishedAt } : {}),
    author: n.brand,
    ...(n.body ? { body: n.body.slice(0, 20000) } : {}),
    ...(n.images.length ? { images: n.images.slice(0, 9) } : {}),
    ...(n.tags.length ? { tags: n.tags.slice(0, 20) } : {}),
    raw: {
      xhs: {
        noteId: n.noteId, publishedRaw: n.publishedRaw, precision: n.precision,
        likes: n.likes, collects: n.collects, comments: n.comments, capturedAt: n.firstSeenAt,
      },
    },
  };
}

/**
 * 按账号分组、每批最多 50 条推给 AIHOT。
 * 429 按 Retry-After 等待后重试；409（信源被暂停）跳过；其他失败指数退避重试 3 次，仍失败标记 failed 等下次补推。
 */
export async function pushNotes(notes: NoteRecord[], opts: PushOptions): Promise<PushOutcome[]> {
  if (opts.target === 'auspex') return pushAuspex(notes, opts);
  const f = opts.fetchImpl ?? fetch, scale = opts.timeScale ?? 1, log = opts.log ?? (() => {});
  const byAccount = new Map<string, NoteRecord[]>();
  for (const n of notes) byAccount.set(n.account, [...(byAccount.get(n.account) ?? []), n]);
  const out: PushOutcome[] = [];
  for (const [account, list] of byAccount) {
    for (let i = 0; i < list.length; i += 50) {
      const batch = list.slice(i, i + 50);
      const body = JSON.stringify({ sourceId: `xhs-${account}`, sourceName: `小红书：${batch[0].brand}`, items: batch.map(toIngestItem) });
      let status: PushStatus = 'failed';
      for (let attempt = 0; attempt < 4; attempt++) {
        let res: Response | null = null;
        try {
          res = await f(opts.url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${opts.token}` }, body, signal: AbortSignal.timeout(30_000) });
        } catch (e) {
          log(`推送 ${account} 网络错误：${(e as Error).message}`);
        }
        if (res?.ok) { status = 'ok'; break; }
        if (res?.status === 409) { status = 'skipped_paused'; log(`AIHOT 里信源 xhs-${account} 已暂停，跳过`); break; }
        if (res && [400, 401, 403, 413].includes(res.status)) { log(`推送 ${account} 被拒绝（${res.status}）：${(await res.text().catch(() => '')).slice(0, 200)}`); break; }
        if (attempt === 3) break;
        const retryAfter = res?.status === 429 ? Math.min(120, Number(res.headers.get('retry-after')) || 60) * 1000 : 1000 * 2 ** attempt;
        log(`推送 ${account} ${res ? `返回 ${res.status}` : '失败'}，${Math.round(retryAfter / 1000)} 秒后重试`);
        await sleep(retryAfter * scale);
      }
      for (const n of batch) out.push({ noteId: n.noteId, status });
    }
  }
  return out;
}

export function toAuspexItem(n: NoteRecord) {
  return {
    noteId: n.noteId, account: n.account, brand: n.brand,
    url: `https://www.xiaohongshu.com/explore/${n.noteId}`,
    title: n.title.trim() || n.body.replace(/\s+/g, ' ').trim().slice(0, 30) || '（无标题笔记）',
    body: n.body.slice(0, 20000), tags: n.tags.slice(0, 20), images: n.images.slice(0, 9),
    publishedAt: n.publishedAt, publishedRaw: n.publishedRaw, precision: n.precision,
    capturedAt: n.firstSeenAt, likes: n.likes, collects: n.collects, comments: n.comments,
  };
}

async function pushAuspex(notes: NoteRecord[], opts: PushOptions): Promise<PushOutcome[]> {
  const fetcher = opts.fetchImpl ?? fetch, outcomes: PushOutcome[] = [];
  const destination = new URL(opts.url);
  if (destination.protocol !== 'https:' && !(destination.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(destination.hostname))) {
    throw new Error('AUSPEX 推送必须使用 HTTPS（本机预览除外）');
  }
  let denied = false;
  for (const n of notes) {
    let status: PushStatus = 'failed';
    if (denied) break;
    let permanent = false;
    for (let attempt = 0; attempt < 4; attempt++) {
      let response: Response | null = null;
      try {
        response = await fetcher(opts.url, {
          method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30_000),
          headers: { 'content-type': 'application/json', authorization: `Bearer ${opts.token}` },
          body: JSON.stringify(toAuspexItem(n)),
        });
        if (response.ok) {
          const receipt = await response.json() as Record<string, unknown>;
          if (receipt.ok === true && receipt.noteId === n.noteId && receipt.jobId === `xhs-${n.noteId}` && ['accepted', 'duplicate'].includes(String(receipt.status))) status = 'ok';
          else opts.log?.(`AUSPEX 未返回有效接收回执：${n.noteId}`);
          break;
        }
      } catch { opts.log?.(`AUSPEX 推送未取得有效回执：${n.noteId}`); }
      if (response && [400, 401, 403, 404, 409, 413, 503].includes(response.status)) {
        opts.log?.(`AUSPEX 拒绝接收（${response.status}）：${n.noteId}`);
        permanent = [400,409,413].includes(response.status);
        denied = [401, 404, 503].includes(response.status);
        break;
      }
      if (attempt === 3) break;
      const delay = response?.status === 429 ? Math.min(120, Number(response.headers.get('retry-after')) || 60) * 1000 : 1000 * 2 ** attempt;
      await sleep(delay * (opts.timeScale ?? 1));
    }
    outcomes.push({ noteId: n.noteId, status, permanent });
  }
  return outcomes;
}
