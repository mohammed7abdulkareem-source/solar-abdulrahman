import test from 'node:test';
import assert from 'node:assert/strict';
import {profitBalanceReport,profitSplitDocument} from '../app/profit-balance-report.mjs';

const owner={ownerId:'owner',ownerName:'علي <مدير> & فادي',date:'2026-12-01'};
const other={ownerId:'second',ownerName:'آمنة',date:'2026-12-01'};
const balance={
 ownerId:'all',currency:'IQD',type:'all',from:'2026-12-01',to:'2026-12-13',remaining:900,
 period:{earned:1030.25,settled:400,available:630.25,adjustments:0},
 rows:[
  {...owner,key:'tx:1',kind:'system',value:1200.25,beneficiaryProfit:400.25,label:'اسم الزبون لا يظهر في الملخص'},
  {...owner,key:'tx:2',kind:'expense',value:-185},
  {...other,key:'tx:3',kind:'sale',value:-30,beneficiaryProfit:20},
  {...other,key:'tx:4',kind:'external_profit',value:45},
  {...other,key:'tx:5',kind:'sale',value:0,deleted:true,beneficiaryProfit:8000}
 ]
};

test('company summary prints signed invoice margins, net movements and each beneficiary, keeping the total with the last printed row',()=>{
 const html=profitSplitDocument(balance);
 assert.match(html,/2026-12-01 — 2026-12-13/);
 assert.match(html,/ضمن الشركة<\/span><strong><bdi[^>]*>750</);
 assert.match(html,/ضمن الزبون<\/span><strong><bdi[^>]*>420\.25</);
 assert.match(html,/مجموع ربح الفواتير<\/span><strong><bdi[^>]*>1,170\.25</);
 assert.match(html,/صافي ربح الشركة[^<]+<bdi[^>]*>1,030\.25</);
 assert.match(html,/علي &lt;مدير&gt; &amp; فادي/);
 assert.doesNotMatch(html,/<مدير>|اسم الزبون|8,000|900/);
 assert.match(html,/data-pdf-paginate data-pdf-keep-footer-with-row/);
 const values=row=>[...row.matchAll(/<bdi[^>]*>([^<]+)<\/bdi>/g)].map(match=>match[1]);
 const [first,second]=html.match(/<tbody>(.*?)<\/tbody>/)[1].split('</tr>');
 assert.deepEqual(values(first),['800','400.25','1,200.25','-185','1,015.25']);
 assert.match(second,/آمنة/);
 assert.deepEqual(values(second),['-50','20','-30','45','15']);
 assert.deepEqual(values(html.match(/<tfoot>(.*?)<\/tfoot>/)[1]),['750','420.25','1,170.25','-140','1,030.25']);
});

test('full company export uses the same summary once, distinct from the current balance',()=>{
 const full=profitBalanceReport({balance,scope:'company-period',ownerName:'الجميع',expenses:185,fx:0,externalProfit:45});
 assert.equal((full.match(/تفصيل الربح حسب المستخدم/g)||[]).length,1);
 assert.match(full,/الأرباح المتبقية بعد التسوية: <bdi[^>]+>900</);
 assert.match(full,/المسوّى من أرباح الفترة<\/span><strong><bdi[^>]+>400</);
 assert.ok(full.indexOf('مجموع ربح الفواتير')<full.indexOf('الرصيد الحالي'));
});

test('personal and incomplete ledgers cannot create a company summary',()=>{
 for(const bad of [null,{...balance,ownerId:'owner'},{...balance,type:'<img>'},{...balance,rows:[]},
  {...balance,rows:[{...balance.rows[0],value:1030.25,beneficiaryProfit:null}]}]){
  assert.equal(profitSplitDocument(bad),'');
 }
 const personal={...balance,ownerId:'owner',rows:[balance.rows[0]]};
 assert.doesNotMatch(profitBalanceReport({balance:personal,scope:'user-period',ownerName:'موظف'}),/ضمن الشركة|تفصيل الربح حسب المستخدم|آمنة/);
});

test('a filtered empty statement shows zeros and explains non-invoice movements',()=>{
 const html=profitSplitDocument({...balance,type:'system',period:{earned:0},rows:[]});
 assert.match(html,/المنظومات المغلقة/);
 assert.match(html,/لا توجد حركات ضمن هذه الفترة/);
 assert.match(html,/تدخل مصاريف الفترة/);
 assert.match(html,/صافي ربح الشركة[^<]+<bdi[^>]+>0</);
});
