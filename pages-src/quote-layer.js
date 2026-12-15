// Read-only quote bridge. The Fugle key stays in Apps Script Script Properties.
function installChaoweiQuote(appsScriptUrl){
  const memo=new Map(),pending=new Map();
  const cached=read=>code=>{const hit=memo.get(code);if(hit&&Date.now()-hit.at<240000)return Promise.resolve(hit.data);if(pending.has(code))return pending.get(code);const task=read(code).then(data=>{if(data?.available)memo.set(code,{at:Date.now(),data});return data}).finally(()=>pending.delete(code));pending.set(code,task);return task};
  if(window.google?.script?.run){
    window.CHAOWEI_QUOTE=code=>new Promise((resolve,reject)=>
      google.script.run.withSuccessHandler(resolve).withFailureHandler(reject).getQuote(code));
    window.CHAOWEI_QUOTE=cached(window.CHAOWEI_QUOTE);return;
  }
  window.CHAOWEI_QUOTE=cached(code=>chaoweiBridge(appsScriptUrl,{api:'quote',code,prefix:'__cwq_',timeout:12000,label:'Apps Script 報價'}));
}
