import test from 'node:test';import assert from 'node:assert/strict';import {faultSummary,gpsHistory,distanceKm} from '../lib/connect/insights.ts';
const row=(t,payload)=>({utc_ms:String(t),payload,boot_id:'1',sequence:'1',received_at:''});const t=1730000000000;const fault={can_channel:4,source_address:3,spn:100,fmi:1};
test('fault replay uses recorded time and separates ECUs',()=>{const f=faultSummary([row(t+1000,{...fault,event:'cleared'}),row(t,{...fault,event:'new'}),row(t,{...fault,source_address:4,event:'new'})]);assert.equal(f.length,2);assert.equal(f[0].latest,'cleared');assert.equal(f[0].count,2);});
test('unknown fault time is uncertain',()=>assert.equal(faultSummary([row(0,{...fault,event:'new'})])[0].uncertain,true));
test('GPS excludes gaps and impossible speeds',()=>{const g=gpsHistory([row(t,{latitude:54,longitude:-6}),row(t+60000,{latitude:54.001,longitude:-6}),row(t+600000,{latitude:54.002,longitude:-6})]);assert.equal(g.segments,1);assert.equal(g.gaps,1);assert.ok(g.km>0.1&&g.km<0.12);});
test('distance and zero coordinates',()=>{assert.equal(distanceKm({lat:0,lon:0},{lat:0,lon:0}),0);assert.equal(gpsHistory([row(t,{latitude:0,longitude:0})]).fixes.length,1);});
