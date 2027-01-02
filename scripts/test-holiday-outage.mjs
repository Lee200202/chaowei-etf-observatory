// Replays the failures of 2026-12-25 to 2027-01-01: eight holiday false alarms from the live bundle, four TAIFEX 403
// runs on the same holidays, and three short intraday outages. Real gaps must still fail.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawn} from 'node:child_process';
import {parseTwseCalendar,splitLiveErrors,checkTaiwanQuotes} from './market-session-health.mjs';
import {recheckOutage} from './outage-recheck.mjs';
import {latestTwseSession} from './market-health-core.mjs';

const calendar=parseTwseCalendar(JSON.parse(fs.readFileSync('scripts/fixtures/market-health/twse-calendar-2026.json','utf8')),2026);
const at=s=>new Date(s+':00+08:00');
const mis='證交所盤中統計：MIS 第1次：當日報價缺失或過期（20261224 13:33:00）；MIS 第2次：當日報價缺失或過期（20261224 13:33:00）；盤後報表尚無資料：很抱歉，沒有符合條件的資料! / 很抱歉，沒有符合條件的資料!';
const down='證交所盤中統計：MIS 第1次：Address unavailable: https://mis.twse.com.tw/stock/api/getStockInfo.jsp';
// The four 2026-12-25 runs, at their real times.
for(const t of ['10:30','10:45','11:20','16:58'])for(const e of [mis,down,'證交所盤中統計：HTTP 307'])
  assert.deepEqual(splitLiveErrors([e],at('2026-12-25T'+t),calendar),{errors:[],notes:[e]},t);
assert.deepEqual(splitLiveErrors([mis,'央行：HTTP 500'],at('2026-12-25T10:30'),calendar).errors,['央行：HTTP 500'],'other sources still alert on a holiday');
for(const t of ['08:30','09:05'])assert.equal(splitLiveErrors([mis],at('2026-12-28T'+t),calendar).errors.length,0,t+' before the live check starts');
for(const t of ['09:10','10:06','13:30','15:00','23:00'])assert.equal(splitLiveErrors([down],at('2026-12-28T'+t),calendar).errors.length,1,t+' on a trading day still alerts');
assert.equal(splitLiveErrors([mis],at('2026-12-25T10:30'),null).errors.length,1,'no calendar: cannot excuse');
// Holidays do not excuse a missing official close.
assert.equal(checkTaiwanQuotes({now:at('2026-12-25T10:30'),calendar,intraday:null,quote:null,upstream:'2026-12-24',published:{'history/market':'2026-12-23','history/0050':'2026-12-23'}}).errors.length,2);

// 2026-12-28 10:06 and 2026-12-29 12:12 / 12:52.
const outage={errors:['live: '+down,'大盤 交易時段缺少當日十分鐘內有效報價']},ok={errors:[]};
async function replay(first,later,longWait){
  const waits=[];let n=0;
  const r=await recheckOutage(first,{longWait,sleep:async ms=>{waits.push(ms/60000)},recheck:async()=>later[Math.min(n++,later.length-1)]});
  return{...r,waits};
}
let r=await replay(outage,[outage,ok],true);assert.deepEqual(r.waits,[5,5]);assert.equal(r.report,ok);assert.equal(r.networkRetry.recovered,true);
r=await replay(outage,[outage],true);assert.deepEqual(r.waits,[5,5,5]);assert.equal(r.report.errors.length,2,'a lasting outage is still reported');
r=await replay(outage,[outage],false);assert.deepEqual(r.waits,[3],'repair workflows have no time for the long wait');
r=await replay({errors:['TWSE 來源日期核對：fetch failed']},[ok],true);assert.deepEqual(r.waits,[3],'plain network errors keep the single three-minute recheck');
r=await replay({errors:[...outage.errors,'fx 落後 央行 已公布資料：2026-12-25 < 2026-12-28']},[ok],true);assert.deepEqual(r.waits,[],'a real gap is never delayed');
r=await replay(ok,[ok],true);assert.equal(r.networkRetry,null);

// The month without a session yet (2027-01-01) falls back to December.
const asked=[];
assert.equal(await latestTwseSession(at('2027-01-01T17:44'),async url=>{asked.push(url.match(/date=(\d+)/)[1]);
  return asked.length===1?{stat:'很抱歉，沒有符合條件的資料!'}:{stat:'OK',data:[['115/12/30'],['115/12/31']]}}),'2026-12-31');
assert.deepEqual(asked,['20270101','20261201']);

// The real updater in its own process, with TAIFEX refusing and TWSE answering as told. It must not write anything.
const files=['pages-data/options-pcr.json','pages-data/retail-ratio.json'];
const before=files.map(f=>fs.readFileSync(f,'utf8')),saved=before.map(t=>JSON.parse(t).days.at(-1)[0]).sort()[0];
const roc=d=>(+d.slice(0,4)-1911)+d.slice(4).replaceAll('-','/');
const next=new Date(Date.parse(saved)+86400000).toISOString().slice(0,10);
const run=(taifex,twse)=>new Promise((resolve,reject)=>{
  const mock=`const st=globalThis.setTimeout;globalThis.setTimeout=(f,ms,...a)=>st(f,0,...a);
globalThis.fetch=async url=>String(url).includes('taifex')?${taifex}:${twse};`;
  const child=spawn(process.execPath,['--import','data:text/javascript,'+encodeURIComponent(mock),'scripts/update-taifex-sentiment.mjs']);
  let out='';for(const s of [child.stdout,child.stderr])s.on('data',d=>out+=d);
  child.on('error',reject);child.on('close',code=>resolve({code,out}));
});
const refuse="new Response('',{status:403})",session=d=>`Response.json({stat:'OK',data:[['${roc(d)}']]})`;
const [current,missing,unknown,malformed]=await Promise.all([run(refuse,session(saved)),run(refuse,session(next)),
  run(refuse,"new Response('',{status:404})"),run("new Response('a,b\\n1,2')",session(saved))]);
assert.equal(current.code,0,current.out);assert.match(current.out,/沒有缺資料/);
assert.equal(missing.code,1,'a session we do not have must fail');assert.match(missing.out,/HTTP 403/);
assert.equal(unknown.code,1,'an unverifiable session must fail');
assert.equal(malformed.code,1,'a changed format must fail even with current data');assert.match(malformed.out,/格式異常/);
assert.deepEqual(files.map(f=>fs.readFileSync(f,'utf8')),before,'saved data untouched');
console.log('PASS holiday and outage: 8 live false alarms and 4 TAIFEX 403 runs replayed, 3 intraday outages rechecked; missing sessions, changed formats, lasting outages and other sources still fail.');
