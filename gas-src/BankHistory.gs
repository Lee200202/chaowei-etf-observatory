// HiStock 全市場八大行庫總額：僅存入擁有者的私人潮位資料庫，不向網站訪客提供原始資料。
const BANK_HISTORY_URL='https://histock.tw/stock/broker8.aspx';

// Owner-run diagnostic: market timestamps and bank job outcomes only; never credentials or visitor data.
function inspectMarketAutomation(){
  const ss=store_(),sh=ss&&ss.getSheetByName(STORE_TABS.log[0]);
  const logs=sh?storeTail_(sh,100).filter(r=>r[1]==='appendBankHistory').slice(-5):[];
  const bankSheet=ss&&ss.getSheetByName(STORE_TABS.bank[0]);
  const result={checkedAt:stamp_(),status:storeStatus(),bank:{lastAttempt:storeProps_().getProperty('BANK_LAST_ATTEMPT'),tail:bankSheet?storeTail_(bankSheet,3):[],logs}};
  console.log(JSON.stringify(result));return result;
}

function bankHistoryRows_(){
  const response=UrlFetchApp.fetch(BANK_HISTORY_URL,{
    headers:{'User-Agent':'Mozilla/5.0 (compatible; ChaoweiResearch/1.0)'},
    muteHttpExceptions:true,followRedirects:true
  });
  if(response.getResponseCode()!==200)throw Error('HiStock HTTP '+response.getResponseCode());
  const match=response.getContentText('UTF-8').match(/loadChart\((\{[\s\S]*?\})\);/);
  if(!match)throw Error('HiStock 圖表資料不存在，可能已改版');
  const chart=JSON.parse(match[1]);
  const sums=JSON.parse(chart.SumMoney),prices=JSON.parse(chart.Price);
  if(!Array.isArray(sums)||!Array.isArray(prices)||sums.length<20)throw Error('HiStock 圖表資料不足');
  const priceByTime={};prices.forEach(x=>{priceByTime[String(x[0])]=Number(x[1])});
  const seen={},rows=[];
  sums.forEach(x=>{
    const time=Number(x[0]),amount=Number(x[1]),index=priceByTime[String(x[0])];
    if(!Number.isFinite(time)||time%86400000!==0||!Number.isFinite(amount)||!Number.isFinite(index))
      throw Error('HiStock 日期或數值格式錯誤');
    const date=new Date(time).toISOString().slice(0,10);
    if(seen[date])throw Error('HiStock 日期重複：'+date);
    seen[date]=true;rows.push([date,amount,index,'HiStock broker8',stamp_()]);
  });
  rows.sort((a,b)=>a[0].localeCompare(b[0]));
  return rows;
}

// HiStock publishes the day's total around 22:45 Taipei, so the daily attempt runs near 23:15 to store the same day.
// Apps Script time triggers fire within about 15 minutes of the requested minute.
const BANK_HOUR=23,BANK_MINUTE=15;
function bankTrigger_(){return ScriptApp.newTrigger('appendBankHistory').timeBased().inTimezone('Asia/Taipei').everyDays(1).atHour(BANK_HOUR).nearMinute(BANK_MINUTE).create()}
function bankRecoveryTrigger_(){return ScriptApp.newTrigger('recoverBankHistory').timeBased().inTimezone('Asia/Taipei').everyDays(1).atHour(7).nearMinute(15).create()}

// Reuse confirmed TWSE closes already collected by the independent daily jobs.
// Direct TWSE requests from Apps Script can hang; GitHub health checks independently verify the official date.
function bankExpectedDate_(){
  const ss=store_(),dates=[];
  if(ss)storeTail_(storeTab_(ss,'market'),10).forEach(r=>dates.push(String(r[0])));
  try{const d=readSnapshot('data/history/market.json');(d.rows||[]).slice(-10).forEach(r=>dates.push(String(r[0])))}catch(e){}
  const latest=dates.filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&d<=taipeiDate_()).sort().pop();
  if(!latest)throw Error('官股交易日核對無正式收盤資料');
  return latest;
}

function bankRecordResult_(result,expected){
  const out={...result,expected,ok:result.latest>=expected,pending:result.latest<expected,checkedAt:stamp_()};
  if(out.pending)out.error='HiStock 尚未公布應有交易日：'+out.latest+' < '+expected;
  storeProps_().setProperty('BANK_LAST_RESULT',JSON.stringify(out));
  SpreadsheetApp.flush();
  CacheService.getScriptCache().remove('histock-bank-public-v2');
  return out;
}

// One recovery per missing date and gate (night, morning); no repeated polling, no crawl when already current.
function recoverBankHistory(){
  const lock=LockService.getScriptLock();if(!lock.tryLock(5000))throw Error('官股補抓未取得鎖');
  const props=storeProps_();
  try{
    const expected=bankExpectedDate_(),ss=store_();if(!ss)throw Error('潮位資料庫尚未建立');
    const rows=storeTail_(storeTab_(ss,'bank'),2700),latest=rows.map(r=>String(r[0])).sort().pop();
    if(latest>=expected)return{ok:true,skipped:'官股已完整',expected};
    const target=expected+(taipeiNow_().getUTCHours()<5?'|night':'|morning');
    if(props.getProperty('BANK_RECOVERY_TARGET')===target)return{ok:false,skipped:'此缺日已補抓一次',expected};
    props.setProperty('BANK_RECOVERY_TARGET',target);
    const result=bankRecordResult_(bankMerge_(ss),expected);
    storeLog_(ss,'recoverBankHistory',JSON.stringify(result));return result;
  }catch(err){
    props.setProperty('BANK_LAST_RESULT',JSON.stringify({ok:false,checkedAt:stamp_(),error:String(err.message).slice(0,180)}));
    CacheService.getScriptCache().remove('histock-bank-public-v2');
    storeLog_(store_(),'recoverBankHistory','失敗：'+err.message);throw err;
  }finally{lock.releaseLock()}
}

// Owner-run repair: restore missing history without consuming tonight's attempt, then install both schedules.
function repairBankHistoryAutomation(){
  const lock=LockService.getScriptLock();if(!lock.tryLock(5000))throw Error('官股修復未取得鎖');
  try{
    const expected=bankExpectedDate_(),ss=store_();
    const latest=storeTail_(storeTab_(ss,'bank'),2700).map(r=>String(r[0])).sort().pop();
    const result=bankRecordResult_(latest>=expected?{latest,added:0}:bankMerge_(ss),expected);
    ScriptApp.getProjectTriggers().filter(t=>['appendBankHistory','recoverBankHistory'].includes(t.getHandlerFunction())).forEach(t=>ScriptApp.deleteTrigger(t));
    bankTrigger_();bankRecoveryTrigger_();console.log(JSON.stringify(result));return result;
  }finally{lock.releaseLock()}
}

// 在 Apps Script 編輯器執行一次；時鐘觸發器會在台北時間 23:15 左右啟動，週末立即略過。
function setupBankHistory(){
  const ss=store_();if(!ss)throw Error('潮位資料庫尚未建立');
  storeTab_(ss,'bank');
  const existing=ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==='appendBankHistory');
  if(!existing.length)bankTrigger_();
  if(!ScriptApp.getProjectTriggers().some(t=>t.getHandlerFunction()==='recoverBankHistory'))bankRecoveryTrigger_();
  storeReadme_(ss);
  storeLog_(ss,'setupBankHistory','八大行庫分頁已建立；23:15 主更新、翌晨 07:15 僅缺日補抓一次');
  return{sheet:ss.getUrl(),triggers:ScriptApp.getProjectTriggers().filter(t=>['appendBankHistory','recoverBankHistory'].includes(t.getHandlerFunction())).length};
}

// 擁有者在編輯器執行一次：把舊的 20:00 觸發器改成 23:15，並立即補抓 HiStock 已公布的日期。
// 補抓不佔用今天的單次嘗試；若今天的舊 20:00 觸發器已先跑過，也清除今天的嘗試標記，今晚 23:15 仍會擷取當天資料。
function rescheduleBankHistory(){
  const ss=store_();if(!ss)throw Error('潮位資料庫尚未建立');
  const old=ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==='appendBankHistory');
  old.forEach(t=>ScriptApp.deleteTrigger(t));bankTrigger_();
  const lock=LockService.getScriptLock();if(!lock.tryLock(5000))throw Error('其他工作正在執行，請稍後再試');
  try{
    const props=storeProps_();if(props.getProperty('BANK_LAST_ATTEMPT')===taipeiDate_())props.setProperty('BANK_LAST_ATTEMPT','');
    const result=bankMerge_(ss);storeReadme_(ss);
    storeLog_(ss,'rescheduleBankHistory','觸發器改為 23:15（移除 '+old.length+' 個舊觸發器）；補抓 '+JSON.stringify(result));
    return{...result,removedTriggers:old.length,trigger:'每日 23:15 左右'};
  }finally{lock.releaseLock()}
}

// Fetches the HiStock chart and merges it: new dates appended, revised values corrected in place.
function bankMerge_(ss){
  const props=storeProps_(),incoming=bankHistoryRows_(),sh=storeTab_(ss,'bank'),count=sh.getLastRow()-1;
  const prior=count?sh.getRange(2,1,count,5).getValues():[];
  const byDate={};prior.forEach((row,i)=>{byDate[String(row[0])]=i+2});
  const added=[],updates=[];
  incoming.forEach(row=>{
    const at=byDate[row[0]];
    if(!at){added.push(row);return}
    const old=prior[at-2];
    if(Number(old[1])!==row[1]||Number(old[2])!==row[2])updates.push([at,row]);
  });
  updates.forEach(([at,row])=>sh.getRange(at,1,1,5).setValues([row]));
  if(added.length)storeAppend_(sh,'bank',added);
  const result={ok:true,sourceDays:incoming.length,added:added.length,corrected:updates.length,
    rows:count+added.length,first:incoming[0][0],latest:incoming[incoming.length-1][0]};
  props.setProperty('BANK_LAST_RESULT',JSON.stringify({...result,checkedAt:stamp_()}));
  SpreadsheetApp.flush();
  CacheService.getScriptCache().remove('histock-bank-public-v2');
  return result;
}

function appendBankHistory(){
  const day=taipeiNow_().getUTCDay(),today=taipeiDate_();
  if(day===0||day===6)return{ok:true,skipped:'非平日'};
  const ss=store_();if(!ss)throw Error('潮位資料庫尚未建立');
  const props=storeProps_();
  if(props.getProperty('BANK_LAST_ATTEMPT')===today)return{ok:true,skipped:'今天已嘗試，不重抓'};
  const lock=LockService.getScriptLock();if(!lock.tryLock(1000))return{ok:false,skipped:'其他工作正在執行'};
  try{
    if(props.getProperty('BANK_LAST_ATTEMPT')===today)return{ok:true,skipped:'今天已嘗試，不重抓'};
    props.setProperty('BANK_LAST_ATTEMPT',today); // 先記錄嘗試，來源失敗也不自動重試。
    const result=bankRecordResult_(bankMerge_(ss),bankExpectedDate_());
    storeLog_(ss,'appendBankHistory',JSON.stringify(result));
    return result;
  }catch(err){
    props.setProperty('BANK_LAST_RESULT',JSON.stringify({ok:false,checkedAt:stamp_(),error:String(err.message).slice(0,180)}));
    CacheService.getScriptCache().remove('histock-bank-public-v2');
    storeLog_(ss,'appendBankHistory','失敗且今天不重試：'+err.message);
    return{ok:false,error:String(err.message).slice(0,180),retry:false};
  }finally{lock.releaseLock()}
}
