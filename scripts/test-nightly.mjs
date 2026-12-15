// Nightly gates 22:00 → 01:30 → 07:30: skip when current, retry, hand over to the next gate, alert only in the morning.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {evaluate,due,required,overdue,runGate,stageAt,attemptsAt,usSession,lastFriday,ITEMS} from './nightly-core.mjs';
import {parseChipDay,mergeRows} from './chips-core.mjs';
import {mergeDays} from './browser-series.mjs';

const at=s=>new Date(s+'+08:00'),T='2026-12-15',Y='2026-12-14';
assert.deepEqual(['2026-12-15T22:00:00','2026-12-16T01:30:00','2026-12-16T07:30:00'].map(s=>stageAt(at(s))),['evening','night','morning']);
assert.equal(usSession(at('2026-12-15T22:00:00')),Y);assert.equal(usSession(at('2026-12-15T05:00:00')),'2026-12-11','Monday\'s US session is not over yet');
assert.equal(usSession(at('2026-12-14T07:30:00')),'2026-12-11','Monday morning: last session is Friday');
assert.equal(lastFriday(at('2026-12-12T07:30:00')),'2026-12-11');assert.equal(lastFriday(at('2026-12-11T22:00:00')),'2026-12-04');

const all=(date,patch={})=>({...Object.fromEntries(ITEMS.map(i=>[i.key,date])),vix:Y,oil:Y,holders:'2026-12-11',...patch});
// 22:00 with everything in: nothing is due. The bank total is only due from 01:30.
let rows=evaluate({saved:all(T,{bank:Y}),expected:T,now:at('2026-12-15T22:00:00')});
assert.equal(due(rows).length,0);assert.equal(rows.find(r=>r.key==='bank').status,'later');
rows=evaluate({saved:all(T,{bank:Y,vix:Y,oil:Y}),expected:T,now:at('2026-12-16T01:30:00')});
assert.deepEqual(due(rows).map(r=>r.key),['bank']);
// Holidays and typhoon days: TWSE lists no new session, so nothing is missing.
assert.equal(due(evaluate({saved:all(T),expected:T,now:at('2026-12-16T22:00:00')})).filter(r=>!r.soft).length,0);

// The loop, with a source that answers on a chosen attempt.
async function gate(start,saved,{works=()=>true,expected=T,upstream}={}){
  let clock=+at(start);const calls=[],slept=[],now=()=>new Date(clock),state={...saved};
  const result=await runGate({now,read:async()=>({...state}),upstream:upstream||(async()=>expected),
    sleep:async ms=>{slept.push(ms);clock+=ms},
    runJob:async job=>{calls.push(job);const n=calls.filter(x=>x===job).length;
      if(!works(job,n))throw Error('HTTP 503');for(const i of ITEMS)if(i.job===job)state[i.key]=i.expected==='us'?usSession(now()):i.expected==='week'?lastFriday(now()):expected}});
  return{...result,calls,slept,state};
}
let r=await gate('2026-12-15T22:00:00',all(T,{bank:Y}));
assert.deepEqual([r.calls.length,r.tries,r.slept.length],[0,0,0],'already current: no request, no waiting');
r=await gate('2026-12-15T22:00:00',all(T,{bank:Y,margin:Y,chips:Y}));
assert.deepEqual(r.calls,['margin','chips'],'only what is missing is fetched');assert.equal(r.unresolved.length,0);assert.equal(r.slept.length,0);
r=await gate('2026-12-15T22:00:00',all(Y));
assert.deepEqual(r.calls.slice(0,4),['history','intraday','margin','fx'],'trading days first');assert.ok(!r.calls.includes('bank'));assert.equal(r.unresolved.length,0);
r=await gate('2026-12-15T22:00:00',all(T,{bank:Y,margin:Y}),{works:(j,n)=>n===3});
assert.deepEqual([r.tries,r.slept],[3,[600000,600000]],'third try works, ten minutes apart');assert.equal(r.unresolved.length,0);
// Evening and night failures hand over; the morning one alerts.
const down={works:j=>j!=='margin'};
r=await gate('2026-12-15T22:00:00',all(T,{bank:Y,margin:Y}),down);
assert.deepEqual([r.tries,r.unresolved.map(x=>x.key),r.overdue.length],[3,['margin'],0]);assert.equal(r.state.margin,Y,'old data is kept');
r=await gate('2026-12-16T01:30:00',r.state,down);
assert.deepEqual(r.unresolved.map(x=>x.key),['margin']);assert.equal(r.state.bank,T,'bank is collected at the second gate');assert.equal(r.overdue.length,0);
const morning=await gate('2026-12-16T07:30:00',r.state,down);assert.deepEqual(morning.overdue.map(x=>x.key),['margin']);
r=await gate('2026-12-16T07:30:00',r.state);assert.equal(r.overdue.length,0,'recovered at the third gate');assert.equal(r.state.margin,T);
// The next evening still asks for a day that failed in the morning.
r=await gate('2026-12-16T22:00:00',morning.state);assert.ok(r.calls.includes('margin'));assert.equal(r.unresolved.length,0);
// A soft item (US holiday) is tried once and never waits or alerts.
r=await gate('2026-12-16T07:30:00',all(T,{vix:'2026-12-11'}),{works:j=>j!=='vix'});
assert.deepEqual([r.calls.filter(x=>x==='vix').length,r.slept.length,r.overdue.length],[1,0,0]);
// TWSE itself unreachable: never reported as complete.
r=await gate('2026-12-16T07:30:00',all(T),{upstream:async()=>{throw Error('fetch failed')},works:()=>false});
assert.ok(r.unresolved.length>0);assert.ok(r.overdue.length>0);assert.ok(r.errors.some(e=>/最新交易日/.test(e)));
// A run GitHub starts hours late, in the afternoon, looks once and raises no alert about today.
assert.equal(attemptsAt(at('2026-12-15T15:54:00')),1);
assert.equal(overdue(evaluate({saved:all(Y),expected:T,now:at('2026-12-15T13:50:00')}),at('2026-12-15T13:50:00')).length,0);
assert.ok(required(evaluate({saved:all(Y),expected:T,now:at('2026-12-15T15:54:00')})).length>0);

// History only grows.
assert.deepEqual(mergeDays([{date:'1990-01-02',value:1},{date:'2026-01-02',value:2}],[{date:'2026-01-02',value:3},{date:'2026-01-05',value:4}]).map(x=>x.date+x.value),['1990-01-021','2026-01-023','2026-01-054']);
assert.deepEqual(mergeRows([['2016-10-20',1],['2026-12-14',2]],[['2026-12-15',3]]).map(x=>x[0]),['2016-10-20','2026-12-14','2026-12-15']);
for(const f of ['update-vix.mjs','update-taifex-sentiment.mjs','build-pages.mjs','browser-series.mjs'])assert.ok(!fs.readFileSync('scripts/'+f,'utf8').includes('slice(-2700)'),f+' must not cut saved history');
assert.ok(!/have\.entries\(\)\]\.sort\(.*\)\.slice\(/.test(fs.readFileSync('scripts/update-intraday.mjs','utf8')),'saved intraday days are never dropped');

// TWSE changed the foreign column on 2017-12-18; a day without margin balances is marked as incomplete.
const base=['證券代號','證券名稱'],held={fields:[...base,'發行股數','全體外資及陸資持有股數'],data:[['0050 ','',"1,000",'400']]};
const trades=name=>({fields:[...base,name,'投信買賣超股數','自營商買賣超股數','三大法人買賣超股數'],data:[['0050','','1,000','-2','3','1,001'],['2330','','1','1','1','3']]});
const mg=Array(16).fill('0');mg[0]='0050';mg[6]='452';mg[12]='649';const report={stat:'OK',tables:[{},{data:[mg]}]},codes=new Set(['0050']);
for(const name of ['外資買賣超股數','外陸資買賣超股數(不含外資自營商)'])
  assert.deepEqual([...parseChipDay('2017-01-03',trades(name),held,report,codes).rows],[['0050',['2017-01-03',1000,-2,3,1001,400,1000,452,649]]]);
assert.throws(()=>parseChipDay('2017-01-03',trades('改名'),held,report,codes),/缺少欄位/);
const early=parseChipDay(T,trades('外資買賣超股數'),held,{stat:'沒有資料'},codes);assert.equal(early.marginReady,false);assert.equal(early.rows.get('0050')[7],null);

// Chart rows: split restated, months summed, balances taken at month end.
const box={};vm.createContext(box);vm.runInContext(fs.readFileSync('worker/chip-history-core.js','utf8')+';this.C=ChipHistory',box);
const day=(d,n,m)=>[d,n,0,0,n,100,1000,m,0],sample=[day('2025-05-30',10,5),day('2025-06-02',20,6),day('2025-06-18',40,30),day('2025-06-19',-10,null)],adjustments=[{date:'2025-06-18',factor:4}];
assert.deepEqual(JSON.parse(JSON.stringify(box.C.series(sample,{range:0,adjustments}))).map(x=>[x[0],x[1],x[7]]),[['2025-05-30',40,20],['2025-06-19',110,30]]);
assert.equal(box.C.series(sample,{range:2}).length,2);assert.equal(sample[0][1],10,'saved rows are not modified');

// Apps Script trigger: token stays in the property, bad token stops at once, transient errors are retried.
const props=new Map(),log=[];let codesOut=[],requests=[],created=[],hour=22,recovered=0;
const gs={console:{log(){},warn(){}},storeProps_:()=>({getProperty:k=>props.get(k)||null}),store_:()=>({}),storeLog_:(s,f,m)=>log.push(m),taipeiNow_:()=>({getUTCHours:()=>hour}),
  recoverBankHistory:()=>{recovered++},Utilities:{sleep(){}},UrlFetchApp:{fetch:(u,o)=>{requests.push([u,o]);return{getResponseCode:()=>codesOut.shift()}}},
  ScriptApp:{getProjectTriggers:()=>created.map(()=>({getHandlerFunction:()=>'startNightlyUpdate'})),deleteTrigger:()=>created.pop(),
    newTrigger:()=>{const t={};const b={timeBased:()=>b,inTimezone:z=>(t.z=z,b),everyDays:()=>b,atHour:h=>(t.h=h,b),nearMinute:m=>(t.m=m,b),create:()=>created.push(t)};return b}}};
vm.createContext(gs);vm.runInContext(fs.readFileSync('gas-src/NightlyTrigger.gs','utf8'),gs);
assert.throws(()=>gs.setupNightlyUpdate(),/GITHUB_ACTIONS_TOKEN/);assert.equal(created.length,0);
props.set('GITHUB_ACTIONS_TOKEN','test-not-a-real-token');codesOut=[401];
assert.throws(()=>gs.setupNightlyUpdate(),/權杖/);assert.equal(requests.length,1);assert.equal(created.length,0,'no triggers with a bad token');
codesOut=[502,204];assert.equal(gs.setupNightlyUpdate().triggers,3);assert.deepEqual(created.map(t=>[t.h,t.m,t.z]),[[22,0,'Asia/Taipei'],[1,30,'Asia/Taipei'],[7,30,'Asia/Taipei']]);
codesOut=[204];gs.setupNightlyUpdate();assert.equal(created.length,3,'running setup again does not add triggers');
assert.equal(recovered,0);hour=1;codesOut=[204];gs.startNightlyUpdate();assert.equal(recovered,1);
assert.ok(!JSON.stringify(log).includes('test-not-a-real-token'));assert.match(requests.at(-1)[0],/nightly-update\.yml\/dispatches$/);
console.log('PASS nightly gates: skip when current, three tries, 22:00→01:30→07:30 hand-over, morning-only alert, next-day catch-up, history only grows, split-adjusted charts, token-safe trigger.');
