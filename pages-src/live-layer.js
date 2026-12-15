// Live market factors (intraday TAIEX and turnover, TAIFEX BRF Brent near-month, CBC USD/TWD) through the Apps Script deployment.
// Apps Script caches one bundle for all visitors; the page asks every five minutes.
function installChaoweiLive(appsScriptUrl){
  const extra=(api,code)=>chaoweiBridge(appsScriptUrl,{api,code,prefix:'__cwx_',timeout:api==='holders'?45000:20000,label:'資料來源'});
  if(window.google?.script?.run){
    window.CHAOWEI_VIX=()=>new Promise((resolve,reject)=>google.script.run.withSuccessHandler(resolve).withFailureHandler(reject).getVixMarket());
    window.CHAOWEI_BANK=()=>new Promise((resolve,reject)=>google.script.run.withSuccessHandler(resolve).withFailureHandler(reject).getBankHistory());
    window.CHAOWEI_HOLDERS=code=>new Promise((resolve,reject)=>google.script.run.withSuccessHandler(resolve).withFailureHandler(reject).getHolderHistory(code));
    window.CHAOWEI_TAIFEX=()=>new Promise((resolve,reject)=>google.script.run.withSuccessHandler(resolve).withFailureHandler(reject).getTaifexSentiment());
  }else if(appsScriptUrl){window.CHAOWEI_VIX=()=>extra('vix');window.CHAOWEI_BANK=()=>extra('bank');window.CHAOWEI_HOLDERS=code=>extra('holders',code);window.CHAOWEI_TAIFEX=()=>extra('taifex')}
  // Anonymous usage events (one row each) and the popular-search list, via the same Apps Script.
  if(window.google?.script?.run){
    window.CHAOWEI_LOG=events=>events.forEach(e=>google.script.run.withFailureHandler(()=>{}).logEvent(e));
    window.CHAOWEI_POPULAR=()=>new Promise((resolve,reject)=>google.script.run.withSuccessHandler(resolve).withFailureHandler(reject).getPopular());
  }else if(appsScriptUrl){
    // sendBeacon survives page unload; text/plain avoids a CORS preflight. Apps Script runs doPost before its redirect.
    window.CHAOWEI_LOG=events=>{try{navigator.sendBeacon(appsScriptUrl,new Blob([JSON.stringify(events)],{type:'text/plain'}))}catch{}};
    window.CHAOWEI_POPULAR=()=>chaoweiBridge(appsScriptUrl,{api:'popular',prefix:'__cwp_',timeout:15000});
  }
  if(window.google?.script?.run){
    window.CHAOWEI_LIVE=()=>new Promise((resolve,reject)=>
      google.script.run.withSuccessHandler(resolve).withFailureHandler(reject).getLiveMarket());
    return;
  }
  if(!appsScriptUrl)return;
  window.CHAOWEI_LIVE=()=>chaoweiBridge(appsScriptUrl,{api:'live',prefix:'__cwl_',label:'Apps Script 市場資料'});
}
