import {readdir,readFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import vm from 'node:vm';
for(const name of await readdir('scripts')){
  if(!name.endsWith('.mjs'))continue;
  const r=spawnSync(process.execPath,['--check','scripts/'+name],{encoding:'utf8'});
  if(r.status!==0)throw Error(name+'\n'+r.stderr);
}
for(const name of await readdir('gas-src')){
  if(name.endsWith('.gs'))new vm.Script(await readFile('gas-src/'+name,'utf8'),{filename:name});
}
await import('./test-action-health.mjs');
await import('./test-market-session-health.mjs');
await import('./test-intraday-recovery.mjs');
await import('./test-holiday-outage.mjs');await import('./test-cloud-repair.mjs');await import('./test-chip-calendar.mjs');await import('./test-history-revision.mjs');await import('./test-holders-backfill.mjs');
await import('./test-bank-recovery.mjs');
await import('./test-closing-recovery.mjs');
await import('./test-publication-wait.mjs');
await import('./test-repair-collision.mjs');
await import('./test-nightly.mjs');await import('./test-chart-zoom.mjs');await import('./test-bridge.mjs');
console.log('Pipeline JavaScript / Apps Script syntax passed');
