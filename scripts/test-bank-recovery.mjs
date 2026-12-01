import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {bankPublicationState,checkBankPublication} from './bank-health.mjs';
const at=s=>new Date(s+'+08:00');
const old={rows:[['2026-11-27',392.438,39308.1]]};
const fixed={rows:[...old.rows,['2026-11-30',-139.375,41119.6]]};
const now=at('2026-12-01T10:34:00');
const missed=checkBankPublication({published:old,cloud:old,expected:'2026-11-30',now});
assert.equal(missed.errors.length,2,'matching stale endpoints must BOTH fail (observed Dec 1 failure)');
assert.equal(bankPublicationState('2026-11-27','2026-11-30',at('2026-12-01T07:30:00')),'awaiting-source-recovery');
assert.equal(bankPublicationState('2026-11-27','2026-11-30',at('2026-12-01T08:30:00')),'stale');
assert.equal(bankPublicationState('2026-11-26','2026-11-27',at('2026-11-30T07:00:00')),'stale','weekend cannot hide an old gap');
assert.equal(bankPublicationState('2026-11-27','2026-11-30',at('2026-11-30T22:00:00')),'awaiting-source-recovery');
assert.equal(checkBankPublication({published:fixed,cloud:fixed,expected:'2026-11-30',now}).errors.length,0);
assert.equal(checkBankPublication({published:{rows:[['2026-11-27',0,39308.1]]},cloud:old,expected:'2026-11-27',now}).errors.length,1,'same date with different amounts must fail');

const props=new Map([['BANK_LAST_ATTEMPT','2026-11-30']]);let fetches=0,current=old.rows,merge=fixed;
const box={console,SpreadsheetApp:{flush:()=>{}},stamp_:()=>'2026-12-01 07:15:00',storeProps_:()=>({getProperty:k=>props.get(k)||null,setProperty:(k,v)=>props.set(k,v)}),
  LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock:()=>{}})},
  CacheService:{getScriptCache:()=>({remove:()=>{}})},store_:()=>({}),storeTab_:()=>({}),storeTail_:()=>current,storeLog_:()=>{}};
vm.createContext(box);vm.runInContext(fs.readFileSync('gas-src/BankHistory.gs','utf8'),box);
box.taipeiDate_=()=>'2026-12-01';box.storeTab_=(ss,key)=>({key});
box.storeTail_=sh=>sh.key==='market'?[['2026-11-27',1,1,39308.1]]:current;
box.readSnapshot=()=>({rows:[['2026-11-30',1,1,41119.6]]});
assert.equal(box.bankExpectedDate_(),'2026-11-30','month boundary uses the newest confirmed close from either independent store');
box.bankExpectedDate_=()=>'2026-11-30';
box.bankMerge_=()=>{fetches++;current=merge.rows;return{latest:current.at(-1)[0],added:1}};
assert.equal(box.recoverBankHistory().latest,'2026-11-30');assert.equal(fetches,1);
assert.equal(box.recoverBankHistory().skipped,'官股已完整');assert.equal(fetches,1);
assert.equal(props.get('BANK_LAST_ATTEMPT'),'2026-11-30','morning recovery must not consume tonight\'s daily attempt');
props.delete('BANK_RECOVERY_TARGET');current=old.rows;merge=old;
assert.equal(box.recoverBankHistory().ok,false,'a successful HTTP read of yesterday must remain pending');
assert.equal(JSON.parse(props.get('BANK_LAST_RESULT')).pending,true);
assert.equal(box.recoverBankHistory().skipped,'此缺日已補抓一次');assert.equal(fetches,2,'no retry storm on a late provider');
props.delete('BANK_RECOVERY_TARGET');box.bankMerge_=()=>{fetches++;throw Error('HTTP 503')};
assert.throws(()=>box.recoverBankHistory(),/503/);
assert.equal(box.recoverBankHistory().skipped,'此缺日已補抓一次');assert.equal(fetches,3,'failed recovery also runs only once per target');
console.log('PASS bank recovery: observed stale-on-both-sides failure, corrected same-date values, publication deadline, conditional once-per-target recovery, tonight attempt preserved.');
