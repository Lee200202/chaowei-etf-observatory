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
console.log('PASS publication wait: original bank race replayed; 120s cap, relevant trusted publisher only, self exclusion, publish failure/cancellation/API failure and persistent mismatches still alert.');
