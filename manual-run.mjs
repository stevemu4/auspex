import {createRunner} from './runner.cjs';
import {notify} from './monitor-core.mjs';
try{
 const result=await createRunner({env:{...process.env,AUSPEX_SCHEDULE_WINDOW:'false'},windowMs:840000})();
 console.log(JSON.stringify(result));
 if(!['done','idle','budget_reached'].includes(result.state)){await notify('手动采集批次未完整完成：'+result.state);process.exitCode=1;}
}catch{await notify('手动采集批次失败，进度保留，请检查运行记录。').catch(()=>{});console.error('COLLECTION_BATCH_FAILED');process.exitCode=1;}

