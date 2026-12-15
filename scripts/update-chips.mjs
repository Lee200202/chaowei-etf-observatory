// Daily TWSE institutional trading and foreign/PRC ownership for listed ETFs.
// Append-only: days already saved are kept and never re-fetched. --days N looks back N trading days for missing ones.
import {readFile} from 'node:fs/promises';
import {fetchChipDay,mergeChips} from './chips-core.mjs';

const root=new URL('../',import.meta.url);
const read=async path=>JSON.parse(await readFile(new URL(path,root),'utf8'));
const args=process.argv.slice(2),flag=name=>{const i=args.indexOf(name);return i<0?null:args[i+1]};
const days=Math.max(1,Math.min(240,Number(flag('--days')||6)));
const gap=Math.max(1000,Number(flag('--gap')||1500));
const catalog=await read('worker/etf-catalog.json');
const codes=new Set(catalog.etfs.map(x=>x.code));
const market=await read('pages-data/history/market.json');
// Complete days are never fetched again: only trading days in the window that 0050's file (listed every day) lacks,
// or that were saved before the evening margin report (no margin balance yet).
let saved=new Set();try{saved=new Set((await read('pages-data/chips/0050.json')).rows.filter(r=>Number.isFinite(r[7])).map(r=>r[0]))}catch{}
const dates=market.rows.slice(-days).map(x=>x[0]).filter(d=>!saved.has(d));
if(!dates.length){console.log('Chip snapshots already include the latest trading days; nothing to fetch.');process.exit(0)}
const rows=new Map();
for(const date of dates){
  let day;try{day=await fetchChipDay(date,codes,gap)}catch(error){console.warn(error.message);continue}
  for(const [code,item] of day.rows){if(!rows.has(code))rows.set(code,[]);rows.get(code).push(item)}
  console.log(`${date}: ${day.rows.size} ETF 法人買賣超${day.marginReady?'':'（融資尚未公布，下次再補）'}`);
}
const files=await mergeChips(rows);
console.log(`Saved ${files} ETF chip snapshots through ${dates.at(-1)}`);
