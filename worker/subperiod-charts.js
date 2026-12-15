/* A chart viewport is an inspection of the existing simulation, not a new entry date. */
(()=>{
  let current=null,logical=null,bound=null,frame=0,busy=false,reindex=false,marks=false,shade=true,projected=null,projectedMode=null,projectedAnchor=-1;
  const controls=document.createElement('details');controls.className='metric-detail subperiod-controls';controls.id='subperiodControls';controls.innerHTML='<summary>放大查看某段時間</summary><div class="subperiod-quick">'+[['all','全部'],['1','近 1 年'],['3','近 3 年'],['5','近 5 年']].map(([v,t])=>`<button type="button" class="pill mini" data-bt-view="${v}">${t}</button>`).join('')+'</div><div class="controls"><label>起始日期<input type="date" id="viewFrom"></label><label>結束日期<input type="date" id="viewTo"></label><button class="pill mini" id="viewApply" type="button">查看自訂區間</button></div><label class="bt-check"><input type="checkbox" id="viewReindex">以視窗起點歸零（時間加權報酬）</label><label class="bt-check"><input type="checkbox" id="viewMarks">標示區段高低點</label><label class="bt-check"><input type="checkbox" id="viewShade" checked>顯示策略與定額差額底色</label><p class="small" id="viewMessage">按住拖曳可框選一段放大，滾輪縮放，Shift＋拖曳平移，雙擊看全部；圖表視窗不會重設原策略的持倉。</p>';
  $('btEquity').closest('.bt-equity-wrap').before(controls);controls.querySelector('.subperiod-quick').before(controls.querySelector('.controls'));const banner=document.createElement('div');banner.id='visibleMetrics';banner.className='visible-metrics';controls.append(banner);
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.classList.add('spread-overlay');svg.setAttribute('aria-hidden','true');$('btEquity').append(svg);
  function setWindow(from,to){if(!current||!btCharts)return;const r=VisualMetrics.range(current.series,from,to);if(!r||r.b-r.a<1){$('viewMessage').textContent='這段日期不在本次回測資料中，請調整日期或先延長回測期間。';return}$('viewMessage').textContent='顯示 '+current.series[r.a].time+' 至 '+current.series[r.b].time+'；僅沿用這次回測的既有部位。';btCharts.top.timeScale().setVisibleLogicalRange({from:r.a,to:r.b});schedule()}
  controls.addEventListener('click',e=>{const b=e.target.closest('[data-bt-view]');if(!b||!current)return;const v=b.dataset.btView,last=current.series.at(-1).time,d=new Date(last+'T00:00:00Z');if(v==='all')setWindow(current.start,current.end);else{d.setUTCFullYear(d.getUTCFullYear()-Number(v));setWindow(d.toISOString().slice(0,10),last)}});
  $('viewApply').addEventListener('click',()=>{if(!$('viewFrom').value||!$('viewTo').value){$('viewMessage').textContent='請填寫起始與結束日期。';return}if($('viewFrom').value>$('viewTo').value){$('viewMessage').textContent='起日需早於迄日。';return}setWindow($('viewFrom').value,$('viewTo').value)});$('viewReindex').addEventListener('change',e=>{reindex=e.target.checked;schedule()});$('viewMarks').addEventListener('change',e=>{marks=e.target.checked;schedule()});$('viewShade').addEventListener('change',e=>{shade=e.target.checked;schedule()});
  function project(r,a){if(!btCharts)return;const fmtValue=reindex?v=>fmt(v,1)+'%':v=>fmt(v/1e4,1)+' 萬';for(const[s,data]of[[btCharts.s,r.series],[btCharts.d,r.dca.series],[btCharts.h,r.bh.series]]){const base=data[a]?.nav;s.setData(data.map(x=>({time:x.time,value:reindex&&base>0?(x.nav/base-1)*100:x.value})));s.applyOptions({priceFormat:{type:'custom',formatter:fmtValue}})}btCharts.c.setData(reindex?[]:r.series.map(x=>({time:x.time,value:x.contributed})));}
  function spread(a,b){svg.replaceChildren();if(!shade||!current||!btCharts)return;const w=$('btEquity').clientWidth,h=$('btEquity').clientHeight;svg.setAttribute('viewBox',`0 0 ${w} ${h}`);const as=current.series[a].nav,bs=current.dca.series[a].nav,val=(row,base)=>reindex?(row.nav/base-1)*100:row.value;
    for(let i=Math.max(0,a);i<b;i++){const one=current.series[i],two=current.series[i+1],d1=current.dca.series[i],d2=current.dca.series[i+1],x1=btCharts.top.timeScale().timeToCoordinate(one.time),x2=btCharts.top.timeScale().timeToCoordinate(two.time),s1=val(one,as),s2=val(two,as),v1=val(d1,bs),v2=val(d2,bs),ys1=btCharts.s.priceToCoordinate(s1),ys2=btCharts.s.priceToCoordinate(s2),yd1=btCharts.d.priceToCoordinate(v1),yd2=btCharts.d.priceToCoordinate(v2);if([x1,x2,ys1,ys2,yd1,yd2].some(v=>v==null)||Math.abs(s1-v1)<1e-8&&Math.abs(s2-v2)<1e-8)continue;
      const draw=(points,positive)=>{const p=document.createElementNS(svg.namespaceURI,'polygon');p.setAttribute('points',points.map(p=>p.join(',')).join(' '));p.setAttribute('fill',positive?'rgba(8,145,178,.16)':'rgba(217,119,6,.15)');svg.append(p)},t=VisualMetrics.crossing(s1,v1,s2,v2);if(t!=null){const x=x1+(x2-x1)*t,y=ys1+(ys2-ys1)*t;draw([[x1,ys1],[x,y],[x1,yd1]],s1>=v1);draw([[x,y],[x2,ys2],[x2,yd2]],s2>=v2)}else draw([[x1,ys1],[x2,ys2],[x2,yd2],[x1,yd1]],s1>=v1);
    }
  }
  function refresh(){const started=performance.now();frame=0;if(!current||!btCharts||busy)return;let range=btCharts.top.timeScale().getVisibleLogicalRange();if(!range)return;const bounded=ViewportMath.clamp(range,current.series.length);if(bounded&&(Math.abs(bounded.from-range.from)>.01||Math.abs(bounded.to-range.to)>.01)){busy=true;try{btCharts.top.timeScale().setVisibleLogicalRange(bounded);btCharts.under.timeScale().setVisibleLogicalRange(bounded)}finally{busy=false}range=bounded;}$('btEquity').dataset.fromIndex=range.from;$('btEquity').dataset.toIndex=range.to;$('btEquity').dataset.barCount=current.series.length;const a=Math.max(0,Math.min(current.series.length-1,Math.ceil(range.from))),b=Math.max(a,Math.min(current.series.length-1,Math.floor(range.to))),s=VisualMetrics.period(current.series,a,b,reindex),d=VisualMetrics.period(current.dca.series,a,b);if(!s||!d)return;logical={...range};busy=true;try{if(projected!==current||projectedMode!==reindex||reindex&&projectedAnchor!==a){projected=current;projectedMode=reindex;projectedAnchor=a;project(current,a);btCharts.top.timeScale().setVisibleLogicalRange(range);btCharts.under.timeScale().setVisibleLogicalRange(range)}const legends=document.querySelectorAll('.bt-equity-legend:not(.sub) span');if(legends.length===4){legends[0].textContent=reindex?'策略報酬':'策略資產';legends[3].hidden=reindex}const under=document.querySelector('.bt-equity-legend.sub');if(under?.querySelector('.s')&&under?.querySelector('.d')){under.querySelector('.s').textContent='策略全期回落';under.querySelector('.d').textContent='定額全期回落'}const alpha=s.ret-d.ret;banner.innerHTML=`<p class="small">檢視 ${s.from} 至 ${s.to} · ${s.bars} 個交易日</p><strong>策略 ${pctText(s.ret)} <span>／定額 ${pctText(d.ret)}</span></strong><p class="${alpha>=0?'relative-ahead':'relative-behind'}">${alpha>=0?'領先':'落後'} ${fmt(Math.abs(alpha)*100,2)} 個百分點 · 區間回落 ${fmt(s.mdd*100,1)}%</p><p class="small">時間加權、排除新增入金；沿用原部位。原本的全期年化指標不變；下方回落線仍依全期高點計算。</p>`;banner.dataset.from=s.from;banner.dataset.to=s.to;banner.dataset.strategy=s.ret;banner.dataset.benchmark=d.ret;banner.dataset.mdd=s.mdd;
      const high=current.series[s.high],low=current.series[s.low];btCharts.s.setMarkers(marks?[{time:high.time,position:'aboveBar',shape:'circle',color:'#0891b2',text:'高 '+(reindex?pctText(high.nav/current.series[a].nav-1):money(high.value))},{time:low.time,position:'belowBar',shape:'circle',color:'#d97706',text:'低 '+(reindex?pctText(low.nav/current.series[a].nav-1):money(low.value))}].sort((x,y)=>x.time.localeCompare(y.time)):[]);$('viewFrom').value=s.from;$('viewTo').value=s.to;spread(a,b);
    }finally{banner.dataset.computeMs=(performance.now()-started).toFixed(2);busy=false}}
  function schedule(){if(!frame)frame=requestAnimationFrame(refresh)}
  const old=btDrawCharts;btDrawCharts=function(r){const same=current&&current.start===r.start&&current.end===r.end&&current.series.length===r.series.length;current=r;projected=null;old(r);const c=btCharts;if(!c)return;c.s.applyOptions({color:document.body.classList.contains('dark')?'#22d3ee':'#087f96',lineWidth:3});c.d.applyOptions({color:'#d99116',lineWidth:2});c.h.applyOptions({color:'#9b83d5',lineWidth:2,lineStyle:2});if(bound!==c.top){bound=c.top;c.top.timeScale().subscribeVisibleLogicalRangeChange(schedule);c.under.timeScale().subscribeVisibleLogicalRangeChange(schedule)}if(same&&logical)c.top.timeScale().setVisibleLogicalRange(logical);schedule()};
  window.addEventListener('chaowei-typography-changed',schedule);new ResizeObserver(schedule).observe($('btEquity'));if(btResult)btDrawCharts(btResult);
})();

/* Every SVG history chart (chips, margin, holders, market factors, rolling returns) shares the same zoom, pan and date
   controls. Optional input.finer is the same chart by day: views of about a year or less use it, wider views use the
   monthly input. Optional input.view is the first span shown; zooming out still reaches every saved day. */
(()=>{
  const DETAIL=260,original=chipChart,groups=new Map();
  chipChart=function(input){
    const {finer,view,...base}=input;let levels=[base,finer].filter(Boolean).map(ChartZoom.trim);
    if(levels.length>1&&(levels[0].dates.length<3||levels[1].dates.length<=DETAIL))levels=[levels[1]];
    if(levels[0].dates.length<3)return original(levels[0]);
    const outer=document.createElement('div');outer.className='zoomable-history';
    const tools=document.createElement('div');tools.className='history-zoom-tools';
    tools.innerHTML='<button class="pill mini" type="button" data-zoom="in">放大</button><button class="pill mini" type="button" data-zoom="out">縮小</button><button class="pill mini" type="button" data-zoom="all">全部</button><label>起<input type="date" class="history-from"></label><label>迄<input type="date" class="history-to"></label><button class="pill mini" type="button" data-zoom="date">查看</button>';
    const from=tools.querySelector('.history-from'),to=tools.querySelector('.history-to');from.setAttribute('aria-label',input.title+'起日');to.setAttribute('aria-label',input.title+'迄日');
    const hint=document.createElement('p');hint.className='small';hint.textContent=ChartZoom.HINT;tools.append(hint);
    const disclosure=document.createElement('details');disclosure.className='metric-detail history-zoom-controls';disclosure.innerHTML='<summary>縮放與日期</summary>';disclosure.append(tools);
    const host=document.createElement('div');host.className='history-zoom-host';outer.append(disclosure,host);
    const last=levels.length-1;let lv=0,win={a:0,b:levels[0].dates.length-1},home=null,raf=0;
    const dates=()=>levels[lv].dates,coarse=k=>levels.length>1&&k===0;
    // The calendar span of a window: a monthly point covers its whole month.
    const span=()=>{const d=dates();return{from:coarse(lv)?d[win.a].slice(0,7)+'-01':d[win.a],to:d[win.b]}};
    function locate(k,s){
      const d=levels[k].dates;let a=d.findIndex(x=>x>=s.from),b;if(a<0)a=d.length-1;
      if(coarse(k)){b=d.findIndex(x=>x>=s.to);if(b<0)b=d.length-1}else{b=d.length-1;while(b>a&&d[b]>s.to)b--}
      return ChartZoom.clamp(d.length,a,b);
    }
    // Choose daily or monthly points for this calendar span.
    function place(s){const fine=locate(last,s);lv=fine.b-fine.a+1<=DETAIL?last:0;win=lv===last?fine:locate(0,s)}
    function settle(next){win=next;if(levels.length>1)place(span())}
    const same=(x,y)=>x.from===y.from&&x.to===y.to;
    function paint(){
      raf=0;const s=span(),node=original(ChartZoom.cut(levels[lv],win.a,win.b));
      if(home&&!same(home,s)){const back=document.createElement('button');back.type='button';back.className='pill mini zoom-reset';back.textContent='還原';back.addEventListener('click',reset);node.querySelector('.chip-trend-head')?.append(back)}
      host.replaceChildren(node);from.value=s.from;to.value=s.to;outer.dataset.from=s.from;outer.dataset.to=s.to;outer.dataset.points=String(win.b-win.a+1);
    }
    const draw=()=>{if(!raf)raf=requestAnimationFrame(paint)};
    // A chart in the same group (institutions and margin, the two bank charts) moves to the same dates.
    function tell(){const list=groups.get(input.syncGroup);if(!list)return;const s=span();for(const peer of list){if(!peer.outer.isConnected){list.delete(peer);continue}if(peer.outer!==outer)peer.go(s)}}
    function move(next){const before=lv+'|'+win.a+'|'+win.b;settle(next);if(before===lv+'|'+win.a+'|'+win.b)return;draw();tell()}
    function go(s){place(s);draw()}
    function reset(){go(home);tell()}
    const n=()=>dates().length,zoom=(focus,factor)=>move(ChartZoom.scale(n(),win,focus,factor)),size=()=>win.b-win.a+1;
    const all=()=>{const d=levels[last].dates;return{from:d[0],to:d.at(-1)}};
    tools.addEventListener('click',e=>{const v=e.target.closest('[data-zoom]')?.dataset.zoom;
      if(v==='in')zoom(.5,.65);if(v==='out')zoom(.5,1.5);if(v==='all'){go(all());tell()}
      if(v==='date'){const d=levels[last].dates;if(from.value&&to.value&&from.value<to.value&&d.filter(x=>x>=from.value&&x<=to.value).length>1){go({from:from.value,to:to.value});tell()}
        else{from.setCustomValidity('此區間沒有至少兩筆資料');from.reportValidity();setTimeout(()=>from.setCustomValidity(''),0)}}});
    ChartZoom.gestures(host,{plot:()=>ChartZoom.svgPlot(host.querySelector('.chip-trend>svg')),select:(f0,f1)=>move(ChartZoom.box(n(),win,f0,f1)),zoom,
      pan:by=>move(ChartZoom.shift(n(),win,by*size())),reset,full:()=>(lv===0||levels.length===1)&&size()===n(),
      label:(f0,f1)=>{const d=dates(),w=ChartZoom.box(d.length,win,f0,f1),t=x=>coarse(lv)?x.slice(0,7):x;return t(d[w.a])+' 至 '+t(d[w.b])}});
    host.tabIndex=0;host.setAttribute('aria-label',input.title+'，加減鍵縮放、左右鍵平移');
    host.addEventListener('keydown',e=>{if(!['+','=','-','ArrowLeft','ArrowRight'].includes(e.key))return;e.preventDefault();
      if(e.key==='+'||e.key==='=')zoom(.5,.65);else if(e.key==='-')zoom(.5,1.5);else move(ChartZoom.shift(n(),win,Math.max(1,Math.round(size()/4))*(e.key==='ArrowRight'?1:-1)))});
    if(input.syncGroup){if(!groups.has(input.syncGroup))groups.set(input.syncGroup,new Set());const list=groups.get(input.syncGroup);for(const peer of list)if(!peer.outer.isConnected)list.delete(peer);list.add({outer,go})}
    place(view||all());home=span();paint();return outer;
  };
  // Replace charts already drawn before this module was installed.
  if(chipRows.length)renderChip();if(holderRowsByCode.has(selected))renderHolders(selected,holderRowsByCode.get(selected));renderBankTrend();
})();
