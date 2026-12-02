import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {publicJson} from './market-health-core.mjs';
import {cbcRows} from './cbc-core.mjs';
const root=new URL('../',import.meta.url);
// Brent moved to scripts/update-brent-futures.mjs (期交所 BRF 近月結算價 via FinMind); the old EIA spot
// series is archived in pages-data/brent-eia.json and no longer updated.
const fx=cbcRows(await publicJson('https://cpx.cbc.gov.tw/api/OpenData/FTDOpenData_Day'));
if(fx.length<200)throw Error('CBC snapshot has too few days');
await mkdir(new URL('pages-data/',root),{recursive:true});
// Append-only: days already saved are kept as they are (never dropped or overwritten); only new dates are added.
const keep=async(name,fresh)=>{let old=[];try{old=JSON.parse(await readFile(new URL(`pages-data/${name}`,root),'utf8')).days||[]}catch{}
  const byDate=new Map(old.map(x=>[x.date,x]));let added=0;for(const x of fresh)if(!byDate.has(x.date)){byDate.set(x.date,x);added++}
  return{days:[...byDate.values()].sort((a,c)=>a.date.localeCompare(c.date)),added}};
const kf=await keep('fx.json',fx),f=kf.days;
const result=JSON.stringify({days:f,latest:f.at(-1).date,source:'CBC FTDOpenData_Day',unit:'TWD/USD'})+'\n';
for(const path of ['pages-data/fx.json','docs/data/fx.json'])await writeFile(new URL(path,root),result);
console.log(`CBC: +${kf.added} new, ${f.length} kept through ${f.at(-1).date}`);
