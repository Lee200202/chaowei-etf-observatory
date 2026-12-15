import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
// Live data: a script request that fails (several Google accounts → 404) is repeated without cookies.
const src=['bridge-layer','quote-layer','live-layer'].map(f=>fs.readFileSync('pages-src/'+f+'.js','utf8')).join('\n');
function page({script,anonymous}){
  const log=[],window={},document={createElement:()=>({remove(){}}),head:{append(el){
    const u=new URL(el.src),cb=u.searchParams.get('callback');log.push('script:'+u.searchParams.get('api'));
    assert.match(cb,/^__cw[xqlp]_[A-Za-z0-9]{8,40}$/,'callback is accepted by the Apps Script');
    setTimeout(()=>script==='ok'?window[cb]({via:'script'}):script==='fail'&&el.onerror(),0)}}};
  const fetch=async(url,o)=>{const u=new URL(url);log.push('anonymous:'+u.searchParams.get('api'));assert.equal(o.credentials,'omit');assert.equal(u.searchParams.get('callback'),null);
    if(anonymous!=='ok')throw TypeError('Failed to fetch');return{ok:true,json:async()=>({via:'anonymous',code:u.searchParams.get('code')})}};
  // Timers run 1000 times faster, so the real limits (12–45 s) are reached in the test.
  const box={window,document,fetch,URL,AbortController,Date,Map,Promise,Object,Error,Math,setTimeout:(f,ms)=>setTimeout(f,ms/1000),clearTimeout,navigator:{}};
  vm.createContext(box);vm.runInContext(src+";installChaoweiQuote('https://example.test/exec');installChaoweiLive('https://example.test/exec')",box);
  return{window,log};
}
let p=page({script:'ok',anonymous:'ok'});
assert.equal((await p.window.CHAOWEI_LIVE()).via,'script');assert.deepEqual(p.log,['script:live'],'a working browser sends one request');
p=page({script:'fail',anonymous:'ok'});
assert.equal((await p.window.CHAOWEI_LIVE()).via,'anonymous');
for(const name of ['VIX','BANK','TAIFEX','POPULAR'])assert.equal((await p.window['CHAOWEI_'+name]()).via,'anonymous');
assert.equal((await p.window.CHAOWEI_HOLDERS('0056')).code,'0056');assert.equal((await p.window.CHAOWEI_QUOTE('0050')).code,'0050');
assert.deepEqual(p.log,['script:live','anonymous:live','anonymous:vix','anonymous:bank','anonymous:taifex','anonymous:popular','anonymous:holders','anonymous:quote'],'the failing way is tried only once per page');
p=page({script:'fail',anonymous:'fail'});
await assert.rejects(p.window.CHAOWEI_QUOTE('0050'),/報價連線失敗/);assert.deepEqual(p.log,['script:quote','anonymous:quote'],'both ways are tried, then it stops');
p=page({script:'hang',anonymous:'ok'});
await assert.rejects(p.window.CHAOWEI_LIVE(),/逾時/);assert.deepEqual(p.log,['script:live'],'a slow source is not asked twice');
console.log('PASS live bridge: cookie-free retry, remembered choice, one request when healthy, limits kept');
