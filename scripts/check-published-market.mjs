import {spawn} from 'node:child_process';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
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
const initial=await collect();
let status;
try{status=githubPublishers({repository:process.env.GITHUB_REPOSITORY,selfRunId:process.env.GITHUB_RUN_ID,token:process.env.GH_TOKEN,api:process.env.GITHUB_API_URL})}
catch(e){status={find:async()=>{throw e}}}
const {report,audit}=await waitForPublication(initial,{...status,recheck:collect});
report.publicationWait=audit;
await writeFile('action-health/freshness.json',JSON.stringify(report,null,2));
console.table(report.series);
console.log('發布等待：'+audit.reason+(audit.attempted?'；'+Math.round(audit.elapsedMs/1000)+'秒':''));
if(report.pending?.length)console.log(report.pending.join('\n'));
if(report.errors.length){console.error(report.errors.join('\n'));process.exitCode=1}
