// One way to read JSON from the public Apps Script deployment.
// A browser signed in to several Google accounts gets its script request rewritten to /u/N/ and answered with 404.
// The same address read without cookies is not rewritten, so a failed request is repeated that way and the page
// remembers which way worked.
let chaoweiAnonymousFirst=false;
function chaoweiBridge(appsScriptUrl,{api,code,prefix,timeout=20000,label='Apps Script'}){
  const address=callback=>{const u=new URL(appsScriptUrl);u.searchParams.set('api',api);if(code)u.searchParams.set('code',code);if(callback)u.searchParams.set('callback',callback);return u.toString()};
  const stop=Date.now()+timeout,late=()=>Object.assign(Error(label+'逾時'),{late:true});
  const viaScript=()=>new Promise((resolve,reject)=>{
    const callback=prefix+Date.now().toString(36)+Math.random().toString(36).slice(2,10).padEnd(8,'0'),script=document.createElement('script');let done=false;
    const clean=()=>{delete window[callback];script.remove()};
    const finish=(error,data)=>{
      if(done)return;done=true;clearTimeout(timer);
      // A timed-out request can still run later: keep a harmless callback until it has loaded.
      if(error?.late){window[callback]=clean;script.onload=clean}else clean();
      error?reject(error):resolve(data);
    };
    window[callback]=data=>finish(null,data);
    script.onerror=()=>done?clean():finish(Error(label+'連線失敗'));
    const timer=setTimeout(()=>finish(late()),Math.max(0,stop-Date.now()));
    script.src=address(callback);document.head.append(script);
  });
  const viaAnonymous=async()=>{
    const control=new AbortController(),timer=setTimeout(()=>control.abort(),Math.max(0,stop-Date.now()));
    try{const r=await fetch(address(),{credentials:'omit',signal:control.signal});if(!r.ok)throw Error();return await r.json()}
    catch{throw control.signal.aborted?late():Error(label+'連線失敗')}
    finally{clearTimeout(timer)}
  };
  const anonymous=chaoweiAnonymousFirst,[first,second]=anonymous?[viaAnonymous,viaScript]:[viaScript,viaAnonymous];
  return first().catch(error=>{
    if(error.late)throw error;
    return second().then(data=>{chaoweiAnonymousFirst=!anonymous;return data});
  });
}
