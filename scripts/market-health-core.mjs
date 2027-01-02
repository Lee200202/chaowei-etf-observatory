export const GAS_PUBLIC = 'https://script.google.com/macros/s/AKfycbwea2kGu7UX0RPfUYW2IaMmtar5_LitJth3mQ_c5uGOtgeihU_nmkM3uNw1CnddLdd6Kw/exec';
export function lastDate(data) {
  const rows=data.days || data.rows || [];
  return rows.map(r=>Array.isArray(r)?r[0]:r.date).filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d)).sort().at(-1) || null;
}
export function businessAge(date, now=new Date()) {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return Infinity;
  const end=new Date(now.toLocaleDateString('en-CA',{timeZone:'Asia/Taipei'})+'T00:00:00Z');
  const start=new Date(date+'T00:00:00Z');
  if(!Number.isFinite(+start)||start.toISOString().slice(0,10)!==date)return Infinity;
  if (start>end) return Infinity;
  let age=0;
  for(let d=new Date(+start+86400000);d<=end;d.setUTCDate(d.getUTCDate()+1))if(d.getUTCDay()%6!==0)age++;
  return age;
}
// Network errors and 5xx/429 are retried twice (after 15 s, then 45 s); a third failure is reported.
export async function publicJson(url, {retryDelay=15000,attempts=3}={}) {
  for(let attempt=0;;attempt++){
    let response;
    try{response=await fetch(url,{signal:AbortSignal.timeout(60000)})}
    catch(e){if(attempt>=attempts-1)throw e;await new Promise(r=>setTimeout(r,retryDelay*(attempt?3:1)));continue}
    if(!response.ok){
      if(attempt<attempts-1&&(response.status>=500||response.status===429)){await new Promise(r=>setTimeout(r,retryDelay*(attempt?3:1)));continue}
      throw Error('HTTP '+response.status+' '+new URL(url).pathname);
    }
    return response.json();
  }
}
// Newest real TWSE session. FMTQIK lists sessions that took place, so holidays and typhoon days never count.
export async function latestTwseSession(now=new Date(),read=publicJson){
  const month=new Date(now.toLocaleDateString('en-CA',{timeZone:'Asia/Taipei'}).slice(0,7)+'-01T00:00:00Z');
  for(let back=0;back<2;back++){
    const d=await read('https://www.twse.com.tw/rwd/zh/afterTrading/FMTQIK?date='+month.toISOString().slice(0,10).replaceAll('-','')+'&response=json');
    if(d.stat==='OK'&&d.data?.length)return d.data.map(r=>{const[y,m,day]=r[0].split('/');return(+y+1911)+'-'+m.padStart(2,'0')+'-'+day.padStart(2,'0')}).sort().at(-1);
    month.setUTCMonth(month.getUTCMonth()-1);
  }
  throw Error('本月與上月均無資料');
}
// The nightly gates look at 22:00, 01:30 and 07:30 Taipei, so the newest day may be missing until 08:30 the
// next morning. An older gap must still alert immediately.
export const MORNING_DEADLINE='08:30';
export function withinNightlyGates(date,now=new Date()){
  const at=new Date(+now+8*3600000).toISOString(),yesterday=new Date(+now+8*3600000-86400000).toISOString().slice(0,10);
  return date===at.slice(0,10)||date===yesterday&&at.slice(11,16)<MORNING_DEADLINE;
}
export function publicationState(published, upstream, now=new Date()) {
  if(!published||!upstream)return 'missing';
  if(published>=upstream)return 'current';
  return withinNightlyGates(upstream,now)&&businessAge(published,new Date(upstream+'T04:00:00Z'))<=1?'awaiting-evening-publish':'stale';
}
