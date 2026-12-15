// The one format of docs/data/<series>.json. Every workflow that commits such a file must use it: on
// 2026-12-14 fx.json was written in full by one job and trimmed by another, and the rebase conflicted.
// The website carries the whole saved history; nothing is cut off here.
export const browserSeries=data=>JSON.stringify(data)+'\n';
// Append-only merge of {date,value} days: saved days stay, new days are added, a revised value is corrected.
export function mergeDays(saved,fresh){
  const byDate=new Map((saved||[]).map(x=>[x.date,x]));for(const x of fresh)byDate.set(x.date,x);
  return[...byDate.values()].sort((a,b)=>a.date.localeCompare(b.date));
}
