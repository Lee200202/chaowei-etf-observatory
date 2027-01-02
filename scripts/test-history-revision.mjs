// TWSE corrected the 00403A volume of 2026-12-15 after it was saved; the updater never looked back.
import assert from 'node:assert/strict';
import {reviseBar} from './history-core.mjs';
const make=(adjustments=[])=>({adjustments,rows:[['2026-12-14',7.5,7.63,7.43,7.44,125099730],['2026-12-15',7.36,7.45,7.17,7.24,83528735]]});
const official=[7.36,7.45,7.17,7.24,86028735];
let s=make();assert.deepEqual(reviseBar(s,'2026-12-15',official),[7.36,7.45,7.17,7.24,83528735]);
assert.deepEqual(s.rows[1],['2026-12-15',...official]);assert.equal(reviseBar(s,'2026-12-15',official),null,'unchanged the second time');
assert.equal(reviseBar(s,'2026-12-16',official),null);assert.equal(s.rows.length,2,'a missing day is not added here');
s=make([{date:'2026-12-16',factor:4}]);reviseBar(s,'2026-12-15',[29.44,29.8,28.68,28.96,86028735]);
assert.deepEqual(s.rows[1],['2026-12-15',7.36,7.45,7.17,7.24,86028735],'prices rescaled by a later split stay');
assert.equal(reviseBar(make(),'2026-12-15',[7.36,7.45,7.17,7.24,null]),null,'an incomplete answer changes nothing');
console.log('PASS history revision: late exchange corrections replace the saved bar only.');
