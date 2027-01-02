import assert from 'node:assert/strict';
import {missingHolderWeeks,mergeHolders} from './holders-core.mjs';
const list=[{code:'0050',listingDate:'2003-06-30'},{code:'00415A',listingDate:'2026-10-20'},{code:'0051',listingDate:null}],old=[['2026-10-16','0050',1,1,1,1]];
assert.deepEqual(missingHolderWeeks(['20261022','20261016'],list,old),[['20261016','0051'],['20261022','0050'],['20261022','00415A'],['20261022','0051']],'oldest first, saved and unlisted weeks skipped');
assert.deepEqual(missingHolderWeeks(['20261022','20261016'],list,old,['2026-10-16']),[['20261016','0051']]);
const merged=mergeHolders(old,[['2026-10-16','0050',9,9,9,9],['2026-10-08','0051',2,2,2,2]]);
assert.deepEqual(merged,[['2026-10-08','0051',2,2,2,2],['2026-10-16','0050',1,1,1,1]],'saved rows are never replaced');
console.log('PASS holders backfill: oldest first, no weeks before listing, saved rows kept.');
