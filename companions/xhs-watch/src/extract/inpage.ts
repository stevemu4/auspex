/**
 * 在小红书页面里执行的读取脚本。写成纯 JS 文本（而不是 TS 函数），原因：
 * 1. 浏览器里执行的代码不能引用外部变量；
 * 2. 测试时可以用 new Function 在假的 window/document 上直接跑同一份代码。
 *
 * 读取顺序：优先读页面已加载好的初始数据（window.__INITIAL_STATE__，Vue 的 ref 要解包），
 * 读不到再从 DOM 取。下面的字段路径和选择器都是基于对小红书网页版的理解写的，
 * 页面改版时只需要改这个文件，改之前先用 `npm run debug -- <链接>` 存一份快照对照。
 */

const UNREF = String.raw`
  const unref = (x) => {
    for (let i = 0; i < 5 && x && typeof x === 'object' && ('__v_isRef' in x || '_rawValue' in x || ('_value' in x && Object.keys(x).length < 8)); i++) {
      x = ('_rawValue' in x) ? x._rawValue : x._value;
    }
    return x;
  };
  const str = (v) => { v = unref(v); return v == null ? '' : String(v).trim(); };
`;

const VISIBLE = String.raw`
  const visible = (el) => {
    if (!el || typeof el.getBoundingClientRect !== 'function') return false;
    const rect = el.getBoundingClientRect(), style = window.getComputedStyle(el);
    return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
  };
  const loginDialog = () => [...document.querySelectorAll('.login-container, .login-modal, [class*="login-container"]')].some(visible);
`;

/** 页面状态检查：'ok' | 'login'（要求登录）| 'blocked'（安全验证、访问频繁等） */
export const GUARD_FN = String.raw`function (window, document) {
  ${VISIBLE}
  const href = String(window.location.href);
  const text = String((document.body && document.body.innerText) || '').slice(0, 6000);
  if (/captcha|\/verify|security-verification|website-login\/error/i.test(href)) return 'blocked';
  if (/安全验证|滑块|请完成验证|访问频繁|操作频繁|请稍后再试|账号存在异常/.test(text)) return 'blocked';
  if (/\/login(\b|\/|\?)|website-login/i.test(href)) return 'login';
  if (loginDialog()) return 'login';
  return 'ok';
}`;

/** 是否已登录：true / false / null（判断不了） */
export const LOGIN_FN = String.raw`function (window, document) {
  ${UNREF}
  ${VISIBLE}
  const st = unref(window.__INITIAL_STATE__);
  const user = st && unref(st.user);
  const v = user && unref(user.loggedIn);
  if (loginDialog()) return false;
  if ([...document.querySelectorAll('a[href*="/user/profile/"]')].some(el => visible(el) && el.textContent.trim() === '我')) return true;
  if (typeof v === 'boolean') return v;
  return null;
}`;

/** 账号主页：返回当前可见的笔记卡片 */
export const PROFILE_FN = String.raw`function (window, document) {
  ${UNREF}
  const ID = /(?:\/explore\/|\/discovery\/item\/|\/user\/profile\/[^/?#]+\/)([0-9a-f]{24})/;
  const hrefs = {};
  for (const a of document.querySelectorAll('a[href]')) {
    const h = a.getAttribute('href') || '';
    const m = h.match(ID);
    if (!m) continue;
    const abs = new URL(h, window.location.href).href;
    // 同一篇笔记往往有两个链接，优先用带 xsec_token 的那个（页面自己渲染的可访问链接）
    if (!hrefs[m[1]] || (!/xsec_token=/.test(hrefs[m[1]]) && /xsec_token=/.test(abs))) hrefs[m[1]] = abs;
  }
  const st = unref(window.__INITIAL_STATE__);
  const user = st && unref(st.user);
  const out = [];
  const seen = new Set();
  const raw = user && unref(user.notes);
  if (Array.isArray(raw)) {
    const flat = [];
    for (const tab of raw) { const t = unref(tab); if (Array.isArray(t)) flat.push(...t); else if (t) flat.push(t); }
    for (const c0 of flat) {
      const c = unref(c0) || {};
      const nc = unref(c.noteCard) || c;
      const id = str(nc.noteId) || str(c.id);
      if (!/^[0-9a-f]{24}$/.test(id) || seen.has(id)) continue;
      seen.add(id);
      const ii = unref(nc.interactInfo) || {};
      out.push({ noteId: id, title: str(nc.displayTitle) || str(nc.title), sticky: !!unref(ii.sticky), likes: str(ii.likedCount) || null, href: hrefs[id] || null, source: 'state' });
    }
  }
  if (!out.length) {
    for (const id of Object.keys(hrefs)) {
      if (seen.has(id)) continue;
      seen.add(id);
      const a = document.querySelector('a[href*="' + id + '"]');
      const item = a && (a.closest('section, .note-item') || a.parentElement);
      const t = item && item.querySelector('.title, [class*="title"]');
      out.push({ noteId: id, title: t ? t.textContent.trim() : '', sticky: !!(item && /置顶/.test(item.textContent || '')), likes: null, href: hrefs[id], source: 'dom' });
    }
  }
  const loggedIn = user && typeof unref(user.loggedIn) === 'boolean' ? unref(user.loggedIn) : null;
  const metric = Array.from(document.querySelectorAll('.user-interactions .shows'))
    .find(el => (el.textContent || '').trim() === '粉丝');
  const followers = metric && metric.parentElement && metric.parentElement.querySelector('.count');
  const path = new URL(window.location.href).pathname;
  return { hasState: !!st, loggedIn, notes: out, profileId: path.split('/')[3] || '', followersRaw: followers ? followers.textContent.trim() : null };
}`;

/** 笔记详情 */
export const NOTE_FN = String.raw`function (window, document, noteId) {
  ${UNREF}
  const text = (sel) => { const el = document.querySelector(sel); return el ? el.textContent.trim() : ''; };
  const st = unref(window.__INITIAL_STATE__);
  const noteState = st && unref(st.note);
  const map = noteState && unref(noteState.noteDetailMap);
  let n = null;
  if (map && typeof map === 'object') {
    const direct = unref(map[noteId]);
    const entry = direct || Object.values(map).map(unref).find((e) => e && unref(e.note) && str(unref(e.note).noteId) === noteId);
    n = entry && unref(entry.note);
  }
  const dateText = text('.note-content .date, .bottom-container .date, .date');
  if (n && (str(n.title) || str(n.desc))) {
    const ii = unref(n.interactInfo) || {};
    const user = unref(n.user) || {};
    const images = (unref(n.imageList) || []).map((i0) => {
      const i = unref(i0) || {};
      const infos = (unref(i.infoList) || []).map(unref).filter(Boolean);
      const best = infos.find((x) => /DFT/.test(str(x.imageScene))) || infos[infos.length - 1];
      return str(i.urlDefault) || str(i.url) || (best ? str(best.url) : '');
    }).filter(Boolean);
    return {
      source: 'state', title: str(n.title), desc: str(n.desc),
      timeMs: unref(n.time) ?? null, lastUpdateMs: unref(n.lastUpdateTime) ?? null, dateText, ipLocation: str(n.ipLocation),
      tags: (unref(n.tagList) || []).map((t) => str((unref(t) || {}).name)).filter(Boolean),
      images, likes: str(ii.likedCount) || null, collects: str(ii.collectedCount) || null, comments: str(ii.commentCount) || null,
      authorId: str(user.userId) || str(user.user_id), author: str(user.nickname) || str(user.nickName), type: str(n.type),
    };
  }
  const imgs = [...document.querySelectorAll('.note-slider img, .swiper-slide img, .media-container img')].map((i) => i.currentSrc || i.src).filter(Boolean);
  return {
    source: 'dom', title: text('#detail-title'), desc: text('#detail-desc'), timeMs: null, lastUpdateMs: null, dateText, ipLocation: '',
    tags: [...document.querySelectorAll('#detail-desc a.tag, #detail-desc a[href*="search_result"]')].map((a) => a.textContent.replace(/^#/, '').trim()).filter(Boolean),
    images: [...new Set(imgs)],
    likes: text('.engage-bar .like-wrapper .count') || null, collects: text('.engage-bar .collect-wrapper .count') || null, comments: text('.engage-bar .chat-wrapper .count') || null,
    authorId: (document.querySelector('.author-wrapper a[href*="/user/profile/"]')?.getAttribute('href')||'').split('/user/profile/')[1]?.split(/[?#/]/)[0]||'', author: text('.author-wrapper .username'), type: '',
  };
}`;

export interface ProfileResult { profileId: string; followersRaw: string | null; hasState: boolean; loggedIn: boolean | null; notes: { noteId: string; title: string; sticky: boolean; likes: string | null; href: string | null; source: 'state' | 'dom' }[] }
export interface NoteResult {
  source: 'state' | 'dom'; title: string; desc: string; timeMs: unknown; lastUpdateMs: unknown; dateText: string; ipLocation: string;
  tags: string[]; images: string[]; likes: string | null; collects: string | null; comments: string | null; authorId?:string; author: string; type: string;
}
export type Guard = 'ok' | 'login' | 'blocked';

/** 正文清理：去掉小红书话题标记「#xxx[话题]#」里的「[话题]」，合并多余空行。 */
export function cleanDesc(desc: string): string {
  return desc.replace(/\[话题\]#?/g, '').replace(/\[[^\]\s]{1,6}R\]/g, '').replace(/\n{3,}/g, '\n\n').trim();
}
