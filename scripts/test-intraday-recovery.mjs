import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {taiwanApiIssue} from './market-session-health.mjs';

const failed=JSON.parse(fs.readFileSync('scripts/fixtures/market-health/run-46346775715.json','utf8'));
let clock=Date.parse(failed.now),calls=0,sleeps=0;
class Clock extends Date {constructor(...args){super(...(args.length?args:[clock]))}static now(){return clock}}
const cache=new Map();
const response=data=>({getResponseCode:()=>200,getContentText:()=>JSON.stringify(data)});
const noReport=()=>response({stat:'很抱歉，沒有符合條件的資料!',data:[]});
const good={c:'t00',d:'20261130',t:'11:23:00',z:'40864.15',m:'7049577'};
let feed=()=>response({msgArray:[]});
const box={Date:Clock,Utilities:{sleep:()=>sleeps++},
  CacheService:{getScriptCache:()=>({get:k=>cache.get(k)||null,put:(k,v)=>cache.set(k,v)})},
  UrlFetchApp:{fetch:()=>{calls++;return feed()},fetchAll:urls=>urls.map(noReport)}};
vm.createContext(box);
vm.runInContext(fs.readFileSync('gas-src/Code.template.gs','utf8'),box);
for(const name of ['brfNear_','cbcFx_','oilSpot_','oilFuture_','yahooMarketQuote_'])box[name]=()=>({});
box.getVixMarket=()=>({errors:[]});box.liveFromStore_=()=>null;

// Exact archived consumer inputs: an HTTP-200 bundle with intraday:null must retry.
assert.match(taiwanApiIssue('live',{intraday:failed.intraday},new Date(clock),failed.calendar),/大盤/);
assert.equal(taiwanApiIssue('quote&code=0050',failed.quote,new Date(clock),failed.calendar),null);
let data=box.getLiveMarket();
assert.equal(data.intraday,null);assert.equal(calls,2);assert.equal(sleeps,1);
assert.match(data.errors.join(),/MIS 第1次.*MIS 第2次.*盤後報表尚無資料/);
assert.equal(cache.has('live-v10'),false,'a null quote must not poison the shared four-minute cache');

calls=0;feed=()=>response({msgArray:calls===1?[]:[good]});
data=box.getLiveMarket();assert.equal(calls,2,'empty first response gets one bounded retry');
assert.equal(data.intraday.time,'11:23:00');assert.equal(data.intraday.index,40864.15);
assert.equal(taiwanApiIssue('live',data,new Date(clock),failed.calendar),null);
assert.equal(cache.has('live-v10'),true);

// A later outage may use a still-fresh observation, keeping the real source time.
cache.delete('live-v10');feed=()=>response({msgArray:[]});
clock+=60000;data=box.getLiveMarket();
assert.equal(data.intraday.time,'11:23:00');assert.equal(data.errors.length,0);
assert.match(data.warnings.join(),/沿用/);

// Even a cached bundle cannot outlive its source timestamp. Nor can stale MIS data.
clock=Date.parse('2026-11-30T11:34:00+08:00');feed=()=>response({msgArray:[good]});
data=box.getLiveMarket();assert.equal(data.intraday,null);assert.ok(data.errors.length);
assert.match(taiwanApiIssue('live',data,new Date(clock),failed.calendar),/大盤/);
assert.equal(box.intradayFresh_({...data.intraday,...{date:'2026-11-27',time:'11:33:00',index:1,lots:1}}),false);
assert.equal(box.intradayFresh_({date:'2026-11-30',time:'11:40:00',index:1,lots:1}),false);
assert.equal(box.intradayFresh_({date:'2026-11-30',time:'11:33:00',index:1,lots:0}),false);
console.log('PASS intraday recovery: archived 11:23 null payload, bounded retry, diagnostics, no null cache, timestamp-preserving fallback, stale/future/zero rejection.');
