// TWSE publishes the day's margin totals in the evening, hours after the close. A delayed run can already
// hold today's close (2026-12-15 15:54 Taipei), so only today's row may be missing, and only until 22:00.
export const MARGIN_DEADLINE='22:00';
export function marginPublicationState(latest,marketDates,now=new Date()){
  const missing=marketDates.filter(d=>!latest||d>latest);
  if(!missing.length)return 'current';
  const today=now.toLocaleDateString('en-CA',{timeZone:'Asia/Taipei'});
  const hm=now.toLocaleTimeString('en-GB',{timeZone:'Asia/Taipei',hour12:false}).slice(0,5);
  return missing.length===1&&missing[0]===today&&hm<MARGIN_DEADLINE?'awaiting-evening-publish':'stale';
}
