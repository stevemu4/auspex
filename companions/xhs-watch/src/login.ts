import {loadConfig} from './config.ts';
import {openBrowser,waitForSession,waitForLoginWindowClose} from './browser.ts';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';

const cfg=loadConfig();
let ctx:Awaited<ReturnType<typeof openBrowser>>|undefined;
const onSignal=()=>{void ctx?.close().finally(()=>process.exit(130));};
process.once('SIGINT',onSignal);process.once('SIGTERM',onSignal);
try{
  ctx=await openBrowser(cfg,{headless:false,handleSignals:false});
  const page=ctx.pages()[0]??await ctx.newPage();
  await page.goto(cfg.homeUrl,{waitUntil:'domcontentloaded',timeout:45000});
  console.log('专用登录资料目录：'+cfg.profileDir);
  console.log('请在窗口中查看登录或验证提示；若已登录，无需再登录。完成后关闭窗口，程序会正常保存并检查是否能复用。');
  await waitForLoginWindowClose(ctx);
  ctx=await openBrowser(cfg,{headless:cfg.headless,handleSignals:false});
  const check=ctx.pages()[0]??await ctx.newPage();
  await check.goto(cfg.homeUrl,{waitUntil:'domcontentloaded',timeout:45000});
  const state=await waitForSession(check);
  await ctx.close();ctx=undefined;
  writeFileSync(join(cfg.dataDir,'session-health.json'),JSON.stringify({checkedAt:new Date().toISOString(),state,manualLogin:true,checkedAfterBrowserRestart:true}),{mode:0o600});
  console.log({authenticated:'已确认：关闭并重新打开浏览器后仍然登录，后续巡检会复用。','login-required':'页面明确要求登录，本次未能确认登录已保存。',blocked:'页面要求安全验证或访问受限，已停止；这不能证明登录资料丢失。',unknown:'页面尚未确认登录状态，可能仍在加载或网络异常；不要因此反复登录。'}[state]);
  process.exitCode=state==='authenticated'?0:2;
}catch(e){console.error(e instanceof Error&&e.message==='BROWSER_PROFILE_IN_USE'?'专用浏览器正在使用中，请先关闭原窗口；不需要重复登录。':'登录助手未完成，请检查浏览器或网络；原登录资料保留。');process.exitCode=1;}
finally{await ctx?.close().catch(()=>{});process.removeListener('SIGINT',onSignal);process.removeListener('SIGTERM',onSignal);}
