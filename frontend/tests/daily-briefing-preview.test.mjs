import test from 'node:test';
import assert from 'node:assert/strict';
import { dailyBriefing } from '../lib/assistant/daily-briefing.ts';
test('briefing preserves priority, zero, unavailable and partial counts',()=>{
 const groups=[{kind:'overdue',count:4,rows:[{}]},{kind:'completion_review',count:0,rows:[]},{kind:'charge_review',count:null,rows:[]}];
 assert.deepEqual(dailyBriefing(groups),[{kind:'completion_review',count:0,loaded:0},{kind:'charge_review',count:null,loaded:0},{kind:'overdue',count:4,loaded:1}]);
});
test('briefing rejects duplicate or inconsistent counts and omits absent categories',()=>{
 assert.deepEqual(dailyBriefing([{kind:'overdue',count:0,rows:[{}]},{kind:'late_orders',count:1,rows:[]},{kind:'late_orders',count:1,rows:[]}]),[{kind:'overdue',count:null,loaded:0},{kind:'late_orders',count:null,loaded:0}]);
});
