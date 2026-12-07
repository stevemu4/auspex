import {existsSync,mkdirSync,readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {randomUUID} from 'node:crypto';

/** One owner per profile. Never delete Chrome's own Singleton files or reset login data. */
export function acquireProfileLock(profileDir:string) {
  const file=join(dirname(profileDir),'browser-session.lock');
  mkdirSync(dirname(file),{recursive:true});
  const token=randomUUID();
  for(let attempt=0;attempt<2;attempt++) {
    try {
      writeFileSync(file,JSON.stringify({pid:process.pid,token}),{flag:'wx',mode:0o600});
      return () => {try{if(JSON.parse(readFileSync(file,'utf8')).token===token)unlinkSync(file);}catch{}};
    } catch(e) {
      if((e as NodeJS.ErrnoException).code!=='EEXIST')throw e;
      let prior:{pid:number;token:string};
      try{prior=JSON.parse(readFileSync(file,'utf8'));}catch{throw Error('BROWSER_PROFILE_IN_USE');}
      if(!Number.isSafeInteger(prior.pid)||prior.pid<1)throw Error('BROWSER_PROFILE_IN_USE');
      try{process.kill(prior.pid,0);throw Error('BROWSER_PROFILE_IN_USE');}
      catch(err){if((err as NodeJS.ErrnoException).code!=='ESRCH')throw Error('BROWSER_PROFILE_IN_USE');}
      // A crashed owner may leave a stale lock; only remove the same dead owner's file.
      if(existsSync(file)&&JSON.parse(readFileSync(file,'utf8')).token===prior.token)unlinkSync(file);
    }
  }
  throw Error('BROWSER_PROFILE_IN_USE');
}
