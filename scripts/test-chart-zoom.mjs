// Chart zoom: window arithmetic, trimming of empty early days, and one gesture set on every time chart.
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read=f=>fs.readFileSync(new URL('../'+f,import.meta.url),'utf8');
const Z=new Function(read('worker/chart-zoom.js')+';return ChartZoom')();

// Box: the drawn part fills the chart; a tiny box still leaves three points; edges never run out of the data.
assert.deepEqual(Z.box(100,{a:0,b:99},.25,.5),{a:25,b:49});
assert.deepEqual(Z.box(100,{a:50,b:99},.5,1),{a:75,b:99});
assert.deepEqual(Z.box(100,{a:0,b:99},.5,.25),{a:25,b:49},'drawing right to left works too');
for(const at of[0,.4,1]){const w=Z.box(100,{a:0,b:99},at,at);assert.equal(w.b-w.a,2);assert.ok(w.a>=0&&w.b<=99)}
// Wheel: every step changes the window, keeps the pointer's day, and ends exactly at the full range.
let w={a:40,b:49};for(let k=0;k<200;k++){const next=Z.scale(100,w,.5,1.02);if(w.b-w.a<99)assert.ok(next.b-next.a>w.b-w.a,'small wheel steps never stall');w=next}
assert.deepEqual(w,{a:0,b:99});
for(let k=0;k<80;k++)w=Z.scale(100,w,.3,.9);assert.equal(w.b-w.a,2);assert.ok(Math.abs(w.a-30)<=6,'zoom stays near the pointer');
assert.deepEqual(Z.shift(100,{a:10,b:19},-50),{a:0,b:9});assert.deepEqual(Z.shift(100,{a:10,b:19},500),{a:90,b:99});
assert.deepEqual(Z.clamp(2,0,9),{a:0,b:1});

// Leading days that are blank or zero in every series are dropped; a zero inside the history stays.
const input={dates:['d1','d2','d3','d4','d5','d6'],series:[{data:[null,0,0,5,0,null]},{data:[0,null,0,1,2,null]}],line:{data:[null,0,0,6,2,null]},right:{data:[1,2,3,4,5,6]}};
const t=Z.trim(input);assert.deepEqual(t.dates,['d4','d5']);assert.deepEqual(t.series[0].data,[5,0]);assert.deepEqual(t.right.data,[4,5],'the comparison line stays aligned');
const zero={dates:['d1','d2'],series:[{data:[0,0]}]};assert.equal(Z.trim(zero),zero,'all-zero data is shown, not hidden');
assert.equal(input.dates.length,6,'input is not changed');

// Every time chart is wired to the same gestures.
for(const f of['chart-enhancements','backtest','daily-score','board-stage','strategy-board-ui','quant-chat-ui'])assert.match(read('worker/'+f+'.js'),/ChartZoom\.native\(/,f);
for(const f of['subperiod-charts','ph19'])assert.match(read('worker/'+f+'.js'),/ChartZoom\.gestures\(/,f);
assert.match(read('worker/market-compare.js'),/ChartZoom\.band\(/);
for(const f of fs.readdirSync(new URL('../worker/',import.meta.url)).filter(f=>f.endsWith('.js')))assert.ok(!/pressedMouseMove:true/.test(read('worker/'+f)),f+' must not pan on a plain drag');
for(const f of['scripts/build-pages.mjs','scripts/build-gas.mjs']){const s=read(f);assert.ok(s.indexOf('worker/chart-zoom.js')>0&&s.indexOf('worker/chart-zoom.js')<s.indexOf('worker/research-extras.js'),f+' bundles zoom first')}
console.log('PASS chart zoom: box, wheel, pan and limits; empty early days trimmed; one gesture set on every time chart.');
