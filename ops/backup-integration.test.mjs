import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { seal, unseal, sha256 } from "./backup-core.mjs";
for (const scenario of ["stable", "mutation", "window", "active", "already-complete"])
  test("real backup entrypoint: " + scenario, async () => {
    const mutate = scenario === "mutation",
      deferred = ["window", "active"].includes(scenario),
      skipped = scenario === "already-complete";
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "auspex-backup-test-"));
    try {
      const key = Buffer.alloc(32, 8),
        root = "backups-v1/" + "2026-11-03" + "/11111111-1111-1111-1111-111111111111";
      const original = Buffer.from('{"version":1}'),
        changed = Buffer.from('{"version":2}'),
        finalBody = mutate ? Buffer.from('{"version":3}') : changed,
        image = Buffer.from("original image bytes"),
        schema = Buffer.from("CREATE TABLE fixture();");
      const bodies = [
          ["database", "archive-v1/case.json", original],
          ["blob", "images/photo.png", image],
          ["schema", "cloudbase-objects.sql", schema],
        ],
        target = {};
      const entries = bodies.map(([kind, k, b], i) => {
        const object = String(i).padStart(6, "0") + ".enc";
        target[root + "/" + object] = seal(b, key).toString("base64");
        return { kind, key: k, object, sha256: sha256(b), bytes: b.length };
      });
      target[root + "/manifest.enc"] = seal(
        Buffer.from(JSON.stringify({ format: 1, root, at: "2026-11-03T00:00:00Z", entries })),
        key,
      ).toString("base64");
      const state = {
        source: { "images/photo.png": image.toString("base64") },
        target,
        db: { "archive-v1/case.json": changed.toString() },
      };
      if (scenario === "active")
        state.source["operations-v1/collection/2026-11-03.json"] = Buffer.from(
          JSON.stringify({ state: "running" }),
        ).toString("base64");
      if (skipped)
        state.source["operations-v1/backup.json"] = Buffer.from(
          JSON.stringify({ state: "ok", at: "2026-11-03T00:00:00Z" }),
        ).toString("base64");
      await fs.writeFile(path.join(dir, "state.json"), JSON.stringify(state));
      await fs.writeFile(path.join(dir, "cloudbase-objects.sql"), schema);
      const code = (await fs.readFile(new URL("./backup.mjs", import.meta.url), "utf8")).replace(
        /from ['"]@edgeone\/pages-blob['"]/,
        "from './fixture-store.mjs'",
      );
      await fs.writeFile(path.join(dir, "backup.mjs"), code);
      await fs.copyFile(
        new URL("./backup-core.mjs", import.meta.url),
        path.join(dir, "backup-core.mjs"),
      );
      await fs.writeFile(
        path.join(dir, "backup-policy.mjs"),
        (await fs.readFile(new URL("./backup-policy.mjs", import.meta.url), "utf8")).replace(
          /n\s*\*\s*60000/,
          "0",
        ),
      );
      await fs.writeFile(
        path.join(dir, "fixture-store.mjs"),
        `import fs from 'node:fs';import {createHash} from 'node:crypto';const RealDate=Date;globalThis.Date=class extends RealDate{constructor(...a){super(...(a.length?a:['${scenario === "window" ? "2026-11-03T01:40:00Z" : "2026-11-03T05:00:00Z"}']));}static now(){return RealDate.parse('${scenario === "window" ? "2026-11-03T01:40:00Z" : "2026-11-03T05:00:00Z"}');}};let reads=0;const file=new URL('./state.json',import.meta.url),s=JSON.parse(fs.readFileSync(file,'utf8'));const persist=()=>fs.writeFileSync(file,JSON.stringify(s));globalThis.fetch=async(_url,options)=>{s.rpcCalls=(s.rpcCalls||0)+1;persist();const q=JSON.parse(options.body);if(q.p_operation==='get'&&++reads===2&&${mutate}){s.db[q.p_key]='{"version":3}';persist();}return {ok:true,json:async()=>q.p_operation==='list'?{keys:Object.keys(s.db).filter(k=>k.startsWith(q.p_key)&&k>q.p_after).sort()}:{payload:s.db[q.p_key]}}};export function getStore({name}){const data=name==='auspex-data'?s.source:s.target;return {list:async({prefix=''})=>({blobs:Object.keys(data).filter(k=>k.startsWith(prefix)).sort().map(key=>({key,etag:createHash('sha256').update(data[key]).digest('hex')}))}),get:async k=>data[k]===undefined?null:Buffer.from(data[k],'base64'),set:async(k,b)=>{data[k]=Buffer.from(b).toString('base64');persist()},setJSON:async(k,v)=>{data[k]=Buffer.from(JSON.stringify(v)).toString('base64');persist()},delete:async k=>{delete data[k];persist()}}}`,
      );
      const env = {
        ...process.env,
        EDGEONE_API_TOKEN: "fixture-only",
        EDGEONE_PROJECT_ID: "fixture",
        GITHUB_EVENT_NAME: skipped ? "schedule" : "workflow_dispatch",
        AUSPEX_BACKUP_KEY: key.toString("base64"),
        AUSPEX_BACKUP_PRUNE: "true",
        AUSPEX_CLOUDBASE_ENV_ID: "fixture",
        AUSPEX_CLOUDBASE_NAMESPACE: "fixture",
        AUSPEX_CLOUDBASE_API_KEY: "fixture-only",
      };
      const log = execFileSync(process.execPath, [path.join(dir, "backup.mjs")], {
        env,
        encoding: "utf8",
        timeout: 10000,
      });
      if (deferred || skipped) {
        const after = JSON.parse(await fs.readFile(path.join(dir, "state.json"), "utf8"));
        assert.equal(after.rpcCalls || 0, 0);
        assert.deepEqual(after.target, target);
        assert.match(log, deferred ? /\"state\":\"deferred\"/ : /ALREADY_COMPLETED_TODAY/);
        return;
      }
      assert.match(log, /"reused":2/);
      assert.match(log, new RegExp('\"uploaded\":' + (mutate ? 2 : 1)));
      if (mutate) assert.match(log, /source-change-retry/);
      const after = JSON.parse(await fs.readFile(path.join(dir, "state.json"), "utf8")),
        manifestKeys = Object.keys(after.target).filter((k) => k.endsWith("/manifest.enc"));
      assert.equal(manifestKeys.length, 1);
      assert.notEqual(manifestKeys[0], root + "/manifest.enc");
      assert.ok(after.target[root + "/000001.enc"]);
      assert.equal(after.target[root + "/000000.enc"], undefined);
      const m = JSON.parse(unseal(Buffer.from(after.target[manifestKeys[0]], "base64"), key));
      assert.equal(m.format, 2);
      assert.equal(m.entries.length, 3);
      execFileSync(process.execPath, [path.join(dir, "backup.mjs"), "restore"], {
        env: {
          ...env,
          AUSPEX_RESTORE_MANIFEST: manifestKeys[0],
          AUSPEX_RESTORE_DIR: path.join(dir, "restored"),
        },
        timeout: 10000,
      });
      assert.deepEqual(await fs.readFile(path.join(dir, "restored/blob/images/photo.png")), image);
      assert.deepEqual(
        await fs.readFile(path.join(dir, "restored/database/archive-v1/case.json")),
        finalBody,
      );
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
