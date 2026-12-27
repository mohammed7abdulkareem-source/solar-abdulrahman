import {cents,wholeDinar} from './profit-dashboard.mjs';

export const allocationNote='تُوزّع قيمة المنظومة ومصاريف الفاتورة بحسب الكلفة المثبّتة، أو بحسب الكمية إن كانت الكلفة صفراً. نستخدم أسعار سطور الجملة عند توفّرها. التوزيع على المواد تقديري، ومجموعه يطابق ربح الفواتير المسجّل قبل مصاريف التشغيل.';
const quantity=new Intl.NumberFormat('en-US',{maximumFractionDigits:6});
export const productQuantity=value=>quantity.format(value);
const moneyKeys=['sales','actual','basis','expenses','internal','customer','company','reconciliation'];
const positive=v=>Number.isFinite(v)&&v>0?v:0;
const sum=nums=>nums.reduce((a,b)=>a+b,0);

// Distribute integer hundredths, assigning each remaining hundredth to the
// largest remainder with a stable tie-break. Negative amounts retain their sign.
export function apportion(total,weights){
 if(!weights.length)return [];
 const safe=weights.map(positive),denom=sum(safe);
 const raw=safe.map(value=>Math.abs(total)*(denom?value/denom:1/safe.length));
 const result=raw.map(Math.floor);
 const rest=Math.abs(total)-sum(result);
 const order=raw.map((value,i)=>({i,fraction:value-result[i]})).sort((a,b)=>b.fraction-a.fraction||a.i-b.i);
 for(let n=0;n<rest;n++)result[order[n%order.length].i]++;
 return result.map(n=>n===0?0:n*Math.sign(total));
}

export function invoiceItems(row){
 const source=row.analysisItems?.length?row.analysisItems:[{qty:0,name:'فواتير بلا بنود مفصّلة',unassigned:true}];
 const quantities=source.map(item=>item.qty);
 const costs=source.map(item=>positive(item.actual));
 const weights=sum(costs)>0?costs:quantities;
 const billed=source.map(item=>positive(item.sales));
 const prescribed=source.map(item=>positive(item.basis));
 const sales=apportion(cents(row.sales),row.kind==='sale'&&sum(billed)>0&&source.every(item=>item.sales!=null)?billed:weights);
 const company=cents(row.margins.company),customer=cents(row.margins.customer);
 const actual=apportion(cents(row.actualMaterials??row.charges.materials),weights);
 const basis=apportion(sum(actual)+company-customer,sum(prescribed)>0&&source.every(item=>item.basis!=null)?prescribed:weights);
 const expenses=apportion(cents(row.charges.invoiceExpenses+row.charges.installation),weights);
 // Historical discounts and exchange differences stay reconciled to the ledger.
 const reconciled=apportion(company-sum(sales)+sum(actual)+sum(expenses),weights);
 return source.map((item,i)=>{
  const internal=basis[i]-actual[i],profit=sales[i]-actual[i]-expenses[i]+reconciled[i];
  return {item,row,qty:item.qty,sales:sales[i],actual:actual[i],basis:basis[i],expenses:expenses[i],
   internal,customer:profit-internal,company:profit,reconciliation:reconciled[i]};
 });
}

function groupId(item,byBrand){
 if(item.unassigned)return 'unassigned';
 if(byBrand)return 'brand:'+(item.brand?.trim().toLowerCase()||'');
 return item.id!=null?'id:'+item.id:'sku:'+JSON.stringify([item.name,item.code,item.brand]);
}
function blank(label){return {...label,qty:0,...Object.fromEntries(moneyKeys.map(key=>[key,0]))};}
function accumulate(target,line){
 target.qty+=line.qty;
 for(const key of moneyKeys)target[key]+=line[key];
}
function asDinars(source){
 const copy={...source};
 for(const k of moneyKeys)copy[k]=source[k]/100;
 return copy;
}

export function productGroups(rows,byBrand=false){
 if(rows.some(r=>r.incomplete||!r.charges||r.margins?.company==null||r.margins?.customer==null||!Array.isArray(r.analysisItems)))return null;
 const groups=new Map();
 for(const row of rows)for(const line of invoiceItems(row)){
  const {item}=line,id=groupId(item,byBrand);
  const name=item.name?.trim()||'مادة دون اسم',brand=item.brand?.trim()||'دون علامة تجارية';
  if(!groups.has(id))groups.set(id,blank({id,title:byBrand&&!item.unassigned?brand:name,
   subtitle:byBrand?'':[item.code,brand].filter(Boolean).join(' · '),receipts:new Map()}));
  const group=groups.get(id);
  accumulate(group,line);
  if(!group.receipts.has(row.key))group.receipts.set(row.key,blank({row}));
  accumulate(group.receipts.get(row.key),line);
 }
 return [...groups.values()].map(group=>({...asDinars(group),receipts:[...group.receipts.values()].reverse().map(asDinars)}));
}

export function productSummary(groups){
 const totals=blank({});
 for(const group of groups){
  totals.qty+=group.qty;
  for(const key of moneyKeys)totals[key]+=cents(group[key]);
 }
 return asDinars(totals);
}

const escape=text=>String(text??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function productsDocument(groups,{title,byBrand,ownerName,period,query,saleLabel,personal}){
 const format=n=>'<bdi dir="ltr">'+wholeDinar(n)+'</bdi>';
 const fields=personal?['sales','basis','expenses','customer']:['sales','actual','expenses','internal','customer','company'];
 const headings=personal?['المبيعات','المقرّر','المصاريف','ربح المستخدم']:['المبيعات','الكلفة','المصاريف','ضمن الشركة','ضمن الزبون','ربح الفواتير'];
 const line=(g,label)=>'<tr><td>'+label+'</td><td><bdi>'+productQuantity(g.qty)+'</bdi></td>'+fields.map(k=>'<td>'+format(g[k])+'</td>').join('')+'</tr>';
 return '<section data-pdf-flow><p>'+[ownerName,period,saleLabel,query?'البحث · '+query:''].filter(Boolean).map(escape).join(' · ')+'</p>'+
  '<p>'+allocationNote+'</p><p>المبالغ بأقرب دينار عراقي · '+escape(title)+'</p>'+
  '<table style="table-layout:fixed;font-size:12px;overflow-wrap:anywhere"><thead><tr><th style="width:21%">'+(byBrand?'العلامة':'المادة')+
  '</th><th style="width:8%">الكمية</th>'+headings.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+
  groups.map(g=>line(g,escape(g.title)+(g.subtitle?'<br><small>'+escape(g.subtitle)+'</small>':''))).join('')+
  line(productSummary(groups),'<b>المجموع</b>')+'</tbody></table></section>';
}
