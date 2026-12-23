import type {Store} from './store.ts';
import type {Account} from './config.ts';
import {officialRows,noteCapture,type SearchRow} from './opencli-capture.ts';
import {shanghaiDate} from './time.ts';
type State=Partial<Pick<Store,'quarantinedPushes'>> & Pick<Store,'toPush'|'setPushResult'|'detailOpens'|'addDetailOpen'|'hasNote'|'saveNote'>;
type Options={requireProfile?:boolean;store:State;loadAccounts:()=>Promise<Account[]>;cli:(...args:string[])=>Promise<unknown>;push:(notes:ReturnType<Store['toPush']>)=>Promise<{noteId:string;permanent?:boolean;status:import('./store.ts').PushStatus}[]>;maxDetails:number;capture?:boolean;sleep?:(ms:number)=>Promise<void>;log?:(value:unknown)=>void;now?:()=>number};
export async function collectCycle(o:Options){
 const now=o.now||Date.now,day=shanghaiDate(now()),pause=o.sleep||((ms)=>new Promise(r=>setTimeout(r,ms))),log=o.log||(()=>{}),attempted=new Set<string>();let accountsOk=0,totalAccounts=0,newNotes=0,pushed=0,skippedNotes=0,detailsLimited=false,fatal:string|null=null;
 const flush=async()=>{const notes=o.store.toPush().filter(n=>!attempted.has(n.noteId));if(!notes.length)return;notes.forEach(n=>attempted.add(n.noteId));try{const receipts=await o.push(notes);const batch=new Set(notes.map(n=>n.noteId));for(const r of receipts){if(!batch.delete(r.noteId))continue;o.store.setPushResult(r.noteId,r.status,r.status==='ok'?new Date(now()).toISOString():null,r.permanent===true);if(r.status==='ok')pushed++;}}catch{/* The durable outbox remains pending; no raw transport errors are logged. */}};
 // Delivery never depends on opening Chrome or consuming another note-detail slot.
 await flush();
 try{if(o.capture!==false){const accounts=await o.loadAccounts();totalAccounts=accounts.length;if(!totalAccounts)throw Error('NO_MATCHING_ACCOUNT');
 for(const a of accounts){
  if(o.store.detailOpens(day)>=o.maxDetails){detailsLimited=true;break;}
  await pause(2500);const raw=await o.cli('search',a.brand);if(!Array.isArray(raw))throw Error('OPENCLI_FORMAT');
  const selected=officialRows(raw as SearchRow[],a).sort((a,b)=>(b.published_at||'').localeCompare(a.published_at||'')).filter(r=>!o.store.hasNote(new URL(r.url).pathname.split('/').at(-1)!)).slice(0,2);
  for(const row of selected){if(o.store.detailOpens(day)>=o.maxDetails){detailsLimited=true;break;}await pause(2500);o.store.addDetailOpen(day);const fields=await o.cli('note',row.url);
   try{const n=noteCapture(row,fields as {field:string;value:string}[],a,new Date(now()).toISOString());if(o.requireProfile&&!n.verifiedProfile)throw Error("AUTHOR_MISMATCH");o.store.saveNote(n);newNotes++;}catch(e){const code=e instanceof Error?e.message:'';if(!['INCOMPLETE_NOTE','AUTHOR_MISMATCH'].includes(code))throw e;skippedNotes++;log({account:a.entityId,noteId:new URL(row.url).pathname.split('/').at(-1),skipped:code});}
  }
  accountsOk++;await flush();log({account:a.entityId,checked:true,newCandidates:selected.length});
 }
 }}catch(e){fatal=e instanceof Error&&/^[A-Z_]+$/.test(e.message)?e.message:'COLLECTOR_FAILED';}
 finally{await flush();}
 const quarantined=o.store.quarantinedPushes?.().length??0;
 const pending=o.store.toPush().length + quarantined;
 if(quarantined) log({quarantined,pending});
 // An incomplete note must never overwrite a delivery failure and suppress recovery.
 const error=fatal||(pending?'PUSH_INCOMPLETE':skippedNotes?'INCOMPLETE_NOTES':null);
 return {accountsOk,totalAccounts,newNotes,pushed,pending,quarantined,skippedNotes,detailsLimited,error,complete:totalAccounts>0&&accountsOk===totalAccounts};
}
