// Replaces a saved bar when the exchange has corrected it; returns the old values, or null when nothing changed.
// Prices saved before a later split were rescaled, so there only the traded shares can be compared and replaced.
// A day that is not saved is never added here.
export function reviseBar(series,date,[open,high,low,close,volume]){
  const row=series.rows.find(r=>r[0]===date);if(!row)return null;
  const scaled=(series.adjustments||[]).some(a=>a.date>date);
  const next=scaled?[...row.slice(1,5),volume]:[open,high,low,close,volume],before=row.slice(1,6);
  if(!next.every(Number.isFinite)||next.every((v,i)=>v===before[i]))return null;
  row.splice(1,5,...next);return before;
}
