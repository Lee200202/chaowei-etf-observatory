// For the scheduled cloud repair session (planning/雲端自動修復作業.md). Needs the GitHub CLI.
//   node scripts/cloud-repair.mjs list      unhandled failures of the last seven days; prints "沒有待處理錯誤" when there are none
//   node scripts/cloud-repair.mjs verify    path guard and every offline test; must pass before anything is pushed to main
import {execFile,spawn} from 'node:child_process';
import {readFile,readdir} from 'node:fs/promises';
import {promisify} from 'node:util';
import {pathToFileURL} from 'node:url';

const REPO='lee200202/chaowei-etf-observatory',LOG='planning/雲端修復紀錄.md';
// Longest silence in hours before a schedule counts as stopped. Weekday jobs allow for a weekend plus GitHub's delays.
export const WATCH={'nightly-update.yml':30,'deploy-pages.yml':90,'refresh-bank.yml':90,'refresh-taifex.yml':90,'refresh-taiwan-close.yml':90,'refresh-vix.yml':90,'market-health.yml':90,'action-health.yml':90};
const failed=r=>['failure','timed_out','startup_failure'].includes(r.conclusion);

// runs: newest first or not, main only. handled: text of the repair log; a run named there is never reported again.
export function triage(workflows,handled,now=new Date()){
  const known=new Set(handled.match(/\b\d{10,}\b/g)||[]),items=[];
  for(const {file,name,state,runs} of workflows){
    if(state&&state!=='active')items.push({file,name,kind:'已停用',detail:'工作流程狀態 '+state,runs:[]});
    const done=runs.filter(r=>r.status==='completed'&&!['skipped','cancelled'].includes(r.conclusion)).sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at));
    const fresh=done.filter(r=>failed(r)&&!known.has(String(r.id))&&now-Date.parse(r.created_at)<7*86400000);
    if(fresh.length&&failed(done[0]))items.push({file,name,kind:'未恢復',detail:'最近一次執行仍失敗',runs:fresh});
    else if(fresh.length>=2)items.push({file,name,kind:'反覆發生',detail:'之後已恢復，但七天內失敗 '+fresh.length+' 次',runs:fresh});
    const last=done.find(r=>r.conclusion==='success'),age=last?(now-Date.parse(last.created_at))/3600000:Infinity;
    if(age>WATCH[file]&&!fresh.length)items.push({file,name,kind:'沒有執行',detail:'上次成功：'+(last?.created_at||'查無紀錄'),runs:[]});
  }
  return items;
}

// Files an unattended repair may not touch: saved credentials' code paths, sign-in rules, raw history, and old tests.
export function guard(changes){
  const problems=[];
  for(const {status,path} of changes){
    if(/^(firestore\.rules|gas\/|gas-src\/|pages-src\/(identity-layer|cloud-sync)\.js)/.test(path))problems.push(path+'：需要擁有者處理');
    else if(/^(pages-data|docs\/data)\//.test(path))problems.push(path+'：資料只能由工作流程抓取，不可手改');
    else if(/^(scripts\/test-|scripts\/fixtures\/)/.test(path)&&status!=='A')problems.push(path+'：既有測試不可修改或刪除');
    else if(/^scripts\/cloud-repair\.mjs$|^planning\/雲端自動修復作業\.md$/.test(path))problems.push(path+'：把關規則不可由自動修復修改');
  }
  return problems;
}

const run=promisify(execFile);
const api=async path=>JSON.parse((await run('gh',['api','repos/'+REPO+path],{maxBuffer:64*1024*1024})).stdout);
async function list(){
  const all=(await api('/actions/workflows?per_page=100')).workflows;
  const workflows=await Promise.all(Object.keys(WATCH).map(async file=>{
    const w=all.find(x=>x.path.endsWith('/'+file));
    if(!w)return{file,name:file,state:'不存在',runs:[]};
    return{file,name:w.name,state:w.state,runs:(await api('/actions/workflows/'+file+'/runs?branch=main&per_page=100')).workflow_runs};
  }));
  const items=triage(workflows,await readFile(LOG,'utf8').catch(()=>''));
  if(!items.length){console.log('沒有待處理錯誤');return}
  for(const i of items){
    console.log('\n['+i.kind+'] '+i.name+'（'+i.file+'）：'+i.detail);
    for(const r of i.runs)console.log('  '+r.id+'  '+r.created_at+'  '+r.event);
  }
}
async function verify(){
  await run('git',['fetch','-q','origin','main']);
  const diff=(await run('git',['-c','core.quotePath=false','diff','--no-renames','--name-status','origin/main'])).stdout;
  const added=(await run('git',['-c','core.quotePath=false','ls-files','--others','--exclude-standard'])).stdout;
  const changes=[...diff.split('\n').filter(Boolean).map(l=>{const[status,path]=l.split('\t');return{status,path}}),...added.split('\n').filter(Boolean).map(path=>({status:'A',path}))];
  const problems=guard(changes);
  // test-fallback needs the retired Sites build; check-pipeline covers syntax of every script.
  const jobs=['check-pipeline.mjs','validate-history.mjs',...(await readdir('scripts')).filter(f=>/^test-.*\.mjs$/.test(f)&&f!=='test-fallback.mjs')];
  const bad=[];
  await Promise.all(Array.from({length:3},async()=>{
    for(let f;f=jobs.shift();){
      const r=await new Promise(resolve=>{
        const c=spawn(process.execPath,['scripts/'+f],{timeout:300000});let out='';
        for(const s of [c.stdout,c.stderr])s.on('data',d=>out=(out+d).slice(-1500));
        c.on('error',e=>resolve({code:1,out:e.message}));c.on('close',code=>resolve({code,out}));
      });
      if(r.code!==0)bad.push(f+'\n'+r.out);
    }
  }));
  for(const p of [...problems,...bad])console.error('✗ '+p);
  if(problems.length||bad.length){console.error('\n上線前檢查未通過，不可推送');process.exitCode=1}
  else console.log('上線前檢查通過（'+changes.length+' 個檔案有變更）');
}
if(import.meta.url===pathToFileURL(process.argv[1]||'').href){
  const mode=process.argv[2];
  if(mode==='list')await list();else if(mode==='verify')await verify();
  else{console.error('用法：node scripts/cloud-repair.mjs list|verify');process.exitCode=2}
}
