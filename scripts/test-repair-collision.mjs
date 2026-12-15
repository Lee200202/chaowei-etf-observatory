// Replays the 2026-12-15 (Taipei) failures: 01:22 three colliding repairs, 15:54 margin false alarm.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {publicationGaps,publisherState,repairFiles,waitForPublication,githubPublishers} from './publication-wait.mjs';
import {marginPublicationState} from './margin-health.mjs';
import {browserSeries} from './browser-series.mjs';

const f=JSON.parse(fs.readFileSync('scripts/fixtures/market-health/repair-collision-49346891986.json','utf8'));
const repository='Lee200202/chaowei-etf-observatory',context={repository,selfRunId:49346891986};
const initial={checkedAt:f.checkedAt,errors:f.errors,series:[]},healthy={...initial,errors:[]};

// 1. The real errors of that night start the full deploy alone.
const gaps=publicationGaps(f.errors);
assert.deepEqual([...gaps].sort(),['bank','fx','market']);
assert.deepEqual(repairFiles(gaps),['deploy-pages.yml']);
assert.deepEqual(repairFiles(['bank']),['refresh-bank.yml']);
assert.deepEqual(repairFiles(['fx']),['refresh-taiwan-close.yml']);
const posts=[];let created=null;
const api=githubPublishers({...context,token:'test-not-a-real-token',now:()=>1000000,request:async(url,o)=>{
  if(o.method==='POST'){posts.push(url);created={id:7,name:'Deploy ETF observatory',status:'queued',created_at:new Date(1000000).toISOString(),head_branch:'main',head_repository:{full_name:repository},html_url:'r'};return{ok:true,json:async()=>null}}
  return{ok:true,json:async()=>url.includes('/jobs?')?{jobs:[]}:{workflow_runs:created?[created]:[]}};
}});
const started=await api.dispatch(gaps,2000000,{sleep:async()=>{}});
assert.equal(posts.length,1);assert.match(posts[0],/deploy-pages\.yml\/dispatches$/);assert.equal(started.length,1);

// 2. The displaced publishes are recognised; the deploy that really failed stays a failure.
const states=f.runs.map(r=>publisherState(r,r.jobs,context));
assert.deepEqual(states.map(s=>s.state),['failed','superseded','superseded']);
const bank=f.runs[2];
const changed=patch=>publisherState(bank,bank.jobs.map(j=>j.name==='publish'?{...j,...patch}:j),context).state;
assert.equal(changed({runner_id:12,steps:[{name:'Set up job',conclusion:'cancelled'}]}),'failed','a publish stopped while running is a failure');
assert.equal(changed({conclusion:'failure'}),'failed');
assert.equal(publisherState(bank,bank.jobs.map(j=>j.name==='backup'?{...j,conclusion:'failure'}:j),context).state,'failed');

const bankOnly={...initial,errors:['官股靜態備份落後雲端：2026-12-11 < 2026-12-14']};
async function replay(recheck,inspected=[states[2]]){
  let time=0,checks=0;
  const r=await waitForPublication(bankOnly,{find:async()=>[],dispatch:async()=>[{...states[2],state:'active'}],inspect:async()=>inspected,
    now:()=>time,sleep:async ms=>{time+=ms},recheck:async()=>recheck(++checks)});
  return{...r,checks,time};
}
let r=await replay(()=>healthy);
assert.equal(r.audit.reason,'superseded-and-rechecked');assert.equal(r.report.errors.length,0);assert.equal(r.checks,1);
r=await replay(n=>n<3?bankOnly:healthy);
assert.equal(r.report.errors.length,0,'the job that took its place may still be publishing');assert.equal(r.checks,3);
r=await replay(()=>bankOnly);
assert.equal(r.audit.reason,'superseded-and-still-inconsistent');assert.deepEqual(r.report.errors,bankOnly.errors,'stale data still alerts');
assert.equal(r.checks,3);assert.ok(r.time<900000);
r=await replay(()=>{throw Error('no recheck')},[states[0]]);
assert.equal(r.audit.reason,'publisher-failed-or-stopped','a real failure is never excused');

// 3. Margin: 15:54 waits for the nightly gates; after 08:30 the next morning, or with an older gap, it alerts.
const days=['2026-12-11','2026-12-14','2026-12-15'],at=s=>new Date(s+'+08:00');
assert.equal(marginPublicationState('2026-12-14',days,new Date('2026-12-15T07:54:55Z')),'awaiting-evening-publish');
assert.equal(marginPublicationState('2026-12-14',days,at('2026-12-15T21:59:00')),'awaiting-evening-publish');
assert.equal(marginPublicationState('2026-12-14',days,at('2026-12-16T08:29:00')),'awaiting-evening-publish');
assert.equal(marginPublicationState('2026-12-14',days,at('2026-12-16T08:30:00')),'stale');
assert.equal(marginPublicationState('2026-12-11',days,at('2026-12-15T15:54:00')),'stale','an older gap gets no grace');
assert.equal(marginPublicationState(null,days,at('2026-12-15T15:54:00')),'stale');
assert.equal(marginPublicationState('2026-12-15',days,at('2026-12-15T23:00:00')),'current');

// 4. Both writers of docs/data/fx.json produce the same bytes.
const full={days:Array.from({length:9000},(_,i)=>({date:String(i),value:i})),latest:'x',source:'s',unit:'u'};
assert.equal(JSON.parse(browserSeries(full)).days.length,9000,'the website carries the whole history');
const source=name=>fs.readFileSync('scripts/'+name,'utf8');
for(const name of ['build-pages.mjs','update-macro-snapshots.mjs'])assert.match(source(name),/browserSeries\(/,name+' must use the shared format');
console.log('PASS repair collision: one deploy for all gaps, displaced publish rechecked, real failures and stale data still alert, margin waits for the nightly gates, one fx.json format.');
