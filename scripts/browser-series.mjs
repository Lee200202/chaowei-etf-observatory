// The one format of docs/data/<series>.json. Every workflow that commits such a file must use it: on
// 2026-12-14 fx.json was written in full by one job and trimmed by another, and the rebase conflicted.
// pages-data keeps the full append-only history; the browser copy carries the last 2,700 days (over ten years).
export const BROWSER_DAYS=2700;
export const browserSeries=data=>JSON.stringify({...data,days:data.days.slice(-BROWSER_DAYS)})+'\n';
