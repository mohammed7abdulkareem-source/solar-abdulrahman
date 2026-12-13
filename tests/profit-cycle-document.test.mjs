import test from 'node:test';
import assert from 'node:assert/strict';
import {profitCycleDocument,profitCyclesDocument} from '../app/profit-cycle-document.mjs';

const cycle={kind:'approved',at:'2026-12-05T16:30:00Z',through:'2026-12-03',earned:10500.45,carried:400,adjustments:-300,available:10600.45};
const row={ownerId:'a',kind:'sale',cycleBucket:'earned',date:'2026-12-05T21:01:02Z',receiptNo:45,label:'زبون <&>',available:11000.45};
const balance={ownerId:'a',to:'2026-12-13',from:null,type:'all',cycle,period:{available:cycle.available},comparison:{companyEarned:666666},rows:[
 {...row,cycleBucket:'carried',label:'سابق',receiptNo:21,available:400},
 {...row,companyReceiptProfit:909090},
 {...row,kind:'expense',receiptRestricted:true,label:'محجوب',receiptNo:123456,available:-500},
 {...row,cycleBucket:'adjustments',kind:'personal_distribution',available:-300,receiptNo:null,label:null}
]};

test('personal cycle PDF separates the prior carry, new profit and adjustments, and uses Baghdad timestamps',()=>{
 const html=profitCycleDocument({balance,ownerName:'سفيان <script>'});
 for(const text of ['سفيان &lt;script&gt;','2026-12-03','2026-12-13','2026-12-06','00:01:02',
  '10,500.45','400','-300','10,600.45','+11,000.45','-500','#45','زبون &lt;&amp;&gt;','أثر حسابي','توزيع أرباح','ربح الجملة','مصاريف التشغيل','data-pdf-paginate'])
  assert.ok(html.includes(text),text);
 assert.doesNotMatch(html,/<script>|#21|محجوب|123456|666,666|909,090/);
});

test('empty cycles keep actual zero values, and mixed or filtered scopes cannot print a misleading total',()=>{
 const zero={kind:'beginning',at:null,through:null,earned:0,carried:0,adjustments:0,available:0};
 const print=override=>profitCycleDocument({balance:{...balance,...override},ownerName:'اسم'});
 const html=print({rows:[],cycle:zero,period:{available:0}});
 assert.match(html,/منذ البداية/);
 assert.match(html,/لا توجد حركات/);
 assert.match(html,/>0<\/bdi>/);
 for(const invalid of [{cycle:null},{type:'system'},{from:'2026-12-01'},{ownerId:'all'},{rows:[]},{rows:[{...row,ownerId:'b'}]}])assert.equal(print(invalid),'');
});

test('directory PDF aggregates signed user amounts without exposing company profits',()=>{
 const users=[
  {name:'سفيان & أشرف',cycle,period:{available:cycle.available},comparison:{companyEarned:587654}},
  {name:'عبدالرحمن',period:{available:-11000.44},cycle:{...cycle,kind:'reset',through:null,earned:-11000.44,carried:0,adjustments:0,available:-11000.44}}
 ];
 const html=profitCyclesDocument({users,to:balance.to});
 for(const text of ['سفيان &amp; أشرف','-11,000.44','-499.99','100','-399.99'])assert.ok(html.includes(text),text);
 assert.doesNotMatch(html,/587,654/);
 assert.equal(profitCyclesDocument({users:[{cycle:{...cycle,carried:null}}]}),'');
 assert.match(profitCyclesDocument({users:[],to:balance.to}),/لا يوجد مستخدمون/);
});
