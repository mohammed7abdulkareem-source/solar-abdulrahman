import test from 'node:test';
import assert from 'node:assert/strict';
import {releaseNotice} from '../app/release-notice.mjs';
import {searchNotifications} from '../app/notification-history-data.mjs';

const update={
 event:'admin_message',title:'تحديث عبدالرحمن سولار 4.1.56',
 body:'• متابعة تجهيز المخزن\n• اختيار مهندسي التنصيب\n• مراجعة المصاريف وإغلاق الملف'
};

test('release notices retain all plain-text highlights including long and mixed-direction content',()=>{
 const heading='تحديث عبدالرحمن سولار';
 assert.deepEqual(releaseNotice(update),{heading,version:'4.1.56',
  highlights:['متابعة تجهيز المخزن','اختيار مهندسي التنصيب','مراجعة المصاريف وإغلاق الملف']});
 const long='✓ '+ 'ملف '.repeat(150)+'المنظومة';
 const text='<b>10KW</b> & 15KW';
 const changed={...update,title:heading+' 14.22.105',body:' \r\n • '+long+'\r\n\r•'+text+'\n'};
 assert.deepEqual(releaseNotice(changed),{heading,version:'14.22.105',highlights:[long,text]});
 assert.deepEqual(releaseNotice({...changed,read_at:'2026-12-19'}),releaseNotice(changed));
});

test('ordinary announcements, operational events and malformed releases retain their original cards',()=>{
 for(const notice of [null,{}, {...update,event:'purchase_received'}, {...update,event:'warehouse_new'},
  {...update,title:'تحديث أسعار المفرد 4.1.56'}, {...update,title:'تحديث عبدالرحمن سولار 4.1'},
  {...update,title:update.title+' اليوم'}, {...update,title:null},{...update,body:'  •  \n'}, {...update,body:['نص']}
 ])assert.equal(releaseNotice(notice),null);
});

test('inbox history finds a release by version and by text from its last line',()=>{
 const rows=[{event:'admin_message',title:'تحديث',body:'بيان إداري'},update];
 for(const query of ['4.1.56','المصاريف','4.1.56 إغلاق'])assert.deepEqual(searchNotifications(rows,query),[update]);
});
