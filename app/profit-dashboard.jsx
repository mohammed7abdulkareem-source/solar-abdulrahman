'use client';
import {useMemo} from 'react';
import AppIcon from './app-icons';
import {wholeDinar,percentText,metricTitle,profitDashboard} from './profit-dashboard.mjs';
import {PrintStatement} from './profit-cycle';
import {profitSplitDocument} from './profit-balance-report.mjs';
import {OwnerMargins,ChannelMargins} from './profit-split';
import ProfitTrend from './profit-trend';

export const reports=[
 ['customers','الزبائن','users'],['receipts','الفواتير','receipt'],['systems','المنظومات','sun'],
 ['materialsList','المواد','package'],['brands','العلامات التجارية','tag'],['sales','المبيعات والتحويل','exchange'],
 ['movements','المصاريف والحركات','wallet'],['settled','التسويات والتوزيع','coins'],['export','طباعة التقرير','printer']
];
const glyphs={sales:'receipt',materials:'package',expenses:'banknote',distributed:'coins',remaining:'wallet'};
export function DashboardNumber({value,percent=false,id}){
 return <strong data-testid={id} className="pdNumber" data-loss={value<0}>
  <bdi dir="ltr">{percent?percentText(value):wholeDinar(value)}</bdi>
  {!percent&&value!=null&&<small>د.ع</small>}
 </strong>;
}

function DashboardMetric({metric,values,open,subtitle}){
 const value=values[metric],heading=metricTitle(metric,values.company);
 return <button type="button" className="pdTile" data-metric={metric} disabled={value==null} onClick={()=>open(metric)}>
  <span className="pdLabel">{glyphs[metric]&&<AppIcon name={glyphs[metric]} size={17}/>}{heading}<AppIcon name="chevron" size={15}/></span>
  <DashboardNumber value={value} id={metric==='remaining'?'profit-current-balance':'profit-'+metric}/>
  {subtitle&&<small>{subtitle}</small>}
 </button>;
}

export function ProfitHome({balance,rows,ownerName,onOpen,onReport,onUser,a4}){
 const values=useMemo(()=>profitDashboard(balance,rows),[balance,rows]);
 const {company,split,remaining,net,margin,count,complete}=values;
 const metric=(key,subtitle)=> <DashboardMetric key={key} values={values} metric={key} open={onOpen} subtitle={subtitle}/>;
 const period=(balance.from||'البداية')+' — '+balance.to;
 return <div className="pdHome">
  <section className="pdHero" aria-label="حصيلة الأرباح">
   <button type="button" data-metric="net" onClick={()=>onOpen('net')}>
    <span className="pdLabel"><AppIcon name="chart" size={19}/>{company?'صافي ربح الشركة':'صافي ربح المستخدم'}<AppIcon name="chevron" size={17}/></span>
    <DashboardNumber value={net} id="profit-period-earned"/>
    <span><bdi>{period}</bdi>{!company?' · '+ownerName:''}</span>
   </button>
   <button type="button" data-metric="margin" onClick={()=>onOpen('margin')}>
    <span>نسبة الربح</span><DashboardNumber value={margin} percent/>
    <span>{count.toLocaleString('en-US')} فاتورة</span>
   </button>
  </section>
  <section className="pdStats" aria-label="مؤشرات الفترة">
   {metric('sales')}{metric('materials')}{metric('expenses')}{metric('distributed')}
   {metric('remaining',remaining<0?'رصيد سالب · كل الفترات':'كل الفترات بعد التسويات')}
  </section>
  {!complete&&<p role="status" className="pdNote">تعذّر تفصيل بعض الفواتير. نعتمد الربح المسجّل ونحجب المؤشرات غير المكتملة.</p>}
  {!values.paid&&<p role="status" className="pdNote">تعذّر إحضار حركات التوزيع. أعد تحديث التقرير.</p>}
  <section className="pdPanel pdSplit">
   <div className="pdLine"><h2>من أين جاء الربح؟</h2><span>فواتير الفترة</span></div>
   {values.internal==null?<p role="alert" className="pdNote">لا تتوفّر مقارنة مكتملة لهذه الفترة.</p>:<>
    {metric('internal','السعر المقرّر − كلفة الشركة')}
    {metric('customer','البيع − السعر المقرّر − مصاريف الفاتورة')}
    {metric('combined','مجموع الجزأين قبل حركات التشغيل')}
   </>}
   <p className="pdNote">{company?'صافي الربح يضمّ حركات التشغيل والأرباح الخارجية وفرق الصرف.':'يُحتسب ربح المستخدم من الجزء «ضمن الزبون» مع حركات حسابه. يظهر ربح الشركة للمقارنة.'}</p>
  </section>
  <nav aria-label="تفاصيل الأرباح" className="pdReports">
   {reports.map(([id,label,icon])=><button type="button" key={id} onClick={()=>onReport(id)} data-report={id}>
    <span><AppIcon name={icon} size={21}/></span>{label}
   </button>)}
  </nav>
  <div className="pdPanel pdFormula">
   <h2>حساب صافي الربح</h2>
   <div>{['sales','materials','invoiceExpenses','installation','operating','externalProfit','fx','net'].map(key=>
    <button type="button" key={key} disabled={values[key]==null} onClick={()=>onOpen(key)}>
     <span>{metricTitle(key,company)}</span><DashboardNumber value={['materials','invoiceExpenses','installation','operating'].includes(key)&&values[key]!=null?-values[key]:values[key]}/>
    </button>)}</div>
   {values.customerExpenses>0&&metric('customerExpenses','خارج مصاريف الشركة')}
   {!!values.reconciliation&&<p className="pdNote">أثر فروق القيود والتقريب <DashboardNumber value={values.reconciliation}/></p>}
   <p className="pdNote">تُعرض المبالغ بأقرب دينار. اضغط على أي مؤشر لمراجعة تفاصيله.</p>
  </div>
  {company&&split&&<OwnerMargins split={split} onOpen={onUser} disabled={false}/>}
  <ChannelMargins balance={balance}/>
  <ProfitTrend rows={balance.rows} from={balance.from} to={balance.to}/>
  {company&&split&&<PrintStatement title="ملخص-ربح-الشركة" makeHtml={()=>a4('تفصيل ربح الشركة',profitSplitDocument(balance),'')}/>}
 </div>;
}
