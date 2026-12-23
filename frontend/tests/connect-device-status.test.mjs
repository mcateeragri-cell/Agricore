import test from 'node:test';
import assert from 'node:assert/strict';
import {deviceStatus,storagePercent} from '../lib/connect/device-status.ts';
const now=Date.parse('2026-12-23T12:00:00Z');
test('disabled overrides health; absent report is distinct',()=>{assert.equal(deviceStatus(false,new Date(now).toISOString(),now),'Disabled');assert.equal(deviceStatus(true,null,now),'Awaiting health report');});
test('health freshness boundary and invalid clocks',()=>{assert.equal(deviceStatus(true,new Date(now-180000).toISOString(),now),'Reporting');assert.equal(deviceStatus(true,new Date(now-180001).toISOString(),now),'Health report overdue');assert.equal(deviceStatus(true,'bad',now),'Unknown');assert.equal(deviceStatus(true,new Date(now+60001).toISOString(),now),'Unknown');});
test('storage preserves zero and rejects impossible values',()=>{assert.equal(storagePercent(0,100),0);assert.equal(storagePercent(95,100),95);assert.equal(storagePercent(101,100),null);assert.equal(storagePercent(null,100),null);assert.equal(storagePercent(0,0),null);});
