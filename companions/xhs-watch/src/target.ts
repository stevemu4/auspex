/** 只识别页面链接；主页路径中的第一个 ID 是账号 ID，不是笔记 ID。 */
export function parseTarget(raw: string, allowedHosts: string[]): { kind: 'profile' } | { kind: 'note'; noteId: string } {
  const url = new URL(raw);
  if (!['http:', 'https:'].includes(url.protocol) || !allowedHosts.includes(url.host)) {
    throw new Error('只允许配置中的小红书域名');
  }
  if (/^\/user\/profile\/[^/]+\/?$/.test(url.pathname)) return { kind: 'profile' };
  const match = url.pathname.match(/^\/(?:explore|discovery\/item|user\/profile\/[^/]+)\/([0-9a-f]{24})\/?$/);
  if (match) return { kind: 'note', noteId: match[1] };
  throw new Error('请输入小红书账号主页或笔记详情链接');
}
