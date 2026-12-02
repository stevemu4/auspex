import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, copyFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from './config.ts';

/**
 * 生成系统定时任务（不常驻进程）。默认只打印要执行的内容；加 --apply 才真正安装。
 * 时间按电脑本地时区；你的电脑不在北京时间时，SCHEDULE_TIMES 写本地时间。
 */
const cfg = loadConfig();
const apply = process.argv.includes('--apply');
const dir = cfg.root;
const times = cfg.scheduleTimes.filter(t => { const [h,m]=t.split(':').map(Number); return h<24 && m<60; });
if (!times.length) { console.log('SCHEDULE_TIMES 没有合法的时间（格式 HH:MM，逗号分隔）'); process.exit(1); }

if (process.platform === 'darwin') {
  const label = 'com.xhswatch.run';
  const file = join(homedir(), 'Library/LaunchAgents', `${label}.plist`);
  const intervals = times.map(t => { const [h, m] = t.split(':').map(Number); return `<dict><key>Hour</key><integer>${h}</integer><key>Minute</key><integer>${m}</integer></dict>`; }).join('');
  const xmlEsc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const log = join(homedir(), 'Library/Logs/AUSPEX/xhs-watch.log');
  const temp = join(cfg.dataDir, 'tmp');
  const args = [process.execPath, '--experimental-strip-types', join(dir, 'src/opencli-run.ts'), '--scheduled'];
  const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${label}</string>
<key>ProgramArguments</key><array>${args.map(a => `<string>${xmlEsc(a)}</string>`).join('')}</array>
<key>WorkingDirectory</key><string>${xmlEsc(dir)}</string>
<key>EnvironmentVariables</key><dict>
<key>XHS_ROOT</key><string>${xmlEsc(dir)}</string>
<key>TMPDIR</key><string>${xmlEsc(temp)}</string>
<key>WEBHOOK_URL</key><string></string>
</dict>
<key>StartInterval</key><integer>900</integer>
<key>StartCalendarInterval</key><array>${intervals}</array>
<key>StandardOutPath</key><string>${xmlEsc(log)}</string>
<key>StandardErrorPath</key><string>${xmlEsc(log)}</string>
</dict></plist>`;
  console.log(`将写入：${file}\n每天 ${times.join(' / ')} 运行；每15分钟检查有限补跑，当天完成即停止`);
  if (apply) {
    mkdirSync(join(homedir(), 'Library/LaunchAgents'), { recursive: true });
    mkdirSync(cfg.dataDir, { recursive: true });
    mkdirSync(join(homedir(), 'Library/Logs/AUSPEX'), {recursive:true});
    mkdirSync(temp,{recursive:true});
    writeFileSync(log, '', {flag:'a',mode:0o600});
    if(existsSync(file))copyFileSync(file,file+'.backup-'+Date.now());
    writeFileSync(file, plist, {mode:0o600});
    const domain='gui/'+process.getuid!();
    try { execFileSync('launchctl', ['bootout', domain+'/'+label], { stdio: 'ignore' }); } catch {}
    for(let attempt=0;;attempt++){try{execFileSync('launchctl',['bootstrap',domain,file],{stdio:'pipe'});break;}catch(e){if(attempt>=9)throw e;await new Promise(r=>setTimeout(r,1000));}}
    console.log('已安装。卸载：launchctl bootout '+domain+'/'+label);
  } else console.log('确认无误后运行：npm run install-schedule -- --apply');
} else if (process.platform === 'win32') {
  const cmds = times.map((t, i) => ['schtasks', ['/Create', '/F', '/SC', 'DAILY', '/ST', t, '/TN', `xhs-watch-${i + 1}`, '/TR', `cmd /c cd /d "${dir}" && npm run scheduled >> "${join(cfg.dataDir, 'schedule.log')}" 2>&1`]] as const);
  for (const [c, a] of cmds) console.log(`${c} ${a.map(x => (x.includes(' ') ? `"${x}"` : x)).join(' ')}`);
  if (apply) { mkdirSync(cfg.dataDir, { recursive: true }); for (const [c, a] of cmds) execFileSync(c, [...a], { stdio: 'inherit' }); console.log('已安装。卸载：schtasks /Delete /TN xhs-watch-1 /F（每个都删一次）'); }
  else console.log('确认无误后运行：npm run install-schedule -- --apply');
} else {
  console.log('Linux 请自己加 crontab，例如：');
  for (const t of times) { const [h, m] = t.split(':'); console.log(`${Number(m)} ${Number(h)} * * * cd ${dir} && npm run scheduled >> data/schedule.log 2>&1`); }
}
