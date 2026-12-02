import {shanghaiDate} from './time.ts';
type Run={startedAt:string;finishedAt:string|null;mode:string;accountsOk:number;error:string|null};
/** A sleeping Mac cannot drive Chrome. Retry after wake, bounded by the same daily detail cap.
 * Platform/login restrictions always require attention instead of automatic retry. */
export function scheduledSkip(runs:Run[],now=Date.now(),accountCount=13):string|null{
 const local=new Date(now+8*3600000);if(local.getUTCHours()*60+local.getUTCMinutes()<550)return 'BEFORE_WINDOW';
 const today=shanghaiDate(now);const attempts=runs.filter(r=>r.mode.startsWith('opencli')&&r.mode!=='opencli-delivery'&&shanghaiDate(Date.parse(r.startedAt))===today);
 if(attempts.some(r=>r.finishedAt&&(r.mode==='opencli-checked'||r.accountsOk>=accountCount&&(!r.error||r.error==='INCOMPLETE_NOTES'))))return 'ALREADY_CHECKED';
 if(attempts.some(r=>['OPENCLI_PLATFORM_RESTRICTED','OPENCLI_LOGIN_REQUIRED'].includes(r.error||'')))return 'PLATFORM_ATTENTION_REQUIRED';
 if(attempts.length>=3)return 'DAILY_ATTEMPT_LIMIT';
 const last=attempts[0];if(last&&now-Date.parse(last.finishedAt||last.startedAt)<15*60000)return 'RETRY_COOLDOWN';
 return null;
}

export function canRetryDelivery(runs:Run[],now=Date.now()){
 const day=shanghaiDate(now),attempts=runs.filter(r=>r.mode==='opencli-delivery'&&shanghaiDate(Date.parse(r.startedAt))===day);
 return attempts.length<3&&(!attempts[0]||now-Date.parse(attempts[0].finishedAt||attempts[0].startedAt)>=15*60000);
}
