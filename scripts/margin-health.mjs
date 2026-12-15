import {withinNightlyGates} from './market-health-core.mjs';
// TWSE publishes the day's margin totals in the evening, hours after the close. A delayed run can already hold
// today's close (2026-12-15 15:54 Taipei), so only the newest day may be missing, until the last nightly gate.
export function marginPublicationState(latest,marketDates,now=new Date()){
  const missing=marketDates.filter(d=>!latest||d>latest);
  if(!missing.length)return 'current';
  return missing.length===1&&withinNightlyGates(missing[0],now)?'awaiting-evening-publish':'stale';
}
