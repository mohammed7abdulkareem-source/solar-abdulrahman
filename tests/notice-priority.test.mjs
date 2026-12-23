import {test} from 'node:test';
import assert from 'node:assert/strict';
import {noticePriority,noticeSections,createAlertFilter} from '../app/notice-priority.mjs';
import {announcementTarget,matchRecipients} from '../app/announcement-audience.mjs';

const a='00000000-0000-0000-0000-000000000001', b='00000000-0000-0000-0000-000000000002';
const users=[{id:a,type:'warehouse',name:'خالد'},{id:b,type:'office',name:'أحمد ناصر'}];
test('named announcements accept only explicit directory entries with a stable, unique target',()=>{
 assert.equal(announcementTarget('group','office',[a],users),'office');
 assert.equal(announcementTarget('group','admins',[],[]),'admins');
 assert.equal(announcementTarget('names','all',[a],users),'selected:'+a);
 assert.equal(announcementTarget('names','all',[b,a,b],users),'selected:'+a+','+b);
 assert.equal(announcementTarget('names','all',[],users),null);
 assert.equal(announcementTarget('names','all',[a,b],[users[0]]),null);
 assert.equal(announcementTarget('names','all',[a,'all'],users),null);
 assert.equal(announcementTarget('group','anything',[],users),null);
 assert.deepEqual(matchRecipients(users,'احمَد اداري'),[users[1]]);
 assert.deepEqual(matchRecipients(users,'مخزن'),[users[0]]);
});

function notice(id,event,seconds=0,other={}){
 return {id,event,title:'جديد',body:'محتوى',created_at:new Date(1700000000000+1000*seconds).toISOString(),...other};
}
test('an identical linked notification or announcement is collapsed with its full history accessible',()=>{
 const a=notice(1,'admin_message',93),b=notice(2,'admin_message',83),c=notice(3,'admin_message',0);
 const d=notice(4,'warehouse_new',44,{job_id:1});
 const e={...d,id:5,job_id:2};
 const read=notice(8,'cash_rejected',0,{read_at:123});
 const groups=noticeSections([a,a,b,c,d,e,read,{...d,id:6},notice(7,'completed')]);
 assert.deepEqual(groups.map(g=>g.key),['action','important','updates','read']);
 assert.deepEqual(groups.map(g=>g.count),[3,3,1,1]);
 assert.equal(groups[0].entries.length,2);
 assert.deepEqual(groups[0].entries[0].copies.map(r=>r.id),[6]);
 assert.deepEqual(groups[1].entries[0].copies,[b]);
 assert.equal(groups[1].entries[1].row,c);
 assert.equal(noticeSections([read],8)[0].key,'important');
 assert.equal(noticePriority({...a,title:'تحديث عبدالرحمن سولار 4.3.0'}),'updates');
});
test('sound and banners surface pending tasks first, suppress repeats but never merge separate stock receipts',()=>{
 const filter=createAlertFilter(),a=notice(1,'purchase_received'),b=notice(2,'purchase_received');
 const c=notice(3,'admin_message'),d=notice(4,'profit_transfer_requested',0,{profit_transfer_request_id:15});
 assert.deepEqual(filter([a,b,c,d]).map(r=>r.id),[4,3,1,2]);
 assert.deepEqual(filter([{...c,id:5},{...d,id:6}]),[]);
 assert.equal(filter([{...d,id:7,details:{new:true}}]).length,1);
 assert.equal(filter([notice(8,'admin_message',90)]).length,1);
});
