'use client';
import {priceBasisNote,profitChannels} from './profit-insights.mjs';
import {companyMovementTotals} from './company-profit-figures.mjs';
import AppIcon from './app-icons';
import {InsightMoney,PrintStatement} from './profit-cycle';
import {profitSplitDocument} from './profit-balance-report.mjs';

export function CompanyMargins({split,balance,a4,lifetime}){
 if(!split)return <p role="alert" className="accountAlert error">تعذّرت مطابقة جزأي الربح مع سجل الشركة. حدّث التقرير قبل الطباعة.</p>;
 const {expenses,fx,externalProfit}=companyMovementTotals(balance.rows.filter(row=>!row.deleted));
 const movements=[['مصاريف التشغيل',-expenses],['الأرباح الخارجية',externalProfit],['فرق الصرف المحقّق',fx]];
 const range=(balance.from||'البداية')+' — '+balance.to;
 return <section className="marginPaper" aria-label="ربح الشركة من الفواتير">
  <div className="marginNet" data-negative={split.net<0}>
   <div>
    <span><AppIcon name="building" size={17}/>المحصلة النهائية</span>
    <h2>{lifetime?'صافي ربح الشركة منذ البداية':'صافي ربح الشركة خلال الفترة'}</h2>
   </div>
   <InsightMoney id="profit-period-earned" value={split.net}/>
   <small><bdi>{range}</bdi> · {balance.type==='sale'?'الجملة':balance.type==='system'?'المنظومات المغلقة':'الجملة والمنظومات المغلقة'}</small>
  </div>
  <div className="marginHead"><h2>ربح الفواتير</h2><span>{split.count} فاتورة</span></div>
  <div className="marginLegs">
   <article><h3><AppIcon name="building" size={18}/>ضمن الشركة</h3>
    <InsightMoney id="margin-internal" value={split.internal}/><p>السعر المقرّر للمستخدم مطروحاً منه كلفة المواد الفعلية.</p>
   </article>
   <article><h3><AppIcon name="user" size={18}/>ضمن الزبون</h3>
    <InsightMoney id="margin-customer" value={split.customer}/><p>سعر البيع بعد خصم السعر المقرّر ومصاريف الفاتورة والتنصيب المعتمدة على الشركة.</p>
   </article>
  </div>
  <dl className="marginSummary">
   <div><dt>مجموع ربح الفواتير</dt><dd><InsightMoney id="margin-invoices" value={split.invoices}/></dd></div>
  </dl>
  <details className="marginMovement">
   <summary><span><AppIcon name="chevron" size={16}/>صافي الحركات الأخرى</span><InsightMoney id="margin-other" value={split.other}/></summary>
   <dl>{movements.map(([name,amount])=><div key={name}><dt>{name}</dt><dd><InsightMoney value={amount}/></dd></div>)}</dl>
  </details>
  <p className="marginNote">تجمع المحصلة ربح الفواتير وصافي الحركات الأخرى. تُعرض تسويات المستخدمين بشكل مستقل.</p>
  <PrintStatement title="ملخص أرباح الشركة" makeHtml={()=>a4('ملخص أرباح الشركة',profitSplitDocument(balance),'')}/>
 </section>;
}

export function OwnerMargins({split,onOpen,disabled}){
 if(!split)return null;
 return <section className="marginOwners" aria-label="مساهمة كل مستخدم في أرباح الشركة">
  <div className="marginHead"><h2>ربح الشركة حسب المستخدم</h2><AppIcon name="users" size={22}/></div>
  {split.users.length===0?<p>لا توجد حركات ضمن الفترة.</p>:<div className="marginRoster">
   <div className="marginRosterHeader" aria-hidden="true"><span>صاحب الربح</span><span>ضمن الشركة</span><span>ضمن الزبون</span><span>المجموع</span><span>حركات أخرى</span><span>الصافي</span></div>
   {split.users.map(user=><button type="button" key={user.id} className="marginPerson" disabled={disabled} onClick={()=>onOpen(user)} aria-label={'تفاصيل أرباح '+user.name}>
    <span className="marginPersonIdentity"><b>{user.name}</b><small>{user.count} فاتورة</small></span>
    {[['ضمن الشركة','internal'],['ضمن الزبون','customer'],['مجموع الفواتير','invoices'],['حركات أخرى','other'],['الصافي','net']].map(([label,key])=>
     <span key={key} className={'marginCol '+key}><small>{label}</small><InsightMoney value={user[key]}/></span>)}
    <AppIcon name="arrow" size={16}/>
   </button>)}
  </div>}
 </section>;
}

export function ChannelMargins({balance}){
 const channels=profitChannels(balance);
 if(!channels.length)return null;
 const comparison=channels.every(row=>row.company!==null);
 return <section className="profitChannels" aria-label="تفصيل ربح الفواتير حسب نوع البيع">
  <h2>ربح الفواتير حسب نوع البيع</h2>
  <div className="profitChannelsList">{channels.map(row=><article data-profit-channel={row.kind} key={row.kind}>
   <header><h3>{row.label}</h3><span>{row.count} فاتورة</span></header>
   <dl>
    {comparison&&<div><dt>فرق سعر المواد</dt><dd><InsightMoney value={row.internal}/></dd></div>}
    <div><dt>{comparison?'ربح المستخدم':'ربحي المعتمد'}</dt><dd><InsightMoney value={row.customer}/></dd></div>
    {comparison&&<div><dt>ربح الشركة</dt><dd><InsightMoney value={row.company}/></dd></div>}
   </dl>
  </article>)}</div>
  <p>{priceBasisNote}</p>
 </section>;
}
