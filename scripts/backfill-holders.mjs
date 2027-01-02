// Fills weekly TDCC ownership rows from the official history page, which keeps only about one year.
//   node scripts/backfill-holders.mjs fetch [--codes=all|0050,0056] [--dates=2026-10-16] [--minutes=150]
//   node scripts/backfill-holders.mjs apply      merges the fetched rows into pages-data/history/holders.json
// Two steps, so the merge can be repeated on a newer main. Oldest weeks first: they disappear first.
import{appendFile,mkdir,readFile,writeFile}from'node:fs/promises';import{tdccDates,tdccHistoryRow}from'./tdcc-history.mjs';import{missingHolderWeeks,mergeHolders,isoWeek}from'./holders-core.mjs';
const root=new URL('../',import.meta.url),file=new URL('pages-data/history/holders.json',root),cacheDir=new URL('.history-cache/',root),cache=new URL('holders-backfill.json',cacheDir);
const flag=name=>process.argv.find(x=>x.startsWith('--'+name+'='))?.split('=')[1],sleep=ms=>new Promise(r=>setTimeout(r,ms));
const saved=JSON.parse(await readFile(file,'utf8'));
if(process.argv[2]==='apply'){
  const rows=JSON.parse(await readFile(cache,'utf8')),before=saved.rows.length;saved.rows=mergeHolders(saved.rows,rows);
  await writeFile(file,JSON.stringify(saved)+'\n');console.log('新增 '+(saved.rows.length-before)+' 列，共 '+saved.rows.length+' 列');
}else if(process.argv[2]==='fetch'){
  const catalog=JSON.parse(await readFile(new URL('worker/etf-catalog.json',root),'utf8')).etfs,codes=flag('codes')||'all',only=flag('dates')?.split(',');
  const offered=tdccDates(await(await fetch('https://www.tdcc.com.tw/portal/zh/smWeb/qryStock',{signal:AbortSignal.timeout(45000)})).text());if(offered.length<40)throw Error('TDCC 日期清單不足');
  const lost=(only||[]).filter(d=>!offered.some(x=>isoWeek(x)===d));if(lost.length)throw Error('TDCC 未提供指定週別：'+lost.join('、'));
  const list=codes==='all'?catalog:catalog.filter(x=>codes.split(',').includes(x.code));
  let todo=missingHolderWeeks(offered,list,saved.rows,only);const total=todo.length,stop=Date.now()+Number(flag('minutes')||150)*60000,rows=[];
  console.log('集保官網提供 '+isoWeek(offered.at(-1))+' 起 '+offered.length+' 週；待補 '+total+' 筆');
  let streak=0,stopped=false,failed=[];
  // A second pass retries what failed once; a code TDCC has no table for simply fails twice.
  for(let pass=0;pass<2&&!stopped;pass++){
    failed=[];
    for(const [date,code] of todo){
      if(Date.now()>stop||streak>=25){stopped=true;break}
      try{rows.push(await tdccHistoryRow(code,date));streak=0;if(rows.length%500===0)console.log('… '+isoWeek(date)+'（'+rows.length+' 筆）')}
      catch(e){failed.push([date,code]);streak=/沒有持有分級/.test(e.message)?0:streak+1;console.log(code+' '+date+': '+e.message);if(streak>3)await sleep(5000*Math.min(streak,6))}
      await sleep(300);
    }
    if(!stopped)todo=failed;
  }
  await mkdir(cacheDir,{recursive:true});await writeFile(cache,JSON.stringify(rows));
  const more=stopped&&rows.length>0;
  console.log('取得 '+rows.length+' 筆，剩 '+(total-rows.length)+' 筆'+(more?'，下一批繼續':''));
  if(!stopped&&failed.length)console.log('官網查無：'+failed.map(x=>x[1]+' '+isoWeek(x[0])).join('、'));
  if(process.env.GITHUB_OUTPUT)await appendFile(process.env.GITHUB_OUTPUT,'done='+rows.length+'\nmore='+more+'\n');
  if(stopped&&!rows.length)process.exitCode=1;
}else throw Error('Usage: backfill-holders.mjs fetch|apply');
