import {readFile} from 'node:fs/promises';
import {marginPublicationState} from './margin-health.mjs';
import {MORNING_DEADLINE} from './market-health-core.mjs';
const read=async name=>JSON.parse(await readFile(new URL('../pages-data/history/'+name+'.json',import.meta.url),'utf8'));
const margin=await read('margin'),dates=(await read('market')).rows.map(r=>r[0]);
const state=marginPublicationState(margin.latest,dates),detail=margin.latest+' / 大盤 '+dates.at(-1);
if(state==='stale')throw Error('融資缺少已收盤交易日：'+detail);
console.log(state==='current'?'融資已是最新：'+detail:'融資等待公布：'+detail+'；翌晨 '+MORNING_DEADLINE+' 後仍缺才告警');
