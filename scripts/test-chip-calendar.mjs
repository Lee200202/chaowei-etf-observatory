// The 0050 split halt (2025-06-11 to 06-17) must not hide those sessions for the other ETFs again.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {missingChipDays} from './chips-core.mjs';
const halt=['2025-06-11','2025-06-12','2025-06-13','2025-06-16','2025-06-17'];
const read=f=>JSON.parse(fs.readFileSync(f,'utf8')).rows.map(r=>r[0]);
const sessions=read('pages-data/history/market.json'),etf50=read('pages-data/chips/0050.json'),etf56=read('pages-data/chips/0056.json');
assert.ok(halt.every(d=>!etf50.includes(d)),'0050 itself did not trade');
assert.deepEqual(missingChipDays(sessions,[etf50,etf50]),[...halt].reverse(),'the halt is found although 0050 never traded');
assert.deepEqual(missingChipDays(sessions,[etf50,etf56]),[],'every market session is saved now');
assert.deepEqual(missingChipDays(sessions,[etf50,etf50],new Set(halt)),[],'days already fetched are not asked again');
console.log('PASS chip calendar: the 0050 split halt no longer hides five sessions; every market session is saved.');
