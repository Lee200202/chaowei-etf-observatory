import assert from 'node:assert/strict';
import {triage,guard} from './cloud-repair.mjs';
const now=new Date('2027-01-02T01:10:00Z');
const run=(id,h,conclusion,status='completed')=>({id,created_at:new Date(+now-h*3600000).toISOString(),conclusion,status,event:'schedule'});
const one=(runs,handled='',state='active',file='refresh-taifex.yml')=>triage([{file,name:'x',state,runs}],handled,now).map(i=>i.kind);
assert.deepEqual(one([run(53175028232,8,'failure'),run(53162526380,10,'failure'),run(53008696006,32,'success')]),['未恢復'],'the 2027-01-01 TAIFEX failures');
assert.deepEqual(one([run(53175028232,8,'failure'),run(53008696006,32,'success')],'| 53175028232 |'),[],'a logged run is not handled twice');
assert.deepEqual(one([run(1111111111,2,'success'),run(2222222222,8,'failure')]),[],'one blip that recovered is ignored');
assert.deepEqual(one([run(1111111111,2,'success'),run(2222222222,8,'failure'),run(3333333333,30,'timed_out')]),['反覆發生']);
assert.deepEqual(one([run(1111111111,1,'skipped'),run(2222222222,2,null,'in_progress'),run(3333333333,8,'failure')]),['未恢復'],'skipped or running does not count as recovery');
assert.deepEqual(one([run(1111111111,2,'success'),run(2222222222,200,'failure'),run(3333333333,201,'failure')]),[],'older than seven days');
assert.deepEqual(one([run(1111111111,40,'success')],'','active','nightly-update.yml'),['沒有執行'],'a silent schedule is a fault');
assert.deepEqual(one([run(1111111111,2,'success')],'','disabled_inactivity'),['已停用']);
const ok=[['M','scripts/update-vix.mjs'],['A','scripts/test-new.mjs'],['M','.github/workflows/refresh-vix.yml'],['M','planning/雲端修復紀錄.md']];
assert.deepEqual(guard(ok.map(([status,path])=>({status,path}))),[]);
for(const [status,path] of [['M','firestore.rules'],['M','gas-src/Store.gs'],['M','pages-src/identity-layer.js'],['M','pages-data/fx.json'],['M','docs/data/fx.json'],
  ['M','scripts/test-nightly.mjs'],['D','scripts/test-nightly.mjs'],['M','scripts/cloud-repair.mjs']])assert.equal(guard([{status,path}]).length,1,status+' '+path);
console.log('PASS cloud repair: unhandled, recovered, recurring, logged, silent and disabled workflows; protected files and existing tests cannot be changed.');
