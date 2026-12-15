/* One set of gestures for every time chart on the site:
   drag = draw a box and zoom into it · wheel = zoom at the pointer · Shift + drag = pan · double-click = back to the start.
   Phones keep one-finger swipes for reading values; two fingers zoom. */
const ChartZoom=(()=>{
  const HINT='按住拖曳可框選一段放大；滑鼠滾輪縮放；Shift＋拖曳平移；雙擊還原。手機用雙指縮放。';
  /* ---- Pure window arithmetic on whole data points (from / to are inclusive indexes) ---- */
  function clamp(n,from,to,min=3){
    const size=Math.max(Math.min(min,n),Math.min(n,Math.round(to)-Math.round(from)+1)),a=Math.max(0,Math.min(n-size,Math.round(from)));
    return{a,b:a+size-1};
  }
  // focus and the box edges are fractions (0 to 1) of the plot's width.
  function scale(n,{a,b},focus,factor,min=3){
    const size=b-a+1;let next=Math.round(size*factor);if(next===size)next+=factor>1?1:-1;next=Math.max(Math.min(min,n),Math.min(n,next));
    const from=a+size*focus-next*focus;return clamp(n,from,Math.round(from)+next-1,min);
  }
  function box(n,{a,b},f0,f1,min=3){
    const size=b-a+1;let from=a+Math.floor(Math.min(f0,f1)*size),to=a+Math.ceil(Math.max(f0,f1)*size)-1;
    if(to-from+1<min){const mid=(from+to)/2;from=Math.round(mid-(min-1)/2);to=from+min-1}
    return clamp(n,from,to,min);
  }
  const shift=(n,{a,b},by)=>clamp(n,a+Math.round(by),a+Math.round(by)+b-a);
  // Days before the first real reading (blank, or zero in every series) are not drawn; nor are blank days at the end.
  function trim(input){
    const lines=[...input.series,input.line].filter(Boolean).map(s=>s.data),n=input.dates.length;let a=0,b=n-1;
    while(a<n&&lines.every(d=>!Number.isFinite(d[a])||d[a]===0))a++;
    if(a===n)return input;
    while(b>a&&lines.every(d=>!Number.isFinite(d[b])))b--;
    return a===0&&b===n-1?input:cut(input,a,b);
  }
  function cut(input,a,b){
    const part=s=>s?{...s,data:s.data.slice(a,b+1)}:s;
    return{...input,dates:input.dates.slice(a,b+1),series:input.series.map(part),line:part(input.line),right:part(input.right)};
  }

  /* ---- Gestures ---- */
  const bound=new WeakMap();
  function band(host){
    const node=document.createElement('div');node.className='zoom-box';const text=document.createElement('span');node.append(text);host.append(node);
    return{set(x0,x1,top,height,label){node.style.left=Math.min(x0,x1)+'px';node.style.width=Math.abs(x1-x0)+'px';node.style.top=top+'px';node.style.height=height+'px';text.textContent=label||''},remove(){node.remove()}};
  }
  /* api: plot() → {left,right,top,bottom} in client pixels, select(f0,f1), zoom(focus,factor), pan(fraction), reset(),
     full(), label(f0,f1), pinch (false when the chart library already handles two fingers). */
  function gestures(host,api){
    if(bound.has(host)){bound.get(host).api=api;return}
    const state={api};bound.set(host,state);host.classList.add('zoom-host');
    let press=null,mark=null;const fingers=new Map();let spread=0;
    const at=(x,p)=>Math.max(0,Math.min(1,(x-p.left)/Math.max(1,p.right-p.left)));
    const inside=(e,p)=>p&&e.clientX>=p.left&&e.clientX<=p.right&&e.clientY>=p.top&&e.clientY<=p.bottom;
    host.addEventListener('wheel',e=>{
      const p=state.api.plot();if(!p)return;const unit=e.deltaMode===1?16:1,dx=e.deltaX*unit,dy=e.deltaY*unit;
      if(Math.abs(dx)>Math.abs(dy)){e.preventDefault();e.stopPropagation();state.api.pan(dx/Math.max(1,p.right-p.left));return}
      e.stopPropagation();
      // Everything is already on screen: let the page scroll on instead of trapping the wheel.
      if(!dy||dy>0&&state.api.full())return;
      e.preventDefault();state.api.zoom(at(e.clientX,p),Math.max(.75,Math.min(1.35,Math.exp(dy*.0022))));
    },{passive:false,capture:true});
    const stop=()=>{press=null;mark?.remove();mark=null;host.classList.remove('zoom-panning','zoom-drawing')};
    host.addEventListener('pointerdown',e=>{
      if(e.pointerType==='touch'){
        if(state.api.pinch===false)return;fingers.set(e.pointerId,[e.clientX,e.clientY]);
        if(fingers.size===2){const[q,r]=[...fingers.values()];spread=Math.hypot(q[0]-r[0],q[1]-r[1])}return;
      }
      if(e.button!==0||e.target.closest?.('button,input,select,a,label,.measure-surface'))return;
      const p=state.api.plot();if(!inside(e,p))return;
      press={x:e.clientX,last:e.clientX,p,pan:e.shiftKey,moved:false,id:e.pointerId};
    },{capture:true});
    window.addEventListener('pointermove',e=>{
      if(fingers.has(e.pointerId)){
        fingers.set(e.pointerId,[e.clientX,e.clientY]);if(fingers.size!==2)return;
        const p=state.api.plot(),[q,r]=[...fingers.values()],now=Math.hypot(q[0]-r[0],q[1]-r[1]);
        if(p&&spread>0&&Math.abs(Math.log(now/spread))>.1){state.api.zoom(at((q[0]+r[0])/2,p),spread/Math.max(1,now));spread=now}return;
      }
      if(!press||e.pointerId!==press.id)return;
      if(!host.isConnected||!(e.buttons&1)){stop();return}
      if(!press.moved&&Math.abs(e.clientX-press.x)<6)return;press.moved=true;
      if(press.pan){host.classList.add('zoom-panning');state.api.pan((press.last-e.clientX)/Math.max(1,press.p.right-press.p.left));press.last=e.clientX;return}
      const p=press.p,h=host.getBoundingClientRect(),x=Math.max(p.left,Math.min(p.right,e.clientX));
      mark||=band(host);host.classList.add('zoom-drawing');mark.set(press.x-h.left-host.clientLeft,x-h.left-host.clientLeft,p.top-h.top-host.clientTop,p.bottom-p.top,state.api.label?.(at(Math.min(press.x,x),p),at(Math.max(press.x,x),p)));
    });
    const end=e=>{
      fingers.delete(e.pointerId);if(!press||e.pointerId!==press.id)return;const was=press;stop();
      if(!was.moved||e.type==='pointercancel')return;
      // The release must not count as a click (pins, crosshair selection).
      const swallow=c=>{c.stopPropagation();c.preventDefault()};host.addEventListener('click',swallow,{capture:true,once:true});setTimeout(()=>host.removeEventListener('click',swallow,{capture:true}),0);
      if(!was.pan&&Math.abs(e.clientX-was.x)>=8)state.api.select(at(Math.min(was.x,e.clientX),was.p),at(Math.max(was.x,e.clientX),was.p));
    };
    window.addEventListener('pointerup',end);window.addEventListener('pointercancel',end);
    window.addEventListener('keydown',e=>{if(e.key==='Escape'&&press)stop()});
    host.addEventListener('dblclick',e=>{if(e.target.closest?.('button,input,select,a,label,.measure-surface')||!inside(e,state.api.plot()))return;state.api.reset()});
  }
  // Plot area of an SVG that records its own left and right edge (data-plot-left / data-plot-right, in viewBox units).
  function svgPlot(svg){
    if(!svg?.isConnected)return null;const r=svg.getBoundingClientRect(),k=r.width/Math.max(1,svg.viewBox.baseVal.width);
    return{left:r.left+Number(svg.dataset.plotLeft)*k,right:r.left+Number(svg.dataset.plotRight)*k,top:r.top,bottom:r.bottom};
  }
  /* Price, volume, indicator, backtest and whiteboard charts (Lightweight Charts). count() = number of bars,
     home() = return to the range the page chose. Linked panes follow through their own range sync. */
  function native(host,chart,{count,home}){
    // The library applies a range on its next frame; until then quick steps build on the range just asked for.
    let asked=null,timer=0;const ts=()=>chart.timeScale(),range=()=>asked||ts().getVisibleLogicalRange();
    const pane=()=>host.querySelector('.tv-lightweight-charts');
    // A pane whose time axis is hidden reports no width, so take the part left of the price axis.
    const width=()=>ts().width()||Math.max(0,(pane()?.clientWidth||0)-chart.priceScale('right').width());
    const set=(from,span)=>{const n=count(),size=Math.max(Math.min(5,n),Math.min(n,span)),a=Math.max(-.5,Math.min(n-.5-size,from));asked={from:a,to:a+size};clearTimeout(timer);timer=setTimeout(()=>{asked=null},80);ts().setVisibleLogicalRange(asked)};
    const day=x=>{const t=ts().coordinateToTime(x);return!t?'':typeof t==='string'?t:[t.year,String(t.month).padStart(2,'0'),String(t.day).padStart(2,'0')].join('-')};
    gestures(host,{pinch:false,
      plot(){const el=pane();if(!el||!range())return null;const r=el.getBoundingClientRect();return{left:r.left,right:r.left+width(),top:r.top,bottom:r.bottom-ts().height()}},
      select(f0,f1){const r=range();if(!r)return;const w=r.to-r.from;let a=r.from+f0*w,s=(f1-f0)*w;if(s<5){a-=(5-s)/2;s=5}set(a,s)},
      zoom(focus,factor){const r=range();if(!r)return;const w=r.to-r.from,next=Math.max(5,w*factor);set(r.from+(w-next)*focus,next)},
      pan(by){const r=range();if(r)set(r.from+by*(r.to-r.from),r.to-r.from)},
      full(){const r=range();return!r||r.to-r.from>=count()-1},
      label(f0,f1){const w=width(),a=day(f0*w),b=day(f1*w);return a&&b?a+' 至 '+b:''},
      reset(){asked=null;home?home():ts().fitContent()}});
  }
  return{HINT,clamp,scale,box,shift,trim,cut,gestures,svgPlot,native,band};
})();
