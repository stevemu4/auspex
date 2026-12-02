import { loadConfig } from './config.ts';
import { openAndWait, openBrowser, readNote, readProfile, snapshot } from './browser.ts';
import { parseTarget } from './target.ts';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** 单页调试：打开一个主页或笔记链接，打印读取结果并存快照。不写库、不推送。 */
const url = process.argv[2];
if (!url) { console.log('用法：npm run debug -- <小红书主页或笔记链接>'); process.exit(1); }
const cfg = loadConfig();
const target = parseTarget(url, cfg.allowedHosts);
const ctx = await openBrowser(cfg);
const page = ctx.pages()[0] ?? (await ctx.newPage());
try {
  const read = async () => {
    if (target.kind === 'profile') {
      const r = await readProfile(page);
      return r.notes.some(n => n.href) ? r : null;
    }
    const r = await readNote(page, target.noteId);
    return r.title || r.desc ? r : null;
  };
  const result = await openAndWait(page, url, read);
  console.log('页面状态：', result.guard);
  const dir = await snapshot(cfg, page, 'debug');
  writeFileSync(join(dir, 'result.json'), JSON.stringify({ target, ...result }, null, 2));
  console.log(JSON.stringify(result.value, null, 2));
  console.log('快照：', dir);
  if (result.guard !== 'ok') process.exitCode = 2;
  else if (!result.value) process.exitCode = 1;
} finally {
  await ctx.close();
}
