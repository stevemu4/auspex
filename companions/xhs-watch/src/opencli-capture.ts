import {profile} from "./source-check.ts";
import type {Account} from './config.ts';
import type {NoteRecord} from './store.ts';
import {parseCount} from './time.ts';
export type SearchRow={author:string;author_url:string;url:string;title:string;published_at?:string};
export function officialRows(rows:SearchRow[],account:Account):SearchRow[]{
 const expected=new URL(account.profileUrl).pathname.replace(/\/$/,'');
 return rows.filter(r=>{try{const a=new URL(r.author_url),n=new URL(r.url);return ['www.xiaohongshu.com','xiaohongshu.com'].includes(a.hostname)&&a.pathname.replace(/\/$/,'')===expected&&['www.xiaohongshu.com','xiaohongshu.com'].includes(n.hostname)&&/^\/(?:explore|search_result)\/[a-f0-9]{24}$/.test(n.pathname);}catch{return false;}});
}
export function noteCapture(row:SearchRow,fields:{field:string;value:string}[],a:Account,now=new Date().toISOString()):NoteRecord{
 if(!officialRows([row],a).length)throw Error('AUTHOR_MISMATCH');
 const n=Object.fromEntries(fields.map(f=>[f.field,f.value]));
 if(n.author!==row.author||!n.content?.trim())throw Error('INCOMPLETE_NOTE');
 const id=new URL(row.url).pathname.split('/').at(-1)!;
 if(n.note_id&&n.note_id!==id)throw Error('AUTHOR_MISMATCH');
 const verifiedProfile=profile(n.author_url);
 if(n.author_url&&(!verifiedProfile||verifiedProfile!==profile(a.profileUrl)))throw Error('AUTHOR_MISMATCH');
 const publication=publicationEvidence(n.published_at_explicit||'',n.published_raw||'',now);
 let images:string[]=[];try{const raw=JSON.parse(n.images||'[]');if(Array.isArray(raw))images=[...new Set(raw.filter((u:unknown)=>{try{const url=new URL(String(u));return typeof u==='string'&&u.length<=2000&&['https:','http:'].includes(url.protocol)&&url.hostname.endsWith('.xhscdn.com')&&!url.username&&!url.password&&!url.port;}catch{return false;}}))].slice(0,9) as string[];}catch{}
 // OpenCLI search's published_at is inferred from the ObjectID, not visible publication evidence.
 // Never promote it into a verified publication or activity date.
 return {...(verifiedProfile?{verifiedProfile}:{}),noteId:id,account:a.entityId,brand:a.brand,url:'https://www.xiaohongshu.com/explore/'+id,title:n.title||row.title,body:n.content,tags:(n.tags||'').split(',').map(t=>t.trim()).filter(Boolean),images,publishedRaw:publication.raw,publishedAt:publication.at,precision:publication.precision,likes:parseCount(n.likes),collects:parseCount(n.collects),comments:parseCount(n.comments),firstSeenAt:now,pushedAt:null,pushStatus:'pending'};
}

/** Only page publication metadata or a visible unambiguous calendar date counts as evidence. */
export function publicationEvidence(explicit:string,visible:string,capturedAt:string){
 const raw=(visible||explicit||'发布时间待核').slice(0,200);const missing={at:null,precision:null,raw};
 if(/编辑|更新/.test(visible))return missing;
 let iso:string|null=null,precision:'minute'|'day'='day';
 if(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/.test(explicit)){iso=explicit;precision='minute';}
 else{const full=(explicit||visible).match(/(?:^|[^\d])(20\d{2})[-年/.](\d{1,2})[-月/.](\d{1,2})(?:日|\b)/);if(full){const date=full[1]+'-'+full[2].padStart(2,'0')+'-'+full[3].padStart(2,'0');const valid=new Date(date+'T00:00:00Z');if(!Number.isFinite(valid.getTime())||valid.toISOString().slice(0,10)!==date)return missing;iso=date+'T00:00:00+08:00';}}
 if(!iso||!Number.isFinite(Date.parse(iso))||Date.parse(iso)>Date.parse(capturedAt)+300000)return missing;
 return {at:new Date(iso).toISOString(),precision,raw};
}
