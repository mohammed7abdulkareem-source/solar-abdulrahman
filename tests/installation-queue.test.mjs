import test from 'node:test';
import assert from 'node:assert/strict';
import {installationBuckets,installationSearch,matchesInstallationFilters,appointmentLabel} from '../app/installation-queue.mjs';

const day='2026-12-13';
const job={id:37411,receiptNo:74,party:'أحمد',customerPhone:'0770-456-7777',customerAddress:'بغداد',
 installerId:'A',installerName:'صفاء',responsibleName:'آدم',installDate:'2026-12-12',installTime:'09:30',
 installationStatus:'pending',warehouseStatus:'ready'};

test('search combines names, dates, phones and exact receipt numbers using Arabic or Western digits',()=>{
 assert.ok(installationSearch('صفاء بغداد #٧٤ ٠٧٧٠٤٥٦ احمد')(job));
 assert.ok(installationSearch('ادم ٢٠٢٦-١٢-١٢')(job));
 assert.ok(!installationSearch('#٧')(job));
 assert.ok(!installationSearch('#37411')(job));
 assert.ok(!installationSearch('بغداد خليل')(job));
});
test('calendar and queue distinguish unassigned, future, overdue, returned, warehouse and finished work',()=>{
 const match=(filters,patch={})=>matchesInstallationFilters({...job,...patch},filters,day);
 assert.ok(match({engineer:'A',stage:'overdue',day:job.installDate}));
 assert.ok(!match({engineer:'B'}));
 assert.ok(match({engineer:'none'},{installerId:null}));
 assert.ok(!match({stage:'overdue'},{installationStatus:'closed'}));
 assert.ok(!match({stage:'overdue'},{installTime:null}));
 assert.ok(match({stage:'upcoming'},{installDate:'2026-12-14'}));
 assert.ok(match({stage:'ready'}));
 assert.ok(match({stage:'waiting'},{warehouseStatus:'pending'}));
 assert.ok(match({stage:'flexible'},{installTime:null,installDate:null}));
 assert.ok(!match({day:job.installDate},{installTime:null}));
 assert.ok(match({stage:'returned'},{installationStatus:'in_progress',installationReview:{status:'returned'}}));
 assert.ok(!match({stage:'returned'},{installationReview:{status:'returned'}}));
 assert.match(appointmentLabel(job,day),/مرحّل/);
 assert.doesNotMatch(appointmentLabel({...job,installationStatus:'closed'},day),/مرحّل/);
});

test('the installation queue can look up the actual product and combine it with an engineer and dispatch stage',()=>{
 const assigned={...job,items:[{name:'16KW/314AH',brand:'FULLMAX',qty:3}]};
 assert.ok(installationSearch('صفاء 16kw fullmax')(assigned));
 assert.ok(!installationSearch('صفاء 16kw fullmax')(job));
 assert.ok(!installationSearch('16kw #٧')(assigned));
 assert.ok(matchesInstallationFilters(assigned,{engineer:'A',stage:'ready'},day));
 assert.ok(!matchesInstallationFilters(assigned,{engineer:'A',stage:'waiting'},day));
 assert.ok(!matchesInstallationFilters(assigned,{engineer:'B',stage:'ready'},day));
});

test('installation views are disjoint across dispatch, returned reports, review without an engineer and closure',()=>{
 const waiting={...job,installerId:null,warehouseStatus:'pending'};
 const correcting={...job,installationStatus:'in_progress',installationReview:{status:'returned'}};
 const reviewing={...job,installationStatus:'completed'};
 const direct={...job,installerId:null,canManage:true,canCloseFile:true};
 const closed={...direct,installationStatus:'closed'};
 const jobs=[waiting,correcting,reviewing,direct,closed];
 assert.deepEqual(installationBuckets(jobs),{active:[waiting,correcting],review:[reviewing,direct],closed:[closed],all:jobs});
 const filter=stage=>jobs.filter(row=>matchesInstallationFilters(row,{stage},day));
 assert.deepEqual(filter('expenses'),[direct]);
 assert.deepEqual(filter('pending'),[waiting,direct]);
 assert.deepEqual(filter('in_progress'),[correcting]);
 assert.deepEqual(filter('completed'),[reviewing]);
 assert.deepEqual(filter('today'),[waiting,correcting,direct]);
});
