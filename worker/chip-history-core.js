// Pure: the rows a chip chart draws. range = number of trading days; 0 = everything, as monthly totals.
const ChipHistory={
  // After a 1→4 split one old unit is four new ones: earlier share counts are restated in today's units.
  series(rows,{range=60,adjustments=[]}={}){
    const splits=(adjustments||[]).filter(a=>a?.date&&a.factor>0),monthly=range===0;
    const restated=(monthly?rows:rows.slice(-range)).map(r=>{
      const k=splits.reduce((v,a)=>r[0]<a.date?v*a.factor:v,1);
      return k===1?r:r.map((v,i)=>i&&Number.isFinite(v)?v*k:v);
    });
    if(!monthly)return restated;
    // Net trading (columns 1-4) adds up over the month; holdings and balances are the month's last known value.
    const months=new Map();
    for(const r of restated){
      const key=r[0].slice(0,7),m=months.get(key);
      months.set(key,m?r.map((v,i)=>i>=1&&i<=4?(m[i]||0)+(v||0):v??m[i]):[...r]);
    }
    return[...months.values()];
  }
};
