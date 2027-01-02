// Fills older trading days of the per-ETF chip files, newest first, back to the first saved day (2016-10).
//   node scripts/backfill-chips.mjs fetch [--minutes 150] [--gap 1500] [--days N]   saves days to .history-cache/chips
//   node scripts/backfill-chips.mjs apply                                           merges them into pages-data/chips
// Two steps, so the merge can be repeated on a newer main without asking TWSE again.
import {appendFile,mkdir,readdir,readFile,writeFile} from 'node:fs/promises';
import {fetchChipDay,mergeChips,missingChipDays} from './chips-core.mjs';
const root=new URL('../',import.meta.url),cache=new URL('.history-cache/chips/',root);
const read=async path=>JSON.parse(await readFile(new URL(path,root),'utf8'));
const args=process.argv.slice(2),flag=(name,fallback)=>{const i=args.indexOf('--'+name);return i<0?fallback:Number(args[i+1])};
await mkdir(cache,{recursive:true});
const cached=new Set((await readdir(cache)).map(f=>f.slice(0,10)));
if(args[0]==='apply'){
  const rows=new Map();
  for(const day of [...cached].sort())for(const row of JSON.parse(await readFile(new URL(day+'.json',cache),'utf8'))){
    const [code,...item]=row;if(!rows.has(code))rows.set(code,[]);rows.get(code).push(item);
  }
  console.log('Merged '+cached.size+' days into '+await mergeChips(rows)+' ETF files');
}else if(args[0]==='fetch'){
  const codes=new Set((await read('worker/etf-catalog.json')).etfs.map(x=>x.code));
  const savedDays=async code=>(await read('pages-data/chips/'+code+'.json')).rows.map(r=>r[0]);
  const missing=missingChipDays((await read('pages-data/history/market.json')).rows.map(r=>r[0]),await Promise.all(['0050','0056'].map(savedDays)),cached);
  const stop=Date.now()+flag('minutes',150)*60000;let done=0,failed=0,streak=0;
  for(const date of missing.slice(0,flag('days',Infinity))){
    if(Date.now()>stop||streak>=5)break;
    try{
      const day=await fetchChipDay(date,codes,flag('gap',1500));
      if(!day.marginReady||!day.rows.has('0050')&&!day.rows.has('0056'))throw Error(date+' 資料不完整');
      await writeFile(new URL(date+'.json',cache),JSON.stringify([...day.rows].map(([code,row])=>[code,...row])));done++;streak=0;
      if(done%50===0)console.log('… '+date+'（'+done+' 日）');
    }catch(e){failed++;streak++;console.warn(e.message);await new Promise(r=>setTimeout(r,30000*streak))}
  }
  const left=missing.length-done;console.log('Fetched '+done+' days, '+failed+' failed, '+left+' left');
  if(process.env.GITHUB_OUTPUT)await appendFile(process.env.GITHUB_OUTPUT,'done='+done+'\nleft='+left+'\n');
  if(!done&&left)process.exitCode=1;
}else throw Error('Usage: backfill-chips.mjs fetch|apply');
