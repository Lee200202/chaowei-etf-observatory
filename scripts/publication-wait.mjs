const workflows={
  bank:['Refresh bank static backup','Deploy ETF observatory'],
  fx:['Refresh Taiwan closing data','Deploy ETF observatory'],
  market:['Deploy ETF observatory']
};
const phases={
  'Refresh bank static backup':{prepare:['backup'],publish:['publish']},
  'Refresh Taiwan closing data':{prepare:['refresh'],publish:['publish']},
  'Deploy ETF observatory':{prepare:['build'],publish:['deploy']}
};
export function publicationGaps(errors){
  if(!errors?.length)return [];
  const gaps=[];
  for(const e of errors){
    if(/^官股靜態備份落後雲端：|^官股網站與雲端數值／日期不同：|^官股網站 缺少已收盤交易日：/.test(e))gaps.push('bank');
    else if(/^fx 落後 央行 已公布資料：/.test(e))gaps.push('fx');
    else if(/^history\/(market|0050) 落後 TWSE 已公布資料：|^(大盤|0050) 非交易時段的正式收盤缺失或落後：/.test(e))gaps.push('market');
    else return []; // Source/API/configuration failures cannot be excused by an unrelated deployment.
  }
  return [...new Set(gaps)];
}
export function publisherState(run,jobs,{repository,selfRunId}){
  const phase=phases[run.name];
  if(!phase||run.head_branch!=='main'||run.head_repository?.full_name!==repository||String(run.id)===String(selfRunId))return null;
  const relevant=jobs.filter(j=>[...phase.prepare,...phase.publish].includes(j.name));
  let state='inactive';
  if(relevant.some(j=>j.status==='completed'&&!['success','skipped'].includes(j.conclusion)))state='failed';
  else if(relevant.some(j=>phase.publish.includes(j.name)&&j.status==='completed'&&j.conclusion==='success'))state='success';
  else if(run.status!=='completed'&&relevant.some(j=>['in_progress','queued','waiting','pending'].includes(j.status)))state='active';
  else if(run.status==='completed'&&!['success','skipped'].includes(run.conclusion))state='failed';
  return {id:run.id,name:run.name,state,url:run.html_url};
}
export function relevantWorkflow(name,gaps){return gaps.some(g=>workflows[g]?.includes(name))}

export async function waitForPublication(initial,{find,inspect,recheck,now=Date.now,sleep=ms=>new Promise(r=>setTimeout(r,ms)),timeoutMs=120000,pollMs=15000}){
  const gaps=publicationGaps(initial.errors);
  const audit={attempted:false,timeoutMs,originalErrors:[...(initial.errors||[])],observations:[]};
  if(!initial.errors?.length)return{report:initial,audit:{...audit,reason:'already-current'}};
  if(!gaps.length)return{report:initial,audit:{...audit,reason:'not-a-publication-only-gap'}};
  const started=now(),deadline=started+timeoutMs;
  const failed=(reason,message)=>({report:{...initial,errors:[...initial.errors,...(message?[message]:[])]},audit:{...audit,reason,elapsedMs:now()-started}});
  try{
    const runs=(await find(gaps,deadline)).filter(r=>r?.state==='active');
    audit.observations.push({at:new Date(now()).toISOString(),runs});
    // Each gap must have its own confirmed publisher; VIX cannot justify waiting for bank data.
    if(!gaps.every(g=>runs.some(r=>workflows[g].includes(r.name))))return failed('no-active-relevant-publisher');
    audit.attempted=true;
    audit.startedAt=new Date(started).toISOString();
    while(now()<deadline){
      await sleep(Math.min(pollMs,deadline-now()));
      if(now()>=deadline)return failed('publication-timeout','等待相關發布已達兩分鐘上限，資料仍須確認');
      const states=await inspect(runs,deadline);
      audit.observations.push({at:new Date(now()).toISOString(),runs:states});
      if(states.length!==runs.length||states.some(r=>!r||r.state==='failed'||r.state==='inactive'))return failed('publisher-failed-or-stopped','相關發布失敗、取消或未完成發布，保留資料不一致告警');
      if(states.every(r=>r.state==='success')){
        // A new full collection, not a rewritten old report, decides whether the site is now current.
        const elapsedMs=now()-started,report=await recheck();
        return{report,audit:{...audit,reason:report.errors.length?'still-inconsistent-after-publication':'publication-completed-and-rechecked',elapsedMs,recheckedAt:report.checkedAt}};
      }
    }
    return failed('publication-timeout','等待相關發布已達兩分鐘上限，資料仍須確認');
  }catch(e){return failed('publisher-status-unavailable','無法確認發布狀態，保留原告警：'+e.message)}
}

export function githubPublishers({repository,selfRunId,token,api='https://api.github.com',request=fetch,now=Date.now}){
  if(!repository||!token)throw Error('缺少 GitHub 發布狀態唯讀授權');
  const context={repository,selfRunId};
  const json=async(path,deadline)=>{
    const remaining=deadline-now();if(remaining<=0)throw Error('發布狀態查詢已達等待上限');
    const r=await request(api+'/repos/'+repository+path,{headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json'},signal:AbortSignal.timeout(Math.max(1,Math.min(10000,remaining)))});
    if(!r.ok)throw Error('GitHub Actions HTTP '+r.status);
    return r.json();
  };
  const state=async(run,deadline)=>publisherState(run,(await json('/actions/runs/'+run.id+'/jobs?filter=latest&per_page=100',deadline)).jobs,context);
  return{
    find:async(gaps,deadline)=>{
      const result=await json('/actions/runs?branch=main&status=in_progress&per_page=100',deadline);
      const runs=result.workflow_runs.filter(r=>relevantWorkflow(r.name,gaps)&&r.head_branch==='main'&&r.head_repository?.full_name===repository&&String(r.id)!==String(selfRunId));
      return Promise.all(runs.map(r=>state(r,deadline)));
    },
    inspect:async(runs,deadline)=>Promise.all(runs.map(async r=>state(await json('/actions/runs/'+r.id,deadline),deadline)))
  };
}
