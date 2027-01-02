export const isoWeek=d=>d.slice(0,4)+'-'+d.slice(4,6)+'-'+d.slice(6);
// [YYYYMMDD, code] pairs not saved yet, oldest week first; weeks before an ETF was listed do not exist.
export function missingHolderWeeks(offered,list,rows,only){
  const have=new Set(rows.map(r=>r[0]+'|'+r[1]));
  return[...offered].sort().filter(d=>!only||only.includes(isoWeek(d))).flatMap(d=>list
    .filter(x=>isoWeek(d)>=(x.listingDate||'1900-01-01')&&!have.has(isoWeek(d)+'|'+x.code)).map(x=>[d,x.code]));
}
// Rows already saved always win.
export function mergeHolders(old,incoming){
  const all=new Map(incoming.map(r=>[r[0]+'|'+r[1],r]));for(const r of old)all.set(r[0]+'|'+r[1],r);
  return[...all.values()].sort((a,b)=>a[0].localeCompare(b[0])||a[1].localeCompare(b[1]));
}
