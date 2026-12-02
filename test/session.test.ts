import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,writeFileSync,existsSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadConfig} from '../src/config.ts';
import {acquireProfileLock} from '../src/profile-lock.ts';
import {claimNotification} from '../src/notify.ts';
import {openBrowser,waitForSession,waitForLoginWindowClose} from '../src/browser.ts';

const dir=()=>mkdtempSync(join(tmpdir(),'xhs-session-test-'));
test('configuration root remains fixed regardless of launching directory',()=>{
  const c=loadConfig(undefined,{XHS_ENV_FILE:'/nonexistent-env-for-test',XHS_ACCOUNTS_FILE:'/nonexistent-accounts-for-test'});
  assert.equal(c.root,fileURLToPath(new URL('../',import.meta.url)).replace(/\/$/,''));
  assert.equal(c.profileDir,join(c.root,'data/browser-profile'));
});
test('profile lock refuses a second user and releases without touching browser data',()=>{
  const root=dir(),profile=join(root,'browser-profile');const release=acquireProfileLock(profile);
  assert.throws(()=>acquireProfileLock(profile),/BROWSER_PROFILE_IN_USE/);release();
  const again=acquireProfileLock(profile);again();assert.equal(existsSync(join(root,'browser-session.lock')),false);
});
test('unchanged session failure prompts once per day but different failures can surface',()=>{
  const root=dir();assert.equal(claimNotification(root,'login',1000),true);
  assert.equal(claimNotification(root,'login',2000),false);
  assert.equal(claimNotification(root,'blocked',2000),true);
  assert.equal(claimNotification(root,'login',86401001),true);
});

test('real browser: delayed hydration, explicit login, blocked page, unknown, persistent restart and clean window close', {timeout:60000},async()=>{
  const server=createServer((req,res)=>{
    const signed=req.headers.cookie?.includes('fixture_session=persisted');
    res.setHeader('Content-Type','text/html; charset=utf-8');
    if(req.url==='/fixture-sign-in')res.setHeader('Set-Cookie','fixture_session=persisted; Max-Age=3600; Path=/; HttpOnly');
    const good=signed||req.url==='/fixture-sign-in';
    res.end(`<html><body><div>本地登录测试</div><script>window.__INITIAL_STATE__={user:{loggedIn:${!!good}}};</script></body></html>`);
  });
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const address=server.address() as {port:number};const url='http://127.0.0.1:'+address.port;
  const root=dir();writeFileSync(join(root,'accounts.yaml'),'[]');
  const cfg=loadConfig(root,{XHS_ENV_FILE:join(root,'none.env'),HEADLESS:'true',BROWSER_CHANNEL:'chrome',CHROME_PATH:process.env.CHROME_PATH||''});
  let ctx=await openBrowser(cfg);const opts={timeoutMs:3000,settleMs:150,pollMs:50};
  try{
    let p=ctx.pages()[0]??await ctx.newPage();await p.goto(url);
    await p.evaluate(()=>setTimeout(()=>{(window as unknown as {__INITIAL_STATE__:{user:{loggedIn:boolean}}}).__INITIAL_STATE__.user.loggedIn=true;},600));
    assert.equal(await waitForSession(p,opts),'authenticated');
    await p.setContent('<div>尚未加载</div><script>window.__INITIAL_STATE__={user:{loggedIn:false}}</script>');
    assert.equal(await waitForSession(p,{...opts,timeoutMs:300}),'unknown');
    await p.setContent('<div class="login-container" style="display:none">隐藏的登录组件</div><div>正文</div><script>window.__INITIAL_STATE__={user:{loggedIn:true}}</script>');
    assert.equal(await waitForSession(p,opts),'authenticated');
    await p.evaluate(()=>{(document.querySelector('.login-container') as HTMLElement).style.display='block';});
    assert.equal(await waitForSession(p,opts),'login-required');
    await p.setContent('<div>加载中</div><script>window.__INITIAL_STATE__={user:{loggedIn:false}};setTimeout(()=>{document.body.innerText="请完成安全验证"},300)</script>');
    assert.equal(await waitForSession(p,opts),'blocked');
    await p.goto(url+'/fixture-sign-in');assert.equal(await waitForSession(p,opts),'authenticated');
    await assert.rejects(()=>openBrowser(cfg),/BROWSER_PROFILE_IN_USE/);
    const closed=waitForLoginWindowClose(ctx);await p.close();await closed;
    assert.equal(existsSync(join(cfg.dataDir,'browser-session.lock')),false);
    ctx=await openBrowser(cfg);p=ctx.pages()[0]??await ctx.newPage();await p.goto(url);
    assert.equal(await waitForSession(p,opts),'authenticated','synthetic local session survives restart');
  }finally{await ctx.close();await new Promise<void>(r=>server.close(()=>r()));}
});
