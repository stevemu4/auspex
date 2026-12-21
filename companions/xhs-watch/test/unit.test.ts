import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { loadConfig, parseAccounts } from '../src/config.ts';
import { cleanDesc, NOTE_FN, PROFILE_FN, GUARD_FN } from '../src/extract/inpage.ts';
import { pushNotes, toIngestItem, toAuspexItem } from '../src/push.ts';
import { Store, type NoteRecord } from '../src/store.ts';
import { fromTimestamp, parseCount, parsePublished } from '../src/time.ts';
import { parseTarget } from '../src/target.ts';

test('调试链接：区分账号与笔记 ID，拒绝非小红书页面', () => {
  const hosts = ['www.xiaohongshu.com'];
  const base = 'https://www.xiaohongshu.com';
  const user = '5b2b42474eacab7d870eff8f', note = '6ad9bdd40000000032021970';
  assert.deepEqual(parseTarget(`${base}/user/profile/${user}?xsec_token=test`, hosts), { kind: 'profile' });
  for (const path of [`/user/profile/${user}/${note}`, `/explore/${note}`, `/discovery/item/${note}/`]) {
    assert.deepEqual(parseTarget(`${base}${path}?xsec_token=test`, hosts), { kind: 'note', noteId: note });
  }
  assert.throws(() => parseTarget(`https://example.com/explore/${note}`, hosts), /域名/);
  assert.throws(() => parseTarget(`${base}/search_result?keyword=test`, hosts), /链接/);
});

// 2026-10-23 12:00 北京时间
const NOW = Date.parse('2026-10-23T12:00:00+08:00');

test('发布时间：相对时间、日期、编辑于、地区后缀', () => {
  const p = (s: string) => parsePublished(s, NOW)?.iso ?? null;
  assert.equal(p('刚刚'), '2026-10-23T12:00:00+08:00');
  assert.equal(p('5 分钟前'), '2026-10-23T11:55:00+08:00');
  assert.equal(p('3小时前'), '2026-10-23T09:00:00+08:00');
  assert.equal(p('3 天前'), '2026-10-20T00:00:00+08:00');
  assert.equal(p('昨天 18:20'), '2026-10-22T18:20:00+08:00');
  assert.equal(p('前天 09:05 上海'), '2026-10-21T09:05:00+08:00');
  assert.equal(p('编辑于 1 小时前 上海'), '2026-10-23T11:00:00+08:00');
  assert.equal(p('编辑于 10-21 上海'), '2026-10-21T00:00:00+08:00');
  assert.equal(p('10-21'), '2026-10-21T00:00:00+08:00');
  assert.equal(p('12-30'), '2025-12-30T00:00:00+08:00'); // 未来的月日 → 去年
  assert.equal(p('2025-02-03'), '2025-02-03T00:00:00+08:00');
  assert.equal(p('2025-02-30'), null);
  assert.equal(p('上周'), null);
  assert.equal(p(''), null);
  assert.equal(parsePublished('10-21', NOW)?.precision, 'day');
});

test('时间戳与互动数', () => {
  assert.equal(fromTimestamp(Date.parse('2026-10-22T10:00:00Z'), NOW)?.iso, '2026-10-22T18:00:00+08:00');
  assert.equal(fromTimestamp(1761000000, NOW)?.precision, 'exact'); // 秒
  assert.equal(fromTimestamp(NOW + 3 * 86400_000, NOW), null);
  assert.equal(fromTimestamp('abc', NOW), null);
  assert.equal(parseCount('1.2万'), 12000);
  assert.equal(parseCount('10w+'), 100000);
  assert.equal(parseCount('3,456'), 3456);
  assert.equal(parseCount('赞'), null);
});

test('账号清单校验', () => {
  const hosts = ['www.xiaohongshu.com'];
  const ok = parseAccounts('- {brand: 喜茶, entityId: heytea, profileUrl: "https://www.xiaohongshu.com/user/profile/abc?xsec=1"}', hosts);
  assert.equal(ok[0].profileUrl, 'https://www.xiaohongshu.com/user/profile/abc');
  assert.throws(() => parseAccounts('- {brand: 喜茶, entityId: HeyTea, profileUrl: "https://www.xiaohongshu.com/user/profile/abc"}', hosts), /entityId/);
  assert.throws(() => parseAccounts('- {brand: 喜茶, entityId: heytea, profileUrl: "https://example.com/user/profile/abc"}', hosts), /主页/);
  assert.throws(() => parseAccounts('- {brand: a, entityId: x, profileUrl: "https://www.xiaohongshu.com/user/profile/a"}\n- {brand: b, entityId: x, profileUrl: "https://www.xiaohongshu.com/user/profile/b"}', hosts), /重复/);
});

// —— 页面读取脚本：在假的 window/document 上跑同一份代码 ——
const ref = <T>(v: T) => ({ __v_isRef: true, _rawValue: v, _value: v, dep: { circular: null as unknown } });
function fakeDoc(anchors: string[], extra: Record<string, string> = {}, bodyText = '') {
  const els = anchors.map(h => ({ getAttribute: () => h, closest: () => null, parentElement: null }));
  return {
    body: { innerText: bodyText },
    querySelectorAll: (sel: string) => (sel === 'a[href]' ? els : []),
    querySelector: (sel: string) => (extra[sel] !== undefined ? { textContent: extra[sel] } : null),
  };
}
const run = (fn: string, win: unknown, doc: unknown, ...args: unknown[]) => new Function('w', 'd', 'a', `return (${fn})(w, d, ...a)`)(win, doc, args);
const ID1 = 'aaaaaaaaaaaaaaaaaaaaaaa1', ID2 = 'aaaaaaaaaaaaaaaaaaaaaaa2';

test('主页读取：解包 Vue ref，优先带 xsec_token 的链接，识别置顶', () => {
  const win = {
    location: { href: 'https://www.xiaohongshu.com/user/profile/u1' },
    __INITIAL_STATE__: { user: { loggedIn: ref(true), notes: ref([[
      { id: ID1, noteCard: { noteId: ID1, displayTitle: '新品上线', interactInfo: { sticky: true, likedCount: '1.2万' } } },
      ref({ noteCard: { noteId: ID2, displayTitle: '联名来了', interactInfo: { sticky: false, likedCount: '30' } } }),
    ], []]) } },
  };
  const doc = fakeDoc([`/explore/${ID1}`, `/user/profile/u1/${ID1}?xsec_token=T1&xsec_source=pc_user`, `/explore/${ID2}`]);
  const r = run(PROFILE_FN, win, doc);
  assert.equal(r.loggedIn, true);
  assert.deepEqual(r.notes.map((n: { noteId: string; sticky: boolean; source: string }) => [n.noteId, n.sticky, n.source]), [[ID1, true, 'state'], [ID2, false, 'state']]);
  assert.equal(r.notes[0].href, `https://www.xiaohongshu.com/user/profile/u1/${ID1}?xsec_token=T1&xsec_source=pc_user`);
  assert.equal(r.notes[1].href, `https://www.xiaohongshu.com/explore/${ID2}`);
});

test('主页读取：没有初始数据时退回 DOM 链接', () => {
  const r = run(PROFILE_FN, { location: { href: 'https://www.xiaohongshu.com/user/profile/u1' } }, fakeDoc([`/user/profile/u1/${ID1}?xsec_token=x`, '/explore', '/user/profile/u1']));
  assert.equal(r.hasState, false);
  assert.deepEqual(r.notes.map((n: { noteId: string }) => n.noteId), [ID1]);
});

test('笔记读取：状态数据与 DOM 兜底', () => {
  const win = { location: { href: 'x' }, __INITIAL_STATE__: { note: { noteDetailMap: { [ID1]: { note: {
    noteId: ID1, title: '桂花乌龙上新', desc: '今天上新 #秋天的第一杯[话题]#', time: NOW - 3600_000, tagList: [{ name: '秋天的第一杯' }],
    imageList: [{ urlDefault: 'https://img/1.jpg' }, { infoList: [{ imageScene: 'WB_PRV', url: 'p' }, { imageScene: 'WB_DFT', url: 'https://img/2.jpg' }] }],
    interactInfo: { likedCount: '1.2万', collectedCount: '300', commentCount: '45' }, user: { nickname: '喜茶' },
  } } } } } };
  const n = run(NOTE_FN, win, fakeDoc([], { '.note-content .date, .bottom-container .date, .date': '编辑于 1 小时前 上海' }), ID1);
  assert.equal(n.source, 'state');
  assert.deepEqual([n.title, n.timeMs, n.tags, n.images, n.likes, n.author], ['桂花乌龙上新', NOW - 3600_000, ['秋天的第一杯'], ['https://img/1.jpg', 'https://img/2.jpg'], '1.2万', '喜茶']);
  assert.equal(cleanDesc(n.desc), '今天上新 #秋天的第一杯');
  const d = run(NOTE_FN, { location: { href: 'x' } }, fakeDoc([], { '#detail-title': '标题', '#detail-desc': '正文', '.note-content .date, .bottom-container .date, .date': '10-21' }), ID1);
  assert.deepEqual([d.source, d.title, d.desc, d.dateText], ['dom', '标题', '正文', '10-21']);
});

test('拦截识别：登录弹窗不误判成安全验证', () => {
  const loc = (href: string) => ({ location: { href },getComputedStyle:()=>({display:'block',visibility:'visible',opacity:'1'}) });
  const doc = (text: string, login = false) => ({ body: { innerText: text }, querySelectorAll: () => login ? [{getBoundingClientRect:()=>({width:200,height:200})}] : [] });
  assert.equal(run(GUARD_FN, loc('https://www.xiaohongshu.com/explore'), doc('推荐 穿搭 美食')), 'ok');
  assert.equal(run(GUARD_FN, loc('https://www.xiaohongshu.com/explore'), doc('手机号登录 获取验证码', true)), 'login');
  assert.equal(run(GUARD_FN, loc('https://www.xiaohongshu.com/explore'), doc('请完成安全验证')), 'blocked');
  assert.equal(run(GUARD_FN, loc('https://www.xiaohongshu.com/website-login/captcha?x=1'), doc('')), 'blocked');
});

// —— 推送 ——
const note = (id: string, account = 'heytea'): NoteRecord => ({
  noteId: id, account, brand: '喜茶', url: `https://www.xiaohongshu.com/explore/${id}`, title: '', body: '这是一段很长很长的正文，用来当标题的兜底内容，超过三十个字会被截断。',
  tags: ['新品'], images: ['https://img/1.jpg'], publishedRaw: '1 小时前', publishedAt: '2026-10-23T11:00:00+08:00', precision: 'minute',
  likes: 1, collects: 2, comments: 3, firstSeenAt: '2026-10-23T04:00:00.000Z', pushedAt: null, pushStatus: 'pending',
});

test('推送条目：标题兜底、可选字段', () => {
  const item = toIngestItem(note('n1'));
  assert.equal(item.title, '这是一段很长很长的正文，用来当标题的兜底内容，超过三十个字会');
  assert.equal(item.title.length, 30);
  assert.equal(item.author, '喜茶');
  assert.deepEqual([item.publishedAt, item.images, item.tags], ['2026-10-23T11:00:00+08:00', ['https://img/1.jpg'], ['新品']]);
  const bare = toIngestItem({ ...note('n2'), publishedAt: null, images: [], tags: [], body: '' });
  assert.equal('publishedAt' in bare || 'images' in bare || 'body' in bare, false);
});

test('推送：按账号分批、429 重试、409 跳过、401 不重试', async () => {
  const calls: { auth?: string; body: { sourceId: string; sourceName: string; items: unknown[] } }[] = [];
  let first429 = true;
  const server = createServer((req, res) => {
    let data = '';
    req.on('data', c => (data += c));
    req.on('end', () => {
      const body = JSON.parse(data);
      calls.push({ auth: req.headers.authorization, body });
      if (body.sourceId === 'xhs-heytea' && first429) { first429 = false; res.writeHead(429, { 'retry-after': '1' }).end(); return; }
      if (body.sourceId === 'xhs-paused') { res.writeHead(409).end(); return; }
      if (body.sourceId === 'xhs-denied') { res.writeHead(401).end('bad token'); return; }
      res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
    });
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as { port: number }).port;
  const notes = [...Array.from({ length: 51 }, (_, i) => note(`h${i}`)), note('p1', 'paused'), note('d1', 'denied')];
  const out = await pushNotes(notes, { url: `http://127.0.0.1:${port}/api/ingest/items`, token: 'tok-1234567890abcdef', timeScale: 0.001 });
  server.close();
  const by = Object.fromEntries(out.map(o => [o.noteId, o.status]));
  assert.equal(by.h0, 'ok'); assert.equal(by.h50, 'ok');
  assert.equal(by.p1, 'skipped_paused');
  assert.equal(by.d1, 'failed');
  assert.equal(calls.filter(c => c.body.sourceId === 'xhs-heytea').length, 3); // 429 重试 1 次 + 第二批
  assert.equal(calls.filter(c => c.body.sourceId === 'xhs-denied').length, 1);
  assert.equal(calls[0].auth, 'Bearer tok-1234567890abcdef');
  assert.equal(calls[0].body.sourceName, '小红书：喜茶');
  assert.ok(calls.every(c => c.body.items.length <= 50));
});

test('本地库：已见、待推、每日上限、连续失败', () => {
  const s = new Store(':memory:');
  assert.equal(s.accountKnown('heytea'), false);
  s.saveNote(note('n1'));
  s.markSeen('n2', 'heytea', '喜茶', 'u', 't', 'skipped_baseline', 'now');
  assert.equal(s.hasNote('n2'), true);
  assert.equal(s.accountKnown('heytea'), true);
  assert.deepEqual(s.toPush().map(n => n.noteId), ['n1']);
  s.setPushResult('n1', 'ok', 'later');
  assert.equal(s.toPush().length, 0);
  s.addDetailOpen('2026-10-23'); s.addDetailOpen('2026-10-23');
  assert.equal(s.detailOpens('2026-10-23'), 2);
  for (const err of [null, 'x', 'y']) { const id = s.startRun('once', 'now'); s.finishRun(id, { finishedAt: 'now', accountsOk: 0, accountsFailed: 0, newNotes: 0, pushed: 0, error: err }); }
  assert.equal(s.consecutiveFailures(), 2);
  s.close();
});

test('AUSPEX 配置不混用 AIHOT 地址或凭据', () => {
  const cfg = loadConfig('/nonexistent', { INGEST_TARGET: 'auspex', AIHOT_INGEST_URL: 'https://old.example', AIHOT_INGEST_TOKEN: 'old' });
  assert.equal(cfg.ingestTarget, 'auspex'); assert.equal(cfg.ingestUrl, ''); assert.equal(cfg.ingestToken, '');
});

test('AUSPEX 保留正文和时间，移除原文访问参数；必须收到对应笔记的回执', async () => {
  const n = note('6ad9bdd40000000032021970');
  n.url = `https://www.xiaohongshu.com/explore/${n.noteId}?xsec_token=private`;
  const item = toAuspexItem(n);
  assert.equal(item.body, n.body); assert.equal(item.publishedAt, n.publishedAt);
  assert.ok(!item.url.includes('xsec_token'));
  const options = { target: 'auspex' as const, url: 'http://127.0.0.1/api/ingest/xhs', token: 'local-test', timeScale: 0 };
  const good = await pushNotes([n], { ...options, fetchImpl: async (_url, init) => {
    assert.equal(init?.redirect, 'error'); assert.equal(JSON.parse(String(init?.body)).noteId, n.noteId);
    return Response.json({ ok: true, status: 'accepted', noteId: n.noteId, jobId: `xhs-${n.noteId}` }, { status: 202 });
  } });
  assert.equal(good[0].status, 'ok');
  const bad = await pushNotes([n], { ...options, fetchImpl: async () => Response.json({ ok: true }) });
  assert.equal(bad[0].status, 'failed');
});

test('AUSPEX 409 是内容冲突，不标记暂停；鉴权失败停止后续请求', async () => {
  const options = { target: 'auspex' as const, url: 'http://127.0.0.1/api/ingest/xhs', token: 'local-test', timeScale: 0 };
  const conflict = await pushNotes([note('n1')], { ...options, fetchImpl: async () => new Response('', { status: 409 }) });
  assert.equal(conflict[0].status, 'failed');
  let calls = 0;
  const denied = await pushNotes([note('n1'), note('n2')], { ...options, fetchImpl: async () => { calls++; return new Response('', { status: 401 }); } });
  assert.equal(calls, 1); assert.ok(denied.every(n => n.status === 'failed'));
});

test("BE-05 one rejected account does not stop another authorized delivery",async()=>{
  let calls=0;
  const out=await pushNotes([note("n1"),note("n2")],{target:"auspex",url:"https://example.invalid",token:"fixture",fetchImpl:async()=>++calls===1?new Response("",{status:403}):Response.json({ok:true,noteId:"n2",jobId:"xhs-n2",status:"accepted"})});
  assert.deepEqual(out.map(r=>r.status),["failed","ok"]);
});
