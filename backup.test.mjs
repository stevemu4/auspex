import {test} from 'node:test';import assert from 'node:assert/strict';
import {seal,unseal,retention,safeKey,fullList,pool} from './backup-core.mjs';
test('authenticated encryption roundtrip, corruption and wrong key rejected',()=>{const key=Buffer.alloc(32,7),body=Buffer.from('private credentials and binary\0');const encrypted=seal(body,key);assert.ok(!encrypted.includes(body));assert.deepEqual(unseal(encrypted,key),body);assert.throws(()=>unseal(encrypted,Buffer.alloc(32,8)));encrypted[encrypted.length-1]^=1;assert.throws(()=>unseal(encrypted,key));});
test('all pages included; repeated cursors rejected',async()=>{let n=0;assert.equal((await fullList({list:async()=>++n===1?{blobs:[{key:'a'}],cursor:'next'}:{blobs:[{key:'b'}]}})).length,2);await assert.rejects(fullList({list:async()=>({blobs:[],cursor:'same'})}),/PAGINATION_LOOP/);});
test('restore keys cannot escape target',()=>{for(const s of ['../x','/x','a/../../x','a\\b','a//b'])assert.throws(()=>safeKey(s));assert.equal(safeKey('archive-v1/owner/cases/a.json'),'archive-v1/owner/cases/a.json');});
test('retains 7 daily and 4 weekly, never selects newest',()=>{const m=Array.from({length:40},(_,i)=>({root:'backup-'+i,at:new Date(Date.UTC(2026,9,1+i)).toISOString()}));const expired=retention(m),kept=m.filter(x=>!expired.includes(x));for(let i=33;i<40;i++)assert.ok(kept.includes(m[i]));assert.ok(kept.length>=9);assert.ok(kept.includes(m[39]));});

test('backup workers bound concurrent reads and await every item',async()=>{for(const concurrency of [4,8]){let active=0,peak=0;const done=[];await pool(Array.from({length:17},(_,i)=>i),async i=>{active++;peak=Math.max(peak,active);await new Promise(r=>setTimeout(r,1));done.push(i);active--;},concurrency);assert.equal(peak,concurrency);assert.equal(new Set(done).size,17);assert.equal(active,0);}});

 test('temporary transfer failure retries; integrity failure never retries',async()=>{
 const {retryTransient}=await import('./backup-core.mjs');let calls=0;const delays=[];
 assert.equal(await retryTransient(async()=>{if(++calls<3)throw Error('COS returned 503: unavailable');return 7;},async n=>delays.push(n)),7);assert.equal(calls,3);assert.deepEqual(delays,[1000,2000]);
 calls=0;await assert.rejects(()=>retryTransient(async()=>{calls++;throw Error('BACKUP_VERIFY_FAILED');},async()=>{}),/BACKUP_VERIFY_FAILED/);assert.equal(calls,1);
 });
