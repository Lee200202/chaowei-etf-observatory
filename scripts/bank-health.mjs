import {lastDate} from './market-health-core.mjs';

export function bankPublicationState(latest,expected,now=new Date()){
  if(!latest||!expected)return 'missing';
  if(latest>=expected)return 'current';
  const today=now.toLocaleDateString('en-CA',{timeZone:'Asia/Taipei'});
  const hm=now.toLocaleTimeString('en-GB',{timeZone:'Asia/Taipei',hour12:false}).slice(0,5);
  const tomorrow=new Date(Date.parse(expected+'T00:00:00Z')+86400000).toISOString().slice(0,10);
  return expected===today&&hm<'23:45'||today===tomorrow&&hm<'08:30'?'awaiting-source-recovery':'stale';
}

export function checkBankPublication({published,cloud,expected,now=new Date()}){
  const errors=[],pending=[];
  for(const [label,data]of [['官股雲端',cloud],['官股網站',published]]){
    const latest=lastDate(data||{}),state=bankPublicationState(latest,expected,now);
    const message=label+' 缺少已收盤交易日：'+latest+' < '+expected;
    if(state==='missing'||state==='stale')errors.push(message+(data?.update?.error?'；'+data.update.error:''));
    if(state==='awaiting-source-recovery')pending.push(message+'；等待來源與翌晨單次補抓，08:30後仍缺即告警');
  }
  const saved=new Map((published?.rows||[]).map(r=>[r[0],r]));
  const differences=(cloud?.rows||[]).filter(r=>{const p=saved.get(r[0]);return !p||r.slice(1,3).some((v,i)=>!Number.isFinite(v)||!Number.isFinite(p[i+1])||Math.abs(v-p[i+1])>1e-8)});
  if(differences.length)errors.push('官股網站與雲端數值／日期不同：'+differences.slice(-5).map(r=>r[0]).join('、'));
  return{errors,pending};
}
