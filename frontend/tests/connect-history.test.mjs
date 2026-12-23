import test from 'node:test';import assert from 'node:assert/strict';import {chronological,sensorReading} from '../lib/connect/history.ts';
test('replay order uses UTC not reception and excludes unknown clocks',()=>{const rows=[{utc_ms:'1760000000000'},{utc_ms:null},{utc_ms:'1750000000000'}];assert.deepEqual(chronological(rows,1770000000000),[rows[2],rows[0]]);});
test('four physical source channels and zero values',()=>{for(let c=0;c<4;c++)assert.deepEqual(sensorReading({rpm:0,sources:[c*256+42]},0),{value:0,channel:c+1,address:42,conflict:false});});
test('conflicts and invalid source addresses',()=>{assert.equal(sensorReading({rpm:100,sources:[254],conflicts:[true]},0).value,null);assert.equal(sensorReading({rpm:100,sources:[254]},0).channel,null);});
