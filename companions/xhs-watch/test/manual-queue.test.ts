import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ManualQueue } from "../src/manual-queue.ts";

test("a restarted worker can retry a lost completion response without collecting again", async (t) => {
  const dataDir = await mkdtemp(join(tmpdir(), "auspex-manual-"));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const config = { dataDir, ingestUrl: "http://127.0.0.1:39763/api/ingest/xhs", ingestToken: "fixture" };
  const worker = new ManualQueue(config);
  const savedRequests: string[] = [];
  let offline = false;
  t.mock.method(globalThis, "fetch", async (_url: string, options: RequestInit) => {
    savedRequests.push(String(options.body));
    if (offline) throw Error("network");
    return Response.json({ ok: true });
  });
  const receipt = await worker.claim("00000000-0000-4000-8000-000000000001");
  assert.ok(receipt);
  await worker.persist({ ...receipt, result: { ...receipt.result, accountsChecked: 1, totalAccounts: 1, error: null } });
  offline = true;
  await assert.rejects(worker.flush(), /network/);
  const restarted = new ManualQueue(config);
  assert.equal(restarted.hasReceipt(), true);
  offline = false;
  await restarted.flush();
  assert.equal(restarted.hasReceipt(), false);
  assert.equal(savedRequests[1], savedRequests[2]);
  assert.equal(JSON.parse(savedRequests[2]).result.accountsChecked, 1);
});

test("idle polls persist across restarts, cap the wait, and resume promptly after a job", async (t) => {
  const dataDir = await mkdtemp(join(tmpdir(), "auspex-poll-"));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const cfg = { dataDir, ingestUrl: "http://127.0.0.1:39763/api/ingest/xhs", ingestToken: "fixture" };
  let calls = 0, job: string | null = null, unavailable = false;
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    if (unavailable) throw Error("offline");
    return Response.json({id:job});
  });
  for (let minute=0; minute<60; minute++) await new ManualQueue(cfg).pollWhenDue(minute*60000);
  assert.equal(calls,14);
  job="00000000-0000-4000-8000-000000000001";
  assert.equal(await new ManualQueue(cfg).pollWhenDue(62*60000),job);
  unavailable=true;
  await assert.rejects(new ManualQueue(cfg).pollWhenDue(63*60000),/offline/);
  assert.equal(await new ManualQueue(cfg).pollWhenDue(63*60000+1000),null);
});

test("overnight deadlines, day transitions and disabled queue", async t => {
  const dataDir = await mkdtemp(join(tmpdir(),"auspex-night-"));
  t.after(() => rm(dataDir,{recursive:true,force:true}));
  const {readFile,writeFile}=await import("node:fs/promises");
  const cfg={dataDir,ingestUrl:"http://127.0.0.1:39763/api/ingest/xhs",ingestToken:"fixture"};
  const q=new ManualQueue(cfg);
  let calls=0;
  t.mock.method(globalThis,"fetch",async()=>{calls++;return Response.json({id:null})});
  const file=join(dataDir,"manual-xhs-next-poll.json");
  let time=Date.parse("2026-12-01T23:00:00+08:00");
  for(const minutes of [1,2,4,8,15,15,15]){
    await q.pollWhenDue(time);
    assert.equal(JSON.parse(await readFile(file,"utf8")).delay,minutes*60000);
    time+=minutes*60000;
  }
  for(const [prior,delay,minutes] of [["07:55",30,5],["22:55",5,8]] as const){
    const at=Date.parse("2026-12-02T"+prior+":00+08:00");
    await writeFile(file,JSON.stringify({at,delay:delay*60000}));
    await q.pollWhenDue(at+300000);
    assert.equal(JSON.parse(await readFile(file,"utf8")).delay,minutes*60000);
  }
  const before=calls;const old=process.env.AUSPEX_MANUAL_QUEUE_ENABLED;
  try {process.env.AUSPEX_MANUAL_QUEUE_ENABLED="false";await q.pollWhenDue(time+86400000);}
  finally{if(old===undefined)delete process.env.AUSPEX_MANUAL_QUEUE_ENABLED;else process.env.AUSPEX_MANUAL_QUEUE_ENABLED=old;}
  assert.equal(calls,before);
});

test("CO02 verified marker survives ordinary health updates; restrictions still stop collection",async t=>{
  const {confirmedAt,skipSlot}=await import("../src/company-slots.ts");
  const {writeFile,utimes}=await import("node:fs/promises");
  const dir=await mkdtemp(join(tmpdir(),"auspex-marker-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const time=(h:number)=>Date.parse("2026-12-11T"+h+":00:00+08:00");
  const runs=[{startedAt:new Date(time(10)).toISOString(),error:"需要登录"}];
  assert.ok(skipSlot(runs,time(15),confirmedAt(dir,time(15))));
  const file=join(dir,"company-login-confirmed");
  await writeFile(file,"");await utimes(file,time(11)/1000,time(11)/1000);
  await writeFile(join(dir,"session-health.json"),"{}");
  assert.equal(skipSlot(runs,time(15),confirmedAt(dir,time(15))),null);
  assert.ok(skipSlot([{...runs[0],error:"安全验证"}],time(15),confirmedAt(dir,time(15))));
});
