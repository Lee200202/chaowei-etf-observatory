// Nightly data gates. Usage:
//   node scripts/nightly-update.mjs --check     is anything missing, or saved but not on the website yet?
//   node scripts/nightly-update.mjs [--once]    fetch only what is missing, retrying every 10 minutes (up to 3 times)
//   node scripts/nightly-update.mjs --verify    is the website as new as the repository? alert if a day is overdue
import {spawn} from 'node:child_process';
import {readFile,writeFile,appendFile,mkdir} from 'node:fs/promises';
import {publicJson} from './market-health-core.mjs';
import {evaluate,due,runGate,stageAt,nextGate,taipeiDate,taipeiTime,overdue} from './nightly-core.mjs';

const root=new URL('../',import.meta.url),SITE='https://lee200202.github.io/chaowei-etf-observatory/data/';
const FILES={market:'history/market',prices:'history/_meta',intraday:'history/intraday-volume',margin:'history/margin',fx:'fx',pcr:'options-pcr',
  retail:'retail-ratio',chips:'chips/0050',bank:'history/histock-bank',brent:'brent',oil:'oil-spot',vix:'vix',holders:'history/holders'};
const JOBS={history:['update-history.mjs'],intraday:['update-intraday.mjs'],margin:['update-margin.mjs','--older','0'],fx:['update-macro-snapshots.mjs'],
  taifex:['update-taifex-sentiment.mjs'],chips:['update-chips.mjs'],bank:['sync-bank-public.mjs'],brent:['update-brent-futures.mjs'],oil:['update-oil-spot.mjs'],
  vix:['update-vix.mjs'],holders:['update-holders.mjs'],catalog:['update-etf-catalog.mjs'],dividends:['update-dividends.mjs']};
function latest(key,data){
  if(key==='prices')return data?.latest||null;
  let rows=data?.days||data?.rows||[];
  // Margin balances are published hours after the other chip columns: such a row is not complete yet.
  if(key==='chips')rows=rows.filter(r=>Number.isFinite(r[7]));
  const last=rows.at(-1);return(Array.isArray(last)?last[0]:last?.date)||null;
}
async function read(){
  const out={};
  for(const[key,file]of Object.entries(FILES))try{out[key]=latest(key,JSON.parse(await readFile(new URL('pages-data/'+file+'.json',root),'utf8')))}catch{out[key]=null}
  return out;
}
async function published(){
  const out={};
  await Promise.all(Object.entries(FILES).map(async([key,file])=>{out[key]=latest(key,await publicJson(SITE+file+'.json?gate='+Date.now()))}));
  return out;
}
async function upstream(){
  // FMTQIK lists real sessions, so typhoon days and holidays never count as missing.
  const month=new Date(taipeiDate(new Date()).slice(0,7)+'-01T00:00:00Z');
  for(let back=0;back<2;back++){
    const d=await publicJson('https://www.twse.com.tw/rwd/zh/afterTrading/FMTQIK?date='+month.toISOString().slice(0,10).replaceAll('-','')+'&response=json');
    if(d.stat==='OK'&&d.data?.length)return d.data.map(r=>{const[y,m,day]=r[0].split('/');return(+y+1911)+'-'+m.padStart(2,'0')+'-'+day.padStart(2,'0')}).sort().at(-1);
    month.setUTCMonth(month.getUTCMonth()-1);
  }
  throw Error('本月與上月均無資料');
}
function runJob(name){
  console.log('::group::更新 '+name);
  return new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,JOBS[name].map((x,i)=>i?x:'scripts/'+x),{stdio:'inherit',timeout:900000});
    child.on('error',reject);child.on('close',code=>{console.log('::endgroup::');code===0?resolve():reject(Error('結束代碼 '+code))});
  });
}
const output=async(key,value)=>{console.log(key+'='+value);if(process.env.GITHUB_OUTPUT)await appendFile(process.env.GITHUB_OUTPUT,key+'='+value+'\n')};
const status={current:'已是最新',missing:'尚缺',later:'稍後公布',unknown:'無法核對'};
async function summary(title,rows,notes=[]){
  console.table(rows.map(r=>({項目:r.label,日期:r.have,應有:r.target,狀態:status[r.status]})));
  if(notes.length)console.log(notes.join('\n'));
  if(process.env.GITHUB_STEP_SUMMARY)await appendFile(process.env.GITHUB_STEP_SUMMARY,'\n## '+title+'\n\n| 項目 | 日期 | 應有 | 狀態 |\n|---|---|---|---|\n'
    +rows.map(r=>`| ${r.label} | ${r.have||'—'} | ${r.target||'—'} | ${status[r.status]} |`).join('\n')+'\n\n'+notes.map(n=>'- '+n).join('\n')+'\n');
}
const behind=(site,saved)=>Object.keys(FILES).filter(k=>saved[k]&&(!site[k]||site[k]<saved[k]));
const now=new Date(),title=taipeiDate(now)+' '+taipeiTime(now)+' 資料檢查（'+{evening:'晚間',night:'凌晨',morning:'早上'}[stageAt(now)]+'）';

if(process.argv.includes('--check')){
  let expected=null,late=[];const notes=[],saved=await read();
  try{expected=await upstream()}catch(e){notes.push('證交所最新交易日無法核對：'+e.message)}
  try{late=behind(await published(),saved)}catch(e){notes.push('網站資料無法核對：'+e.message);late=['?']}
  if(late.length)notes.push('網站尚未發布已存資料：'+late.join('、'));
  const rows=evaluate({saved,expected,now}),needed=due(rows).length>0||late.length>0;
  if(!needed)notes.push('全部已是最新，後續步驟略過。');
  await summary(title,rows,notes);await output('needed',needed);await output('publish',late.length>0);
}else if(process.argv.includes('--verify')){
  const notes=[],saved=await read();let site=null,late=[],expected=null;
  for(let i=0;i<6;i++){
    if(i)await new Promise(r=>setTimeout(r,20000));
    try{site=await published();late=behind(site,saved);if(!late.length)break}catch(e){site=null;notes.push('網站讀取失敗：'+e.message)}
  }
  try{expected=await upstream()}catch(e){notes.push('證交所最新交易日無法核對：'+e.message)}
  const at=new Date(),rows=evaluate({saved:site||{},expected,now:at}),alarm=overdue(rows,at);
  if(late.length)notes.push('網站仍落後已存資料：'+late.join('、'));
  if(alarm.length)notes.push('早上仍未取得：'+alarm.map(r=>r.label+'（應有 '+(r.target||'未知')+'，目前 '+(r.have||'無')+'）').join('、')+'。已保留舊資料，今晚 22:00 會繼續補。');
  else if(due(rows).length)notes.push('尚缺的項目會在 '+nextGate(at)+' 再查。');
  await summary(title+'・網站核對',rows,notes);
  // Before the morning gate another check follows, so an unfinished day is a note, not a failure.
  if(alarm.length||stageAt(at)==='morning'&&(late.length||!site)){console.log('::error::'+notes.join('；'));process.exitCode=1}
  else if(late.length||!site)console.log('::warning::'+notes.join('；'));
}else{
  const result=await runGate({read,upstream,runJob,sleep:ms=>new Promise(r=>setTimeout(r,ms)),log:m=>console.log(m),maxAttempts:process.argv.includes('--once')?1:undefined});
  // The list of ETFs and dividends carry no trading date: refresh them once a day, together with new prices.
  if(result.ran.includes('history'))for(const job of['catalog','dividends'])try{await runJob(job)}catch(e){result.errors.push(job+'：'+e.message)}
  const notes=['抓取 '+result.tries+' 次',...result.errors.map(e=>'步驟失敗（沿用舊資料）：'+e)];
  if(result.unresolved.length)notes.push('尚缺：'+result.unresolved.map(r=>r.label).join('、')+'；下次檢查 '+nextGate(new Date()));
  await mkdir(new URL('action-health/',root),{recursive:true});
  await writeFile(new URL('action-health/nightly.json',root),JSON.stringify({checkedAt:new Date().toISOString(),...result},null,2));
  await summary(title,result.rows,notes);
}
