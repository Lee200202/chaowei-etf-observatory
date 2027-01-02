// An upstream that cannot be reached is not stale data: collect again before judging. Errors of any other kind are
// never delayed or excused, and an outage that outlasts the wait is still reported.
export const unreachable=e=>/fetch failed|HTTP 5\d\d|HTTP 429|timeout|aborted|無回應/i.test(e);
// 2026-12-28 and 12-29: Google could not open mis.twse.com.tw during the session ("Address unavailable") and one
// retry after 30 seconds was too short.
export const intradayOutage=e=>/^live: 證交所盤中統計：/.test(e)||/^(大盤|0050) 交易時段缺少當日十分鐘內有效報價/.test(e);
export async function recheckOutage(first,{recheck,longWait=false,sleep=ms=>new Promise(r=>setTimeout(r,ms)),log=()=>{}}){
  let report=first;const attempts=[];
  while(report.errors.length&&report.errors.every(e=>unreachable(e)||intradayOutage(e))){
    const intraday=report.errors.some(intradayOutage);
    // Network: once, after three minutes. Intraday quotes: up to three times, five minutes apart.
    if(attempts.length>=(intraday&&longWait?3:1))break;
    const minutes=intraday&&longWait?5:3;
    attempts.push({errors:report.errors,at:new Date().toISOString(),minutes});
    log('來源暫時無法連線，'+minutes+' 分鐘後重新完整巡檢（第 '+attempts.length+' 次）：'+report.errors.join('; '));
    await sleep(minutes*60000);
    report=await recheck();
  }
  return{report,networkRetry:attempts.length?{attempts,recovered:!report.errors.length}:null};
}
