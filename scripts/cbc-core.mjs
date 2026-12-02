export function cbcRows(raw){
  if(!Array.isArray(raw))throw Error('CBC 回覆不是資料列');
  const rows=[],seen=new Set();
  for(const row of raw){
    const d=String(row['日期']||''),text=String(row.NTD_USD??'').trim(),value=Number(text);
    if(!/^\d{8}$/.test(d)||!text||!Number.isFinite(value)||value<=0)throw Error('CBC 日期或匯率無效');
    const date=d.slice(0,4)+'-'+d.slice(4,6)+'-'+d.slice(6);
    const at=new Date(date+'T00:00:00Z');
    if(!Number.isFinite(+at)||at.toISOString().slice(0,10)!==date||seen.has(date))throw Error('CBC 日期無效或重複：'+date);
    seen.add(date);rows.push({date,value});
  }
  if(!rows.length)throw Error('CBC 沒有有效資料');
  return rows.sort((a,b)=>a.date.localeCompare(b.date));
}
export function shouldRecoverClosing(report,run,repository){
  return run?.name==='Verify published market freshness'&&run.conclusion==='failure'&&run.head_branch==='main'
    &&run.head_repository?.full_name===repository&&run.run_attempt===1
    &&report?.errors?.some(e=>/^fx 落後 央行 已公布資料：\d{4}-\d{2}-\d{2} < \d{4}-\d{2}-\d{2}$/.test(e));
}
