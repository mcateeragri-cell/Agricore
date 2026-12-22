import { test } from 'node:test';
import assert from 'node:assert/strict';
import { workdayGroup, sortWorkday, matchWorkday, localDay, shiftWorkday, validWorkday, validPartQuantity, isTerminalJob, offlineDraftAllowed } from '../lib/technician-workday.ts';
const job=(id,status,assignment,patch={})=>({assignmentId:id,jobId:id,jobNumber:'JOB-'+id,status,assignmentStatus:assignment,scheduledStart:'2026-12-19T09:00:00Z',scheduledEnd:'2026-12-19T10:00:00Z',customer:{name:'Hill Farm'},machine:{displayName:'Kuhn mower'},...patch});
test('terminal job status overrides a stale active assignment',()=>{
 assert.equal(workdayGroup(job('a','invoiced','in_progress')),'done');
 assert.equal(workdayGroup(job('b','cancelled','travelling')),'cancelled');
 assert.equal(workdayGroup(job('c','open','completed')),'done');
 assert.equal(workdayGroup(job('d','open','travelling')),'active');
 assert.equal(workdayGroup(job('e','open','scheduled')),'upcoming');
});
test('workday sorts working, travelling, upcoming, done; retains all active assignments',()=>{
 const list=[job('1','completed','in_progress'),job('2','open','scheduled'),job('3','open','travelling'),job('4','in_progress','in_progress'),job('5','open','confirmed')];
 assert.deepEqual(sortWorkday(list).map(j=>j.assignmentId),['4','3','5','2','1']);
 assert.equal(list[0].assignmentId,'1');
});
test('search finds customer, machine and job reference without altering records',()=>{
 const j=job('123','open','scheduled');assert.equal(matchWorkday(j,' KUHN '),true);assert.equal(matchWorkday(j,'hill farm'),true);assert.equal(matchWorkday(j,'job-123'),true);assert.equal(matchWorkday(j,'New Holland'),false);
});
test('calendar shifts across month, year and leap day correctly',()=>{
 assert.equal(shiftWorkday('2026-12-31',1),'2027-01-01');assert.equal(shiftWorkday('2024-03-01',-1),'2024-02-29');assert.equal(localDay(new Date(2026,11,19,12)), '2026-12-19');
 assert.equal(validWorkday('2026-02-29'),false);assert.equal(validWorkday('2024-02-29'),true);assert.equal(validWorkday('2026-13-01'),false);
});
test('quantity is positive finite and within known stock; fractional quantities allowed',()=>{
 for(const q of ['',' ','0','-1','NaN','Infinity','abc','4'])assert.equal(validPartQuantity(q,3),false);
 assert.equal(validPartQuantity('1.5',3),true);assert.equal(validPartQuantity('3',3),true);assert.equal(validPartQuantity('1',NaN),false);
});
test('workflow detects completed, cancelled, submitted and invoiced records',()=>{
 for(const [status,assignment,completion] of [['closed','confirmed',''],['cancelled','scheduled',''],['open','completed',''],['invoiced','working',''],['open','confirmed','submitted'],['open','confirmed','approved']])assert.equal(isTerminalJob(status,assignment,completion),true);
 assert.equal(isTerminalJob('open','confirmed','draft'),false);
});

test('offline writes only allow deliberately saved draft or checklist',()=>{
 const root='/api/technician/jobs/job-id';
 assert.equal(offlineDraftAllowed(root+'/complete','POST',{action:'save_draft'}),true);
 assert.equal(offlineDraftAllowed(root,'PATCH',{action:'update_service_checklist'}),true);
 for(const [path,method,body] of [[root+'/complete','POST',{action:'submit'}],[root,'PATCH',{action:'start_labour'}],[root+'/parts','POST',{action:'save_draft'}],[root+'/travel','POST',{action:'start'}],[root+'/photos','DELETE',null],['/api/assistant','POST',{action:'save_draft'}]])assert.equal(offlineDraftAllowed(path,method,body),false);
});
