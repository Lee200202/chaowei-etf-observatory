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
// GitHub keeps only the newest waiting job of a concurrency group and cancels the older one before a
// runner is assigned (2026-12-14 17:23 UTC, runs 49346990299 and 49347015588). The data is already on
// main, so this is neither a success nor a failure: only a new look at the site can tell.
function supersededPublish(phase,jobs){
  const of=names=>jobs.filter(j=>names.includes(j.name)),prepare=of(phase.prepare),publish=of(phase.publish);
  return prepare.length>0&&prepare.every(j=>j.status==='completed'&&j.conclusion==='success')
    &&publish.length>0&&publish.every(j=>j.status==='completed'&&j.conclusion==='cancelled'&&j.runner_id===0&&!j.steps?.length);
}
export function publisherState(run,jobs,{repository,selfRunId}){
  const phase=phases[run.name];
  if(!phase||run.head_branch!=='main'||run.head_repository?.full_name!==repository||String(run.id)===String(selfRunId))return null;
  const relevant=jobs.filter(j=>[...phase.prepare,...phase.publish].includes(j.name));
  let state='inactive';
  if(supersededPublish(phase,relevant))state='superseded';
  else if(relevant.some(j=>j.status==='completed'&&!['success','skipped'].includes(j.conclusion)))state='failed';
  else if(relevant.some(j=>phase.publish.includes(j.name)&&j.status==='completed'&&j.conclusion==='success'))state='success';
  else if(run.status!=='completed'&&relevant.some(j=>['in_progress','queued','waiting','pending'].includes(j.status)))state='active';
  else if(run.status==='completed'&&!['success','skipped'].includes(run.conclusion))state='failed';
  return {id:run.id,name:run.name,state,status:run.status,conclusion:run.conclusion,url:run.html_url};
}
export function relevantWorkflow(name,gaps){return gaps.some(g=>workflows[g]?.includes(name))}

// Repair workflows the check may start itself when no publisher is running (GitHub cron delays of 2h+
// left the 2026-12-03 check with a cloud date the backup had not copied yet, and nothing to wait for).
export const repairWorkflows={bank:'refresh-bank.yml',fx:'refresh-taiwan-close.yml',market:'deploy-pages.yml'};
// The full deploy also refreshes CBC and the bank backup. Starting the small repairs beside it on
// 2026-12-14 made them conflict on fx.json and cancel each other's publish, so it then runs alone.
export function repairFiles(gaps){
  return gaps.includes('market')?[repairWorkflows.market]:[...new Set(gaps.map(g=>repairWorkflows[g]).filter(Boolean))];
}
export async function waitForPublication(initial,{find,inspect,recheck,dispatch,now=Date.now,sleep=ms=>new Promise(r=>setTimeout(r,ms)),timeoutMs=120000,repairTimeoutMs=900000,pollMs=15000,supersededChecks=3,supersededPollMs=60000}){
  const gaps=publicationGaps(initial.errors);
  const audit={attempted:false,timeoutMs,originalErrors:[...(initial.errors||[])],observations:[]};
  if(!initial.errors?.length)return{report:initial,audit:{...audit,reason:'already-current'}};
  if(!gaps.length)return{report:initial,audit:{...audit,reason:'not-a-publication-only-gap'}};
  const started=now();let deadline=started+timeoutMs;
  const failed=(reason,message)=>({report:{...initial,errors:[...initial.errors,...(message?[message]:[])]},audit:{...audit,reason,elapsedMs:now()-started}});
  try{
    const runs=(await find(gaps,deadline)).filter(r=>r?.state==='active');
    audit.observations.push({at:new Date(now()).toISOString(),runs});
    // Each gap must have its own confirmed publisher; VIX cannot justify waiting for bank data.
    const missing=gaps.filter(g=>!runs.some(r=>workflows[g].includes(r.name)));
    if(missing.length&&dispatch){
      // Second line of defence: start the matching repair once, then judge the site after it publishes.
      deadline=started+repairTimeoutMs;audit.timeoutMs=repairTimeoutMs;
      const started_=await dispatch(missing,deadline);
      audit.repairs=started_.map(r=>({id:r.id,name:r.name,url:r.url,reused:Boolean(r.reused)}));
      runs.push(...started_);
    }
    if(!gaps.every(g=>runs.some(r=>workflows[g].includes(r.name))))return failed('no-active-relevant-publisher');
    audit.attempted=true;
    audit.startedAt=new Date(started).toISOString();
    let checks=0;
    while(now()<deadline){
      await sleep(Math.min(checks?supersededPollMs:pollMs,deadline-now()));
      if(now()>=deadline)return failed('publication-timeout',audit.repairs?'自動修復未在 '+Math.round(repairTimeoutMs/60000)+' 分鐘內完成發布，資料仍須確認':'等待相關發布已達兩分鐘上限，資料仍須確認');
      const repairIds=new Set((audit.repairs||[]).map(x=>String(x.id)));
      // A started repair that finished successfully with nothing new to publish (publish job skipped) goes to the recheck,
      // which alone decides whether the site is current.
      const states=(await inspect(runs,deadline)).map(r=>!r||r.state!=='inactive'?r:r.status&&r.status!=='completed'?{...r,state:'active'}:repairIds.has(String(r.id))&&r.status==='completed'&&r.conclusion==='success'?{...r,state:'success'}:r);
      audit.observations.push({at:new Date(now()).toISOString(),runs:states});
      if(states.length!==runs.length||states.some(r=>!r||r.state==='failed'||r.state==='inactive'))return failed('publisher-failed-or-stopped','相關發布失敗、取消或未完成發布，保留資料不一致告警');
      if(states.some(r=>r.state==='active'))continue;
      if(states.some(r=>r.state==='superseded')){
        // The job that took its place may still be publishing: look at the site a few times, then alert.
        const report=await recheck();checks++;
        if(report.errors.length&&checks<supersededChecks&&now()<deadline)continue;
        return{report,audit:{...audit,reason:report.errors.length?'superseded-and-still-inconsistent':'superseded-and-rechecked',elapsedMs:now()-started,recheckedAt:report.checkedAt}};
      }
      if(states.every(r=>r.state==='success')){
        // A new full collection, not a rewritten old report, decides whether the site is now current.
        const elapsedMs=now()-started,report=await recheck();
        return{report,audit:{...audit,reason:report.errors.length?'still-inconsistent-after-publication':audit.repairs?'repaired-and-rechecked':'publication-completed-and-rechecked',elapsedMs,recheckedAt:report.checkedAt}};
      }
    }
    return failed('publication-timeout',audit.repairs?'自動修復未在時限內完成發布，資料仍須確認':'等待相關發布已達兩分鐘上限，資料仍須確認');
  }catch(e){return failed('publisher-status-unavailable','無法確認發布狀態，保留原告警：'+e.message)}
}

export function githubPublishers({repository,selfRunId,token,api='https://api.github.com',request=fetch,now=Date.now}){
  if(!repository||!token)throw Error('缺少 GitHub 發布狀態唯讀授權');
  const context={repository,selfRunId};
  const json=async(path,deadline,body)=>{
    const remaining=deadline-now();if(remaining<=0)throw Error('發布狀態查詢已達等待上限');
    const r=await request(api+'/repos/'+repository+path,{method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json'},signal:AbortSignal.timeout(Math.max(1,Math.min(10000,remaining)))});
    if(!r.ok)throw Error('GitHub Actions HTTP '+r.status);
    return body?null:r.json();
  };
  const recentDispatches=async(file,deadline)=>(await json('/actions/workflows/'+file+'/runs?event=workflow_dispatch&branch=main&per_page=5',deadline)).workflow_runs
    .filter(r=>r.head_repository?.full_name===repository&&String(r.id)!==String(selfRunId));
  const state=async(run,deadline)=>publisherState(run,(await json('/actions/runs/'+run.id+'/jobs?filter=latest&per_page=100',deadline)).jobs,context);
  return{
    find:async(gaps,deadline)=>{
      const result=await json('/actions/runs?branch=main&status=in_progress&per_page=100',deadline);
      const runs=result.workflow_runs.filter(r=>relevantWorkflow(r.name,gaps)&&r.head_branch==='main'&&r.head_repository?.full_name===repository&&String(r.id)!==String(selfRunId));
      return Promise.all(runs.map(r=>state(r,deadline)));
    },
    inspect:async(runs,deadline)=>Promise.all(runs.map(async r=>state(await json('/actions/runs/'+r.id,deadline),deadline))),
    // Start each needed repair once. A repair that already succeeded in the last 30 minutes is not
    // started again: the gap is then real and must alert (this also stops any check/repair loop).
    dispatch:async(gaps,deadline,{sleep=ms=>new Promise(r=>setTimeout(r,ms))}={})=>{
      const files=repairFiles(gaps),started=[];
      for(const file of files){
        const recent=await recentDispatches(file,deadline),cutoff=now()-30*60000;
        const running=recent.find(r=>r.status!=='completed');
        if(running){started.push({...await state(running,deadline),status:running.status,reused:true});continue}
        const done=recent.find(r=>r.conclusion==='success'&&Date.parse(r.updated_at||r.created_at)>cutoff);
        if(done)throw Error(done.name+' 30 分鐘內已修復過仍不一致：'+done.html_url);
        const since=now()-5000;
        await json('/actions/workflows/'+file+'/dispatches',deadline,{ref:'main'});
        let run;
        for(let i=0;i<12&&!run;i++){await sleep(5000);run=(await recentDispatches(file,deadline)).find(r=>Date.parse(r.created_at)>=since)}
        if(!run)throw Error('已觸發 '+file+' 但找不到修復執行');
        started.push({...(await state(run,deadline)||{id:run.id,name:run.name,state:'inactive',url:run.html_url}),status:run.status});
      }
      return started;
    }
  };
}
