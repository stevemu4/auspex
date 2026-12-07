/**
 * 端到端：真实 Chromium + 本地假的「小红书」页面 + 假的 AIHOT 推送接口。
 * 假页面按 src/extract/inpage.ts 设想的结构搭建，所以它验证的是整套流程（登录检查、首轮基线、
 * 去重、太旧不推、推送、拦截即停），不能代替在真实小红书上跑一次。
 * 需要能启动 Chromium：设 CHROME_PATH，或先 npx playwright install chromium。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../src/config.ts';
import { runOnce } from '../src/run.ts';

const id = (n: number) => `bbbbbbbbbbbbbbbbbbbbbb${String(n).padStart(2, '0')}`;
const H = 3600_000;
interface FakeNote { id: string; title: string; ageMs: number; sticky?: boolean }
const state = {
  loggedIn: true,
  blockProfile: false,
  failPush: false,
  notes: [
    { id: id(0), title: '置顶：品牌故事', ageMs: 200 * 24 * H, sticky: true },
    { id: id(1), title: '桂花乌龙今日上新', ageMs: 2 * H },
    { id: id(2), title: '去年的联名回顾', ageMs: 30 * 24 * H },
    { id: id(3), title: '更早的一篇', ageMs: 40 * 24 * H },
  ] as FakeNote[],
};
const ref = (v: unknown) => ({ __v_isRef: true, _rawValue: v, _value: v });
const page = (title: string, st: unknown, body: string) =>
  `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title><script>window.__INITIAL_STATE__=${JSON.stringify(st)}</script></head><body>${body}</body></html>`;

function fakeXhs(): Server {
  return createServer((req, res) => {
    const url = new URL(req.url!, 'http://x');
    const send = (html: string) => res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(html);
    if (url.pathname === '/explore') return send(page('首页', { user: { loggedIn: ref(state.loggedIn) } }, state.loggedIn ? '<div>推荐</div>' : '<div class="login-container">手机号登录 获取验证码</div>'));
    if (url.pathname === '/user/profile/u1') {
      if (state.blockProfile) return send(page('验证', {}, '<div>请完成安全验证</div>'));
      const cards = state.notes.map(n => ({ id: n.id, noteCard: { noteId: n.id, displayTitle: n.title, interactInfo: { sticky: !!n.sticky, likedCount: '10' } } }));
      const links = state.notes.map(n => `<section class="note-item"><a href="/explore/${n.id}"></a><a href="/user/profile/u1/${n.id}?xsec_token=tok${n.id.slice(-2)}&xsec_source=pc_user"><span class="title">${n.title}</span></a></section>`).join('');
      return send(page('主页', { user: { loggedIn: ref(true), notes: ref([cards, [], []]) } }, links));
    }
    const m = url.pathname.match(/^\/user\/profile\/u1\/([0-9a-f]{24})$/);
    const n = m && state.notes.find(x => x.id === m[1]);
    if (n) {
      if (!url.searchParams.get('xsec_token')) return res.writeHead(404).end();
      const note = { noteId: n.id, title: n.title, desc: `${n.title}，到店可领周边 #秋天的第一杯[话题]#`, time: Date.now() - n.ageMs,
        tagList: [{ name: '秋天的第一杯' }], imageList: [{ urlDefault: `https://img.example/${n.id}.jpg` }],
        interactInfo: { likedCount: '1.2万', collectedCount: '300', commentCount: '45' }, user: { nickname: '测试茶' } };
      return send(page(n.title, { note: { noteDetailMap: { [n.id]: { note } } } }, `<div id="detail-title">${n.title}</div><span class="date">编辑于 1 小时前 上海</span>`));
    }
    res.writeHead(404).end();
  });
}

const pushed: { sourceId: string; items: { title: string; url: string; body?: string; publishedAt?: string; images?: string[]; tags?: string[] }[] }[] = [];
function fakeAihot(): Server {
  return createServer((req, res) => {
    let data = '';
    req.on('data', c => (data += c));
    req.on('end', () => {
      if (req.headers.authorization !== 'Bearer test-token-0123456789') return res.writeHead(401).end();
      if (state.failPush) return res.writeHead(503).end();
      pushed.push(JSON.parse(data));
      res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
    });
  });
}
const listen = (s: Server) => new Promise<number>(r => s.listen(0, '127.0.0.1', () => r((s.address() as { port: number }).port)));

test('端到端：首轮基线 → 增量 → 推送 → 被拦即停', { timeout: 120_000 }, async () => {
  const xhs = fakeXhs(), aihot = fakeAihot();
  const [xp, ap] = [await listen(xhs), await listen(aihot)];
  const dir = mkdtempSync(join(tmpdir(), 'xhs-e2e-'));
  writeFileSync(join(dir, 'accounts.yaml'), `- brand: 测试茶\n  entityId: testtea\n  profileUrl: http://127.0.0.1:${xp}/user/profile/u1\n`);
  const env: NodeJS.ProcessEnv = {
    XHS_ENV_FILE: join(dir, 'none.env'), XHS_DATA_DIR: join(dir, 'data'), XHS_ACCOUNTS_FILE: join(dir, 'accounts.yaml'),
    XHS_HOME_URL: `http://127.0.0.1:${xp}/explore`, XHS_ALLOWED_HOSTS: `127.0.0.1:${xp}`,
    AIHOT_INGEST_URL: `http://127.0.0.1:${ap}/api/ingest/items`, AIHOT_INGEST_TOKEN: 'test-token-0123456789',
    CHROME_PATH: process.env.CHROME_PATH ?? '', HEADLESS: 'true', XHS_TIME_SCALE: '0.001', FIRST_RUN_DETAILS: '2', NOTIFY_ON_NEW: 'true',
  };
  const cfg = loadConfig(dir, env);
  try {
    // 1. 首轮：置顶和第 3 篇记为基线；打开第 1、2 篇，第 2 篇太旧不推
    const r1 = await runOnce(cfg);
    assert.equal(r1.error, null);
    assert.equal(r1.accountsOk, 1);
    assert.deepEqual(r1.newNotes.map(n => n.noteId), [id(1)]);
    assert.equal(pushed.length, 1);
    const item = pushed[0].items[0];
    assert.equal(pushed[0].sourceId, 'xhs-testtea');
    assert.equal(item.title, '桂花乌龙今日上新');
    assert.match(item.url, /xsec_token=tok01/);
    assert.equal(item.body, '桂花乌龙今日上新，到店可领周边 #秋天的第一杯');
    assert.deepEqual(item.tags, ['秋天的第一杯']);
    assert.ok(item.publishedAt?.endsWith('+08:00'));
    assert.ok(existsSync(join(cfg.dataDir, 'report.html')));

    // 2. 发了一篇新笔记：只打开、只推送这一篇
    state.notes.unshift({ id: id(4), title: '霜降限定来了', ageMs: 10 * 60_000 });
    const r2 = await runOnce(cfg);
    assert.deepEqual(r2.newNotes.map(n => n.noteId), [id(4)]);
    assert.equal(pushed.length, 2);
    assert.deepEqual(pushed[1].items.map(i => i.title), ['霜降限定来了']);

    // 3. dry：什么都不写、不推
    state.notes.unshift({ id: id(5), title: 'dry 看到的', ageMs: 5 * 60_000 });
    const r3 = await runOnce(cfg, { dry: true });
    assert.equal(r3.newNotes.length, 2); // 内存库里没有历史，按首轮规则打开 2 篇
    assert.equal(pushed.length, 2);

    // 4. 主页出现安全验证：立刻停止、存快照、记提醒，不推送
    state.blockProfile = true;
    const r4 = await runOnce(cfg);
    assert.equal(r4.aborted, true);
    assert.match(r4.error ?? '', /安全验证/);
    assert.equal(pushed.length, 2);
    const status = JSON.parse(readFileSync(join(cfg.dataDir, 'status.json'), 'utf8'));
    assert.equal(status[0].level, 'error');

    // 5. 恢复后，dry 期间看到的那篇照样会被正式推送（dry 没把它记成已见）
    state.blockProfile = false;
    const r5 = await runOnce(cfg);
    assert.deepEqual(r5.newNotes.map(n => n.noteId), [id(5)]);
    assert.equal(pushed.length, 3);

    // 6. 登录失效：停在首页
    state.loggedIn = false;
    const r6 = await runOnce(cfg);
    assert.equal(r6.aborted, true);
    assert.match(r6.error ?? '', /登录/);
    // 7. 采集成功但推送失败：整次运行须记失败，下一轮补推不能再打开已见详情。
    state.loggedIn = true;
    state.failPush = true;
    state.notes.unshift({ id: id(6), title: '等待补推', ageMs: 60_000 });
    const r7 = await runOnce(cfg);
    assert.match(r7.error ?? '', /推送失败/);
    assert.equal(r7.pushed, 0);
    state.failPush = false;
    const r8 = await runOnce(cfg);
    assert.equal(r8.error, null);
    assert.equal(r8.newNotes.length, 0);
    assert.equal(r8.pushed, 1);
  } finally {
    xhs.close(); aihot.close();
  }
});
