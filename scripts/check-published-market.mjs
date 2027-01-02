import {spawn} from 'node:child_process';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {recheckOutage} from './outage-recheck.mjs';
import {waitForPublication,githubPublishers} from './publication-wait.mjs';

await mkdir('action-health/observations',{recursive:true});
async function collect(){
  const path='action-health/observations/'+randomUUID()+'.json';
  const result=await new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,['scripts/verify-market-freshness.mjs'],{env:{...process.env,FRESHNESS_REPORT_PATH:path},stdio:['ignore','pipe','pipe']});
    let output='';for(const stream of [child.stdout,child.stderr])stream.on('data',s=>{output=(output+s).slice(-20000)});
    child.on('error',reject);child.on('close',code=>resolve({code,output}));
  });
  if(![0,1].includes(result.code))throw Error('巡檢未正常完成：'+result.output);
  let report;try{report=JSON.parse(await readFile(path,'utf8'))}catch(e){throw Error('巡檢未產生本次報告：'+result.output)}
  if(!Array.isArray(report.errors)||Boolean(result.code)!==Boolean(report.errors.length))throw Error('巡檢結論與報告不一致');
  return report;
}
// Only the health workflow has time for the long intraday wait; repair workflows verifying themselves do not.
const {report:initial,networkRetry}=await recheckOutage(await collect(),{recheck:collect,longWait:process.env.REPAIR_DISPATCH==='1',log:m=>console.log(m)});
let status;
try{status=githubPublishers({repository:process.env.GITHUB_REPOSITORY,selfRunId:process.env.GITHUB_RUN_ID,token:process.env.GH_TOKEN,api:process.env.GITHUB_API_URL})}
catch(e){status={find:async()=>{throw e}}}
// Only the scheduled/triggered health workflow may start a repair (REPAIR_DISPATCH=1); repair
// workflows verifying themselves only wait, so a failed repair cannot start another one.
const {dispatch,...lookup}=status;
const {report,audit}=await waitForPublication(initial,{...lookup,dispatch:process.env.REPAIR_DISPATCH==='1'?dispatch:undefined,recheck:collect});
report.publicationWait=audit;if(networkRetry)report.networkRetry=networkRetry;
if(audit.repairs)console.log('自動修復：'+audit.repairs.map(r=>r.name+' '+r.url).join('；'));
await writeFile('action-health/freshness.json',JSON.stringify(report,null,2));
console.table(report.series);
console.log('發布等待：'+audit.reason+(audit.attempted?'；'+Math.round(audit.elapsedMs/1000)+'秒':''));
if(report.pending?.length)console.log(report.pending.join('\n'));
if(report.errors.length){console.error(report.errors.join('\n'));process.exitCode=1}
