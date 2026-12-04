import assert from 'node:assert/strict';
import fs from 'node:fs';
import {publicationGaps,publisherState,waitForPublication,githubPublishers} from './publication-wait.mjs';
const f=JSON.parse(fs.readFileSync('scripts/fixtures/market-health/publication-race-46899947277.json','utf8'));
const context={repository:'Lee200202/chaowei-etf-observatory',selfRunId:46899947277};
const initial={checkedAt:f.checkedAt,errors:f.errors,series:[]};
assert.equal((await waitForPublication({...initial,errors:[]},{find:()=>{throw Error('must not query GitHub for healthy data')}})).audit.reason,'already-current');
let clock=Date.parse(f.checkedAt),checks=0;
const stateAt=()=>{
  const jobs=f.jobs.map(j=>({name:j.name,status:clock>=Date.parse(j.completedAt)?'completed':clock>=Date.parse(j.startedAt)?'in_progress':'queued',conclusion:clock>=Date.parse(j.completedAt)?j.conclusion:null}));
  const completed=f.jobs.every(j=>clock>=Date.parse(j.completedAt));
  return publisherState({...f.publisher,status:completed?'completed':'in_progress',conclusion:completed?'success':null},jobs,context);
};
assert.deepEqual(publicationGaps(f.errors),['bank']);
assert.equal(stateAt().state,'active','real backup preparation counts before its publish job starts');
const replay=await waitForPublication(initial,{find:async()=>[stateAt()],inspect:async()=>[stateAt()],now:()=>clock,sleep:async ms=>{clock+=ms},recheck:async()=>{checks++;return{...initial,checkedAt:new Date(clock).toISOString(),errors:[]}}});
assert.equal(replay.audit.reason,'publication-completed-and-rechecked');
assert.equal(checks,1);assert.equal(replay.report.errors.length,0);
assert.ok(replay.audit.elapsedMs<120000);
assert.ok(clock>=Date.parse(f.jobs.find(j=>j.name==='publish').completedAt),'must wait for the actual bank publish completion');
assert.deepEqual(replay.audit.originalErrors,f.errors,'original failure remains in the audit');
assert.equal(replay.audit.elapsedMs,45000,'original timestamp replay waits 45 seconds, without wall-clock sleep');

const active={id:1,name:'Refresh bank static backup',state:'active'};
async function scenario({find=async()=>[active],inspect=async()=>[active],recheck=async()=>({...initial,errors:[]})}={}){
  let time=0,rechecks=0;
  const result=await waitForPublication(initial,{find,inspect,now:()=>time,sleep:async ms=>{time+=ms},recheck:async()=>{rechecks++;return recheck()}});
  return{...result,time,rechecks};
}
let r=await scenario();assert.equal(r.time,120000);assert.ok(r.report.errors.length);assert.equal(r.audit.reason,'publication-timeout');assert.equal(r.rechecks,0);
r=await scenario({find:async()=>[]});assert.equal(r.time,0);assert.equal(r.audit.attempted,false);assert.ok(r.report.errors.length);
r=await scenario({find:async()=>[{...active,name:'Refresh and verify VIX'}]});assert.equal(r.time,0);assert.ok(r.report.errors.length,'unrelated publisher never excuses a bank gap');
r=await scenario({inspect:async()=>[{...active,state:'failed'}]});assert.equal(r.time,15000);assert.ok(r.report.errors.length);assert.equal(r.rechecks,0);
r=await scenario({inspect:async()=>[{...active,state:'inactive'}]});assert.ok(r.report.errors.length,'cancelled/skipped/non-published jobs cannot pass');
r=await scenario({inspect:async()=>[{...active,state:'success'}],recheck:async()=>initial});assert.equal(r.audit.reason,'still-inconsistent-after-publication');assert.deepEqual(r.report.errors,f.errors);
r=await scenario({find:async()=>{throw Error('HTTP 403')}});assert.equal(r.time,0);assert.equal(r.audit.reason,'publisher-status-unavailable');assert.ok(r.report.errors.length);
assert.deepEqual(publicationGaps([...f.errors,'live: HTTP 503']),[],'source failures fail immediately even if a publisher exists');
for(const run of [{...f.publisher,head_branch:'other'},{...f.publisher,head_repository:{full_name:'other/repo'}},{...f.publisher,id:context.selfRunId}])assert.equal(publisherState(run,[],context),null);
assert.equal(publisherState({...f.publisher,status:'completed',conclusion:'success'},[{name:'backup',status:'completed',conclusion:'success'},{name:'publish',status:'completed',conclusion:'skipped'}],context).state,'inactive');

// Exercise the real API adapter with controlled responses: jobs, repository, branch and self-run filters.
let requests=0;
const adapter=githubPublishers({...context,token:'test-not-a-real-token',now:()=>0,request:async url=>{
  requests++;
  const payload=url.includes('/jobs?')?{jobs:[{name:'backup',status:'in_progress'}]}:{workflow_runs:[{...f.publisher,status:'in_progress'},{...f.publisher,id:context.selfRunId,status:'in_progress'},{...f.publisher,head_branch:'other',id:2,status:'in_progress'}]};
  return{ok:true,json:async()=>payload};
}});
assert.equal((await adapter.find(['bank'],120000)).length,1);assert.equal(requests,2);
if(process.env.GITHUB_ACTIONS==='true'&&process.env.GH_TOKEN){
  const live=githubPublishers({repository:process.env.GITHUB_REPOSITORY,selfRunId:process.env.GITHUB_RUN_ID,token:process.env.GH_TOKEN,api:process.env.GITHUB_API_URL});
  const runs=await live.find(['bank','fx','market'],Date.now()+30000);
  assert.ok(runs.every(r=>r&&String(r.id)!==process.env.GITHUB_RUN_ID));
  console.log('PASS live GitHub Actions read access and publisher lookup ('+runs.length+' relevant runs).');
}
// 2026-12-03 16:33 UTC: the delayed check saw cloud 12-03 / backup 12-02 with no backup running.
// With a dispatcher it starts the repair, waits for its publish (not two minutes) and judges a fresh check.
{
  const bankRace={...initial,errors:['官股靜態備份落後雲端：2026-12-02 < 2026-12-03','官股網站與雲端數值／日期不同：2026-12-03']};
  let time=0,polls=0,dispatched=[];
  const run={id:99,name:'Refresh bank static backup',url:'u',state:'inactive',status:'queued'};
  const res=await waitForPublication(bankRace,{find:async()=>[],dispatch:async g=>{dispatched.push(...g);return[run]},
    inspect:async()=>{polls++;return[polls<20?{...run,state:polls<3?'inactive':'active',status:polls<3?'queued':'in_progress'}:{...run,state:'success',status:'completed'}]},
    now:()=>time,sleep:async ms=>{time+=ms},recheck:async()=>({...bankRace,errors:[]})});
  assert.deepEqual(dispatched,['bank']);assert.equal(res.audit.reason,'repaired-and-rechecked');assert.equal(res.report.errors.length,0);
  assert.ok(time>120000&&time<900000,'repair wait may pass the two-minute cap but stays bounded');assert.equal(res.audit.repairs[0].id,99);
  const failedRepair=await waitForPublication(bankRace,{find:async()=>[],dispatch:async()=>[run],inspect:async()=>[{...run,state:'failed',status:'completed'}],now:()=>time,sleep:async ms=>{time+=ms},recheck:async()=>{throw Error('no recheck')}});
  assert.equal(failedRepair.audit.reason,'publisher-failed-or-stopped');assert.ok(failedRepair.report.errors.length>2);
  // Real run 47235450602: dispatched backup found nothing new, so its publish job was skipped. The recheck decides.
  const noChange=await waitForPublication(bankRace,{find:async()=>[],dispatch:async()=>[run],inspect:async()=>[{...run,state:'inactive',status:'completed',conclusion:'success'}],now:()=>time,sleep:async ms=>{time+=ms},recheck:async()=>({...bankRace,errors:[]})});
  assert.equal(noChange.audit.reason,'repaired-and-rechecked');assert.equal(noChange.report.errors.length,0);
  const cancelled=await waitForPublication(bankRace,{find:async()=>[],dispatch:async()=>[run],inspect:async()=>[{...run,state:'inactive',status:'completed',conclusion:'cancelled'}],now:()=>time,sleep:async ms=>{time+=ms},recheck:async()=>{throw Error('no recheck')}});
  assert.equal(cancelled.audit.reason,'publisher-failed-or-stopped','a cancelled repair still alerts');
  const noDispatch=await waitForPublication(bankRace,{find:async()=>[],now:()=>0,sleep:async()=>{},recheck:async()=>bankRace});
  assert.equal(noDispatch.audit.reason,'no-active-relevant-publisher','repair verify jobs (no dispatcher) never start another repair');
  const sourceDown=await waitForPublication({...initial,errors:['TWSE 來源日期核對：fetch failed']},{find:async()=>{throw Error('must not look')},dispatch:async()=>{throw Error('must not dispatch')}});
  assert.equal(sourceDown.audit.reason,'not-a-publication-only-gap');
  // Adapter guard: a repair that already succeeded in the last 30 minutes is not started again.
  const posts=[];const recentOk={id:5,name:'Refresh bank static backup',status:'completed',conclusion:'success',updated_at:new Date(1000000-600000).toISOString(),created_at:new Date(1000000-700000).toISOString(),head_repository:{full_name:context.repository},html_url:'h'};
  const guard=githubPublishers({...context,token:'test-not-a-real-token',now:()=>1000000,request:async(url,o)=>{if(o.method==='POST')posts.push(url);return{ok:true,json:async()=>({workflow_runs:[recentOk]})}}});
  await assert.rejects(guard.dispatch(['bank'],2000000,{sleep:async()=>{}}),/30 分鐘內已修復過仍不一致/);assert.equal(posts.length,0);
  let created=null;
  const fresh=githubPublishers({...context,token:'test-not-a-real-token',now:()=>1000000,request:async(url,o)=>{
    if(o.method==='POST'){posts.push(url);created={id:7,name:'Refresh bank static backup',status:'queued',created_at:new Date(1000000).toISOString(),head_branch:'main',head_repository:{full_name:context.repository},html_url:'r'};return{ok:true,json:async()=>null}}
    if(url.includes('/jobs?'))return{ok:true,json:async()=>({jobs:[]})};
    return{ok:true,json:async()=>({workflow_runs:created?[created]:[{...recentOk,updated_at:new Date(1000000-3600000).toISOString()}]})}}});
  const started=await fresh.dispatch(['bank'],2000000,{sleep:async()=>{}});
  assert.equal(posts.length,1);assert.match(posts[0],/refresh-bank\.yml\/dispatches$/);assert.equal(started[0].id,7);assert.equal(started[0].status,'queued');
  console.log('PASS repair dispatch: 12-03 bank race repaired in-run, failed repair alerts, no repeat within 30 minutes, verify jobs never dispatch.');
}
console.log('PASS publication wait: original bank race replayed; 120s cap, relevant trusted publisher only, self exclusion, publish failure/cancellation/API failure and persistent mismatches still alert.');
