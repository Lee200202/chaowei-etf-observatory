// 準時啟動 GitHub 的三關資料檢查：台北時間 22:00、01:30、07:30 左右（Apps Script 約有 15 分鐘誤差）。
// 只負責啟動；資料是否已是最新、要不要抓取，由 GitHub 的 Nightly data gates 判斷。
// 權杖只存在指令碼屬性 GITHUB_ACTIONS_TOKEN，由擁有者自行貼上，不會寫入程式、紀錄或試算表。
const NIGHTLY_WORKFLOW='https://api.github.com/repos/Lee200202/chaowei-etf-observatory/actions/workflows/nightly-update.yml';
const NIGHTLY_GATES=[[22,0],[1,30],[7,30]];

function nightlyRequest_(path,payload){
  const token=String(storeProps_().getProperty('GITHUB_ACTIONS_TOKEN')||'').trim();
  if(!token)throw Error('尚未設定指令碼屬性 GITHUB_ACTIONS_TOKEN');
  const options={method:payload?'post':'get',muteHttpExceptions:true,headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json'}};
  if(payload){options.contentType='application/json';options.payload=JSON.stringify(payload)}
  return UrlFetchApp.fetch(NIGHTLY_WORKFLOW+path,options).getResponseCode();
}

// 時鐘觸發器執行這個函式。最後仍失敗會丟出錯誤，由 Apps Script 通知擁有者；GitHub 自己的排程仍是備援。
function startNightlyUpdate(){
  const ss=store_();
  // 凌晨與早上先補抓官股，讓 GitHub 接著就能備份到。已完整時不會連線。
  if(taipeiNow_().getUTCHours()<14)try{recoverBankHistory()}catch(err){console.warn('官股補抓：'+err.message)}
  let code=0;
  for(let i=0;i<3;i++){
    if(i)Utilities.sleep(20000);
    try{code=nightlyRequest_('/dispatches',{ref:'main'})}catch(err){if(/GITHUB_ACTIONS_TOKEN/.test(err.message))throw err;code=0}
    if(code>=200&&code<300){if(ss)storeLog_(ss,'startNightlyUpdate','已啟動 GitHub 資料檢查');return{ok:true}}
    if([401,403,404].indexOf(code)>=0)break; // 權杖失效或權限不足，重試沒有幫助。
  }
  const message='GitHub 資料檢查啟動失敗（HTTP '+code+'）'+([401,403,404].indexOf(code)>=0?'：請確認權杖是否到期或權限不足':'');
  if(ss)storeLog_(ss,'startNightlyUpdate',message);
  throw Error(message);
}

// 擁有者在編輯器執行一次：先實際啟動一次確認權杖可用，成功才建立三個觸發器。重複執行不會產生重複的觸發器。
function setupNightlyUpdate(){
  startNightlyUpdate();
  ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==='startNightlyUpdate').forEach(t=>ScriptApp.deleteTrigger(t));
  NIGHTLY_GATES.forEach(([hour,minute])=>ScriptApp.newTrigger('startNightlyUpdate').timeBased().inTimezone('Asia/Taipei').everyDays(1).atHour(hour).nearMinute(minute).create());
  console.log('GitHub 已啟動一次；22:00、01:30、07:30 三個觸發器已建立');
  return{ok:true,triggers:NIGHTLY_GATES.length};
}
