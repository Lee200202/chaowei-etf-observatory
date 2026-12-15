// Decides, item by item, whether the saved data is already complete. No network, no files: the caller passes the
// dates in. Gates (Taipei): 22:00 evening, 01:30 night, 07:30 morning. Only the morning gate may raise an alert.
const DAY=86400000;
const taipei=now=>new Date(+now+8*3600000).toISOString();
export const taipeiDate=now=>taipei(now).slice(0,10);
export const taipeiTime=now=>taipei(now).slice(11,16);
export function stageAt(now){const hm=taipeiTime(now);return hm<'05:00'?'night':hm<'14:00'?'morning':'evening'}
const addDays=(date,n)=>new Date(Date.parse(date+'T00:00:00Z')+n*DAY).toISOString().slice(0,10);
const weekday=date=>new Date(date+'T00:00:00Z').getUTCDay();
// Last US session that is over and published: the date before Taipei's, from 06:30 Taipei on. US holidays are
// not known here, so items using it are soft (tried, never alerted; market-health has its own age limit).
export function usSession(now){
  let d=addDays(taipeiDate(now),taipeiTime(now)>='06:30'?-1:-2);
  while(weekday(d)%6===0)d=addDays(d,-1);
  return d;
}
// TDCC publishes a Friday's ownership table on the weekend and serves only the latest week: a missed week is lost.
export function lastFriday(now){let d=addDays(taipeiDate(now),-1);while(weekday(d)!==5)d=addDays(d,-1);return d}

// Order matters: the other Taiwan items take their list of trading days from market.json.
export const ITEMS=[
  {key:'market',label:'大盤',job:'history'},
  {key:'prices',label:'ETF 價格',job:'history'},
  {key:'intraday',label:'盤中量能',job:'intraday'},
  {key:'margin',label:'融資',job:'margin'},
  {key:'fx',label:'匯率',job:'fx'},
  {key:'pcr',label:'PCR',job:'taifex'},
  {key:'retail',label:'散戶多空比',job:'taifex'},
  {key:'chips',label:'逐檔法人籌碼',job:'chips'},
  // HiStock publishes after about 22:45, so the same day is first due at the 01:30 gate.
  {key:'bank',label:'八大官股',job:'bank',nextDay:true},
  {key:'brent',label:'布蘭特期貨',job:'brent',soft:true},
  {key:'oil',label:'原油日收盤',job:'oil',soft:true,expected:'us'},
  {key:'vix',label:'VIX',job:'vix',soft:true,expected:'us'},
  {key:'holders',label:'集保股權分散',job:'holders',soft:true,expected:'week'}
];
export function evaluate({saved,expected,now=new Date()}){
  const today=taipeiDate(now);
  return ITEMS.map(item=>{
    const target=item.expected==='us'?usSession(now):item.expected==='week'?lastFriday(now):expected,have=saved[item.key]||null;
    const status=!target?'unknown':have&&have>=target?'current':item.nextDay&&target>=today?'later':'missing';
    return{...item,have,target,status};
  });
}
export const due=rows=>rows.filter(r=>r.status==='missing'||r.status==='unknown');
export const required=rows=>due(rows).filter(r=>!r.soft);
// A day still missing at the morning gate is an alert. Today's own data never is: it is simply not published yet.
export function overdue(rows,now=new Date()){
  return stageAt(now)==='morning'?required(rows).filter(r=>!r.target||r.target<taipeiDate(now)):[];
}
// Retry every ten minutes only when the sources should be ready; a late GitHub run in the afternoon looks once.
export function attemptsAt(now){const hm=taipeiTime(now);return hm>='14:00'&&hm<'21:30'?1:3}
export function nextGate(now){return{evening:'01:30',night:'07:30',morning:'今晚 22:00'}[stageAt(now)]}

// The loop itself, with everything that touches the world injected so each failure can be replayed in tests.
export async function runGate({read,upstream,runJob,now=()=>new Date(),sleep,log=()=>{},retryMs=600000,maxAttempts}){
  const attempts=maxAttempts||attemptsAt(now()),errors=[],ran=new Set();let rows=[],expected=null,tries=0;
  const look=async()=>{
    try{expected=await upstream()}catch(e){errors.push('證交所最新交易日：'+e.message)}
    rows=evaluate({saved:await read(),expected,now:now()});
  };
  await look();
  while(tries<attempts&&(tries?required(rows):due(rows)).length){
    if(tries){
      log('仍缺：'+required(rows).map(r=>r.label).join('、')+'；10 分鐘後重試');
      await sleep(retryMs);await look();
      if(!required(rows).length)break;
    }
    tries++;
    // Soft items are tried once per gate; only required ones are worth waiting for.
    const jobs=[...new Set((tries===1?due(rows):required(rows)).map(r=>r.job))];
    for(const job of jobs){ran.add(job);try{await runJob(job)}catch(e){errors.push(job+'：'+e.message)}}
    await look();
  }
  return{rows,expected,tries,errors,ran:[...ran],unresolved:required(rows),overdue:overdue(rows,now())};
}
