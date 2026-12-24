import test from 'node:test';import assert from 'node:assert/strict';import {validFence,transitions} from '../lib/connect/geofence.ts';
const f={latitude:0,longitude:0,radius_m:100};
test('boundary validation preserves zero coordinates',()=>{assert.equal(validFence(f),true);assert.equal(validFence({...f,radius_m:0}),false);assert.equal(validFence({...f,latitude:91}),false);});
test('transitions use chronological fixes and ignore boundary jitter',()=>{assert.deepEqual(transitions(f,[{lat:0,lon:.002,t:60000},{lat:0,lon:0,t:0},{lat:0,lon:.0009,t:30000}]),[{t:60000,event:'exit'}]);});
test('gaps do not invent transitions',()=>{assert.deepEqual(transitions(f,[{lat:0,lon:0,t:0},{lat:0,lon:.002,t:400000}]),[]);});
