/** 北京时间（UTC+8，无夏令时）相关的小工具。 */
const H = 3600_000, D = 24 * H, OFFSET = 8 * H;

export type Precision = 'exact' | 'minute' | 'day';
export interface Published { iso: string; precision: Precision }

/** 把一个时间点格式化成带 +08:00 的 ISO 字符串。 */
export function toShanghaiIso(ms: number): string {
  const d = new Date(ms + OFFSET);
  return d.toISOString().slice(0, 19) + '+08:00';
}
/** 北京时间的日期 YYYY-MM-DD。 */
export function shanghaiDate(ms: number): string {
  return new Date(ms + OFFSET).toISOString().slice(0, 10);
}
function shanghaiMs(y: number, m: number, d: number, hh = 0, mm = 0): number {
  return Date.UTC(y, m - 1, d, hh, mm) - OFFSET;
}
function validDay(y: number, m: number, d: number) {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

/**
 * 解析小红书页面上显示的发布时间。解析不了返回 null，不猜。
 * 支持：刚刚 / N 分钟前 / N 小时前 / N 天前 / 今天|昨天|前天 HH:MM / MM-DD / YYYY-MM-DD，
 * 可带「编辑于」前缀和地区后缀（如「10-21 上海」）。
 */
export function parsePublished(raw: string, now = Date.now()): Published | null {
  const s = (raw || '').replace(/\s+/g, ' ').trim().replace(/^编辑于\s*/, '');
  // 先按原样解析；不行再去掉末尾的地区（如「10-21 上海」），避免把「5 分钟前」的「分钟前」当成地区删掉
  return parseCore(s, now) ?? parseCore(s.replace(/\s+[一-龥]{1,10}$/, '').trim(), now);
}

function parseCore(s: string, now: number): Published | null {
  if (!s) return null;
  if (s === '刚刚') return { iso: toShanghaiIso(now), precision: 'minute' };
  let m = s.match(/^(\d+)\s*分钟前$/);
  if (m) return { iso: toShanghaiIso(now - Number(m[1]) * 60_000), precision: 'minute' };
  m = s.match(/^(\d+)\s*小时前$/);
  if (m) return { iso: toShanghaiIso(now - Number(m[1]) * H), precision: 'minute' };
  m = s.match(/^(\d+)\s*天前$/);
  if (m) {
    const day = shanghaiDate(now - Number(m[1]) * D);
    return { iso: `${day}T00:00:00+08:00`, precision: 'day' };
  }
  m = s.match(/^(今天|昨天|前天)\s*(\d{1,2}):(\d{2})$/);
  if (m) {
    const back = { 今天: 0, 昨天: 1, 前天: 2 }[m[1] as '今天'] ?? 0;
    const [y, mo, d] = shanghaiDate(now - back * D).split('-').map(Number);
    const hh = Number(m[2]), mm = Number(m[3]);
    if (hh > 23 || mm > 59) return null;
    return { iso: toShanghaiIso(shanghaiMs(y, mo, d, hh, mm)), precision: 'minute' };
  }
  m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (!validDay(y, mo, d)) return null;
    return { iso: `${m[1]}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}T00:00:00+08:00`, precision: 'day' };
  }
  m = s.match(/^(\d{1,2})-(\d{1,2})$/);
  if (m) {
    const [mo, d] = [Number(m[1]), Number(m[2])];
    let y = Number(shanghaiDate(now).slice(0, 4));
    if (!validDay(y, mo, d)) return null;
    // 显示「MM-DD」又落在未来，说明是去年
    if (shanghaiMs(y, mo, d) > now + D) y -= 1;
    if (!validDay(y, mo, d)) return null;
    return { iso: `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}T00:00:00+08:00`, precision: 'day' };
  }
  return null;
}

/** 页面数据里的毫秒时间戳 → 发布时间；不合理的值返回 null。 */
export function fromTimestamp(ms: unknown, now = Date.now()): Published | null {
  const n = typeof ms === 'string' ? Number(ms) : ms;
  if (typeof n !== 'number' || !Number.isFinite(n)) return null;
  const v = n < 1e12 ? n * 1000 : n; // 兼容秒
  if (v < Date.UTC(2013, 0, 1) || v > now + D) return null;
  return { iso: toShanghaiIso(v), precision: 'exact' };
}

/** 「1.2万」「3,456」「10w+」这类互动数 → 整数；读不出返回 null。 */
export function parseCount(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v) : null;
  if (typeof v !== 'string') return null;
  const s = v.replace(/[,\s+]/g, '').toLowerCase();
  const m = s.match(/^(\d+(?:\.\d+)?)(万|w|千|k)?$/);
  if (!m) return null;
  const mult = m[2] === '万' || m[2] === 'w' ? 10_000 : m[2] === '千' || m[2] === 'k' ? 1000 : 1;
  return Math.round(Number(m[1]) * mult);
}
