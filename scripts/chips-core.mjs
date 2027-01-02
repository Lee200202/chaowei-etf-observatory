// One trading day of TWSE institutional trading, foreign/PRC ownership and margin balances for listed ETFs.
import {mkdir,readFile,writeFile} from 'node:fs/promises';
const root=new URL('../',import.meta.url),output=new URL('pages-data/chips/',root);
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const num=value=>{const text=String(value??'').replaceAll(',','').trim(),n=Number(text);return text&&Number.isFinite(n)?n:null};
let lastCall=0;
async function twse(url,label,gap){
  const wait=lastCall+gap-Date.now();if(wait>0)await sleep(wait);lastCall=Date.now();
  const response=await fetch(url,{headers:{'user-agent':'Mozilla/5.0 chaowei-etf-observatory'},signal:AbortSignal.timeout(30000)});
  if(!response.ok)throw Error(label+': HTTP '+response.status);
  return response.json();
}
async function official(report,date,gap){
  const data=await twse(`https://www.twse.com.tw/rwd/zh/fund/${report}?date=${date.replaceAll('-','')}&selectType=ALLBUT0999&response=json`,report+' '+date,gap);
  if(data.stat!=='OK'||!Array.isArray(data.fields)||!Array.isArray(data.data))throw Error(`${report} ${date}: ${data.stat||'資料格式異常'}`);
  return data;
}
// Until 2017-12-15 T86 had one foreign column; since 2017-12-18 the foreign dealers' own trading is separate.
const FOREIGN=['外陸資買賣超股數(不含外資自營商)','外資買賣超股數'];
export function parseChipDay(date,trades,held,marginReport,codes){
  const at=(data,names)=>{const i=[names].flat().map(n=>data.fields.indexOf(n)).find(i=>i>=0);if(i===undefined)throw Error(date+' 缺少欄位：'+[names].flat()[0]);return i};
  const t=[at(trades,FOREIGN),at(trades,'投信買賣超股數'),at(trades,'自營商買賣超股數'),at(trades,'三大法人買賣超股數')];
  const h=[at(held,'全體外資及陸資持有股數'),at(held,'發行股數')];
  const ownership=new Map(held.data.map(row=>[String(row[0]).trim(),row]));
  const margin=new Map((marginReport?.stat==='OK'?marginReport.tables?.[1]?.data||[]:[]).map(row=>[String(row[0]).trim(),row]));
  const rows=new Map();
  for(const row of trades.data){
    const code=String(row[0]).trim();if(!codes.has(code))continue;
    const net=t.map(i=>num(row[i]));if(net.some(v=>v===null))continue;
    const own=ownership.get(code),m=margin.get(code);
    rows.set(code,[date,...net,own?num(own[h[0]]):null,own?num(own[h[1]]):null,m?num(m[6]):null,m?num(m[12]):null]);
  }
  return{rows,marginReady:margin.size>0};
}
export async function fetchChipDay(date,codes,gap=1500){
  const trades=await official('T86',date,gap),held=await official('MI_QFIIS',date,gap);let margin=null;
  try{margin=await twse(`https://www.twse.com.tw/exchangeReport/MI_MARGN?response=json&date=${date.replaceAll('-','')}&selectType=ALL`,'MI_MARGN '+date,gap)}
  catch(error){console.warn('融資資料 '+error.message)}
  return parseChipDay(date,trades,held,margin,codes);
}
// Market sessions no saved file has, newest first. One ETF is not a calendar: 0050 did not trade during its split
// (2025-06-11 to 06-17) and using it alone left those five days out of every other ETF's file. Two large ETFs are
// read; a day counts as done when either has it. The newest six days belong to update-chips.
export function missingChipDays(sessions,savedLists,cached=new Set()){
  const saved=new Set(savedLists.flat()),first=[...saved].sort()[0]||'';
  return sessions.slice(0,-6).filter(d=>d>=first&&!saved.has(d)&&!cached.has(d)).reverse();
}
// Append-only: saved days stay; a day fetched again replaces its own row only.
export function mergeRows(old,current){
  const merged=new Map(old.map(row=>[row[0],row]));for(const row of current)merged.set(row[0],row);
  return[...merged.values()].sort((a,b)=>a[0].localeCompare(b[0]));
}
export async function mergeChips(rows){
  await mkdir(output,{recursive:true});let files=0;
  for(const [code,current] of rows){
    const path=new URL(code+'.json',output);
    // Only a file that does not exist yet starts empty; an unreadable one must stop the run, not be replaced.
    let old=[];try{old=JSON.parse(await readFile(path,'utf8')).rows||[]}catch(e){if(e.code!=='ENOENT')throw e}
    const history=mergeRows(old,current);
    await writeFile(path,JSON.stringify({code,source:{trades:'TWSE T86',foreignOwnership:'TWSE MI_QFIIS',margin:'TWSE MI_MARGN'},unit:'shares; margin balances in trading units (lots)',fields:['date','foreignNet','trustNet','dealerNet','totalNet','foreignHeld','issued','marginBalanceLots','shortBalanceLots'],first:history[0][0],latest:history.at(-1)[0],rows:history})+'\n');
    files++;
  }
  return files;
}
