'use client';
import './profit-settlements.css';
import {useEffect,useMemo,useRef,useState} from 'react';
import dynamic from 'next/dynamic';
import {ProfitHome,reports} from './profit-dashboard.jsx';
import {wholeDinar,metricTitle} from './profit-dashboard.mjs';
import {supabase} from './supabase';
import MoneyInput from './money-input';
import ReportActions from './report-actions';
import AppIcon from './app-icons';
import {useProfitReportBalance,useProfitReportUsers} from './profit-report-data';
import {profitInvoiceRows} from './profit-report-model.mjs';
import {ReceiptLookup} from './profit-receipts';
import {ProfitScopeTabs,ProfitPeriodFilters,profitDateRange,profitSaleLabels as saleLabels} from './profit-report-controls';
import ProfitCycle,{CycleMode,PeriodSettlements} from './profit-cycle';
import {companyProfitSplit} from './profit-insights.mjs';
import ProfitUsersList from './profit-users-list';
import PersonalProfitReport from './personal-profit-report';
const ProfitHandoff=dynamic(()=>import('./profit-handoff'),{loading:ProfitLoading});
const ProfitSettlements=dynamic(()=>import('./profit-settlements'),{loading:ProfitLoading});
const ProfitTransfer=dynamic(()=>import('./profit-transfer'),{loading:ProfitLoading});
import ProfitMovement from './profit-movement';
import {dateKey,money} from './supplier-utils.mjs';
import {companyMovementTotals} from './company-profit-figures.mjs';
import {cashReceiptBody} from './cash-utils.mjs';
const PendingSystems=dynamic(()=>import('./pending-systems'),{loading:ProfitLoading});
import {profitBalanceReport,companySaleExpenses,profitSalesBreakdown} from './profit-balance-report.mjs';
import './company-profit.css';
import './profit-report-workspace.css';
import './profit-insights.css';
import './profit-dashboard.css';
const ProfitProducts=dynamic(()=>import('./profit-products.jsx'),{loading:ProfitLoading});
const ProfitDrill=dynamic(()=>import('./profit-drill'),{loading:ProfitLoading});

function ProfitLoading(){return <p className="empty" role="status">جارٍ تحميل البيانات…</p>;}
function ProfitAmount({value,id}){
 return <b className={value!=null&&Number(value)<0?'profitNegative':undefined} data-testid={id}>
  {value!=null?<><bdi dir="ltr">{wholeDinar(value)}</bdi> <small>د.ع</small></>:'—'}
 </b>;
}
function Figure({label,value,id,highlight}){
 return <div className="companyFigure" data-highlight={highlight||undefined}><dt>{label}</dt><dd><ProfitAmount value={value} id={id}/></dd></div>;
}
function ApprovedAllocations({summary,company=false}){
 return <section className="uiPanel"><div className="companySectionHeading"><h2>الحصص المعتمدة خلال الفترة</h2><small>{summary.approvedCount} تسوية</small></div>
  <dl className="companyFigures">
   <Figure label="إجمالي الربح في التسويات المعتمدة" value={summary.approvedAmount}/>
   <Figure label={company?'الحصص المصروفة للمستخدمين':'الحصة المصروفة للمستخدم'} value={summary.employeeShare}/>
   <Figure label="المضاف إلى حساب المورد" value={summary.supplierShare}/>
   {summary.legacyRetained!==0&&<Figure label="المتبقي من التسويات القديمة" value={summary.legacyRetained}/>}
  </dl><p className="profitCaption">بحسب تاريخ اعتماد التسوية، لجميع أنواع المبيعات.</p>
 </section>;
}
function LedgerItems({rows,a4,empty,companyBasis,lastExternalReset}){
 if(!rows.length)return <p className="companyProfitEmpty">{empty}</p>;
 return <div className="companyLedgerList">{rows.slice().reverse().map(row=><ProfitMovement key={row.ownerId+':'+row.key}
  amountMode="earned" row={row} ownerId={row.ownerId} a4={a4} companyBasis={companyBasis} lastExternalReset={lastExternalReset}/>)}</div>;
}

// The staff picker is required only for settlement or transfer actions.
// Keep an opened form mounted, including any still unconfirmed request.
function WithStaff({admin=true,children}){
 const [rows,setRows]=useState(null),[retry,setRetry]=useState(0);
 useEffect(()=>{
  if(!admin)return;
  const controller=new AbortController();
  async function read(){
   try{
    const {data,error}=await supabase.rpc('solar_staff_directory').abortSignal(controller.signal);
    if(error||!Array.isArray(data))throw Error('directory');
    if(!controller.signal.aborted)setRows(data);
   }catch{if(!controller.signal.aborted)setRows(false);}
  }
  void read();
  return ()=>controller.abort();
 },[admin,retry]);
 if(!admin)return children([]);
 if(rows===null)return <ProfitLoading/>;
 if(!rows)return <p role="alert" className="accountAlert error">تعذّر تحميل أسماء المستخدمين.
  <button type="button" className="uiButton" onClick={()=>{setRows(null);setRetry(n=>n+1);}}>إعادة المحاولة</button></p>;
 return children(rows);
}

export default function ProfitWorkspace(props){
 const admin=!!props.profile.is_admin;
 const initial=['settlements','transfers'].includes(props.initialTab)?props.initialTab:'reports';
 const [tab,setTab]=useState(initial),[pendingCount,setPendingCount]=useState(0);
 const [openedReports,setOpenedReports]=useState(initial==='reports'),[openedSettlements,setOpenedSettlements]=useState(initial==='settlements');
 const [openedTransfers,setOpenedTransfers]=useState(initial==='transfers');
 const [handoff,setHandoff]=useState({invoice:null,key:0});
 function open(next){
  if(next==='reports')setOpenedReports(true);
  if(next==='settlements')setOpenedSettlements(true);
  if(next==='transfers')setOpenedTransfers(true);
  setTab(next);
 }
 function chooseInvoice(invoice){
  setHandoff(previous=>({invoice,key:previous.key+1}));open('transfers');
  window.scrollTo({top:0,behavior:'instant'});
 }
 return <>
  <nav className="profitWorkspaceTabs profitHasHandoffs profitTopNav" aria-label="تقارير وتسوية الأرباح">
   <button type="button" aria-pressed={tab==='reports'} className={tab==='reports'?'active':''} onClick={()=>open('reports')} aria-label={admin?'تقارير الأرباح':'أرباحي'}><AppIcon name="chart" size={17}/>{admin?'التقارير':'أرباحي'}</button>
   <button type="button" aria-pressed={tab==='settlements'} className={tab==='settlements'?'active':''} onClick={()=>open('settlements')} aria-label={admin?'تسويات المستخدمين':'تسوية أرباحي'}><AppIcon name="calculator" size={17}/>{admin?'التسويات':'تسوية أرباحي'}{pendingCount>0?' · '+pendingCount:''}</button>
   <button type="button" aria-pressed={tab==='transfers'} className={tab==='transfers'?'active':''} onClick={()=>open('transfers')} aria-label="تحويل ربح منظومة"><AppIcon name="exchange" size={17}/>تحويل ربح</button>
  </nav>
  {openedTransfers&&<div hidden={tab!=='transfers'}><ProfitHandoff key={handoff.key} profile={props.profile} active={tab==='transfers'} initialRequestId={handoff.key?null:props.initialTransferId} initialInvoice={handoff.invoice} onChanged={props.onChanged}/></div>}
  {admin&&openedReports&&<div hidden={tab!=='reports'}><CompanyProfitWorkspace {...props} active={tab==='reports'}/></div>}
  {!admin&&tab==='reports'&&<PersonalProfitReport {...props} onTransferInvoice={chooseInvoice}/>}
  {!admin&&tab==='settlements'&&<PendingSystems a4={props.a4} ownerId={props.profile.id} revision={props.tx}/>}
  {openedSettlements&&<div hidden={tab!=='settlements'}><WithStaff admin={admin}>{staff=>
   <ProfitSettlements {...props} staff={staff} hidden={tab!=='settlements'} onPending={setPendingCount}/>}
  </WithStaff></div>}
 </>;
}
function CompanyProfitWorkspace({tx,profile,onChanged,a4,active}){
 const today=dateKey(new Date());
 const [scope,setScope]=useState('company-period'),[section,setSection]=useState('overview');
 const [metric,setMetric]=useState('net'),[saleLimit,setSaleLimit]=useState(25),[showPending,setShowPending]=useState(false);
 const [preset,setPreset]=useState('month'),[period,setPeriod]=useState(()=>profitDateRange('month',today));
 const [cycleMode,setCycleMode]=useState(true);
 const [saleType,setSaleType]=useState('all'),[user,setUser]=useState(null);
 const lifetime=scope==='company-all-time',userScope=scope==='user-period',userList=userScope&&!user;
 const cycle=userScope&&cycleMode,history=section==='metric'&&metric==='history',whole=lifetime||cycle||history;
 const systems=section==='systems',includeItems=['materialsList','brands'].includes(section);
 const owner=userScope&&user?user.id:'all',from=whole?'':period.from,to=whole?'':period.to,type=systems?'system':whole?'all':saleType;
 const admin=!!profile.is_admin,[distribution,setDistribution]=useState(''),[note,setNote]=useState(''),[cashSnapshot,setCashSnapshot]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[receipt,setReceipt]=useState(null),[refresh,setRefresh]=useState(0);
 const [transferOpen,setTransferOpen]=useState(false),[selectedProfit,setSelectedProfit]=useState([]),[transferLocked,setTransferLocked]=useState(false),[transferMessage,setTransferMessage]=useState('');
 const report=useProfitReportBalance({profile,owner,from,to,type,tx,refresh,enabled:active&&!userList,includeReceipts:!cycle,includeItems,includeDashboard:!cycle});
 const needsAllocations=userList||(!cycle&&['settled','export'].includes(section));
 const directory=useProfitReportUsers({profile,from,to,type,tx,refresh,enabled:active&&needsAllocations});
 const balance=report.balance,selectedUser=userScope&&user?directory.users?.find(row=>row.id===user.id):null;
 const allocationSummary=needsAllocations&&!userScope&&!directory.loading&&!directory.error?directory.users.reduce(
  (sum,row)=>({approvedCount:sum.approvedCount+row.approvedCount,approvedAmount:sum.approvedAmount+row.approvedAmount,
   employeeShare:sum.employeeShare+row.employeeShare,supplierShare:sum.supplierShare+row.supplierShare,legacyRetained:sum.legacyRetained+row.legacyRetained}),
  {approvedCount:0,approvedAmount:0,employeeShare:0,supplierShare:0,legacyRetained:0}
 ):null;
 const approvalTotals=userScope?selectedUser:allocationSummary;
 const allocationState=directory.error?<div className="accountAlert error" role="alert">{directory.error}<button type="button" className="uiButton" onClick={()=>setRefresh(n=>n+1)}>إعادة تحميل الحصص</button></div>:directory.loading?<p className="companyReportStatus" role="status">جاري تحميل حصص التسوية…</p>:null;
 const pending=useRef(null);
 useEffect(()=>{
  const refreshTransfers=()=>setRefresh(n=>n+1);
  window.addEventListener('solar-profit-handoff-change',refreshTransfers);
  return ()=>window.removeEventListener('solar-profit-handoff-change',refreshTransfers);
 },[]);
 useEffect(()=>{let live=true;setCashSnapshot(null);if(balance&&admin&&owner!=='all'&&section==='settled')supabase.rpc('solar_cash_workspace',{payload:{ownerId:owner,limit:1}}).then(({data,error})=>{if(error)throw error;if(live)setCashSnapshot({owner,tx,refresh,balance,data});}).catch(err=>live&&setError(err.message));return()=>{live=false;};},[owner,admin,tx,refresh,section,balance]);
 const cash=cashSnapshot?.owner===owner&&cashSnapshot.tx===tx&&cashSnapshot.refresh===refresh&&cashSnapshot.balance===balance?cashSnapshot.data:null;
 const split=useMemo(()=>companyProfitSplit(balance),[balance]);
 const rows=useMemo(()=>cycle?[]:profitInvoiceRows(null,balance),[balance,cycle]);
 const companyExpenses=companySaleExpenses(rows);
 const ledger=balance?.rows||[];
 const {expenses,fx,externalProfit}=companyMovementTotals(ledger);
 const net=balance?.period.earned,unallocated=balance?.remaining;
 const available=Math.max(0,Number(cash?.retainedProfit||0)),amount=Number(distribution),valid=!!cash&&amount>0&&amount<=available&&amount<=Number(cash.summary.IQD)&&amount<=1e12;
 async function save(event){event.preventDefault();if(busy||!valid)return;setBusy(true);setError('');const payload={ownerId:owner,mode:'distribution',currency:'IQD',amount,note:note.trim()||'توزيع أرباح'},signature=JSON.stringify(payload);
  try{if(pending.current&&pending.current.signature!==signature)throw new Error('أعد تأكيد الطلب السابق بنفس البيانات.');if(!pending.current)pending.current={id:crypto.randomUUID(),signature};const {data,error}=await supabase.rpc('solar_cash_save',{request_id:pending.current.id,payload});if(error)throw error;pending.current=null;setReceipt(data);setDistribution('');setNote('');setRefresh(n=>n+1);try{await onChanged?.();}catch{setError('تم التوزيع؛ حدّث البيانات لإظهاره.');}}
  catch(err){if(err.code)pending.current=null;setError(err.code?err.message:'لم يتأكد رد الحفظ؛ أعد تأكيده بنفس البيانات ولن تتكرر الحركة.');}finally{setBusy(false);}
 }
 const ownerName=owner==='all'?'جميع المستخدمين':selectedUser?.name||user?.name;
 const currentPeriod=(from||'البداية')+' — '+(to||today);
 const reportTitle=lifetime?'تقرير أرباح الشركة العام':userScope?'تقرير أرباح المستخدم':'تقرير أرباح الشركة للفترة';
 const canExport=!!balance&&!!approvalTotals&&(userScope||!!split);
 const reportBody=section==='export'&&canExport?profitBalanceReport({balance,ownerName,from,to,rows,expenses,fx,externalProfit,type,scope,selectedUser,allocationSummary}):'';
 const reportError=userList?directory.error:report.error;
 const scopeLocked=busy||!!pending.current||transferLocked;
 const movements=ledger.filter(r=>!['sale','system','personal_distribution','external_adjustment'].includes(r.kind));
 const settledMovements=ledger.filter(r=>Number(r.settled)!==0||['personal_distribution','external_adjustment'].includes(r.kind));
 const subtotalByKind=balance?profitSalesBreakdown(rows).filter(group=>type==='all'||type===group.kind):[];

 function clearTransfer(){
  setTransferOpen(false);setSelectedProfit([]);setTransferMessage('');
 }
 function resetActions(){
  clearTransfer();setSection('overview');setShowPending(false);setSaleLimit(25);setReceipt(null);setError('');setCashSnapshot(null);setDistribution('');setNote('');
 }
 function selectScope(next){
  if(scopeLocked||scope===next&&!user)return;
  resetActions();setScope(next);setUser(null);
  if(next==='user-period'&&scope!==next)setCycleMode(true);
 }
 function selectUser(next){
  if(scopeLocked)return;
  resetActions();setUser(next);
  window.scrollTo({top:0,behavior:'instant'});
 }
 function showUserPeriod(next){
  if(scopeLocked)return;
  if(lifetime){setPeriod(profitDateRange('all',today));setPreset('all');setSaleType('all');}
  setScope('user-period');setCycleMode(false);selectUser(next);
 }
 function selectPeriod(key,next){
  clearTransfer();setSaleLimit(25);setPreset(key);setPeriod(next);
 }
 function selectSection(value){
  if(scopeLocked)return;
  if(value!==section)resetActions();
  setSection(value);
  window.scrollTo({top:0,behavior:'instant'});
 }
 function openMetric(next){
  if(scopeLocked)return;
  setMetric(next);selectSection('metric');
 }
 function transferSaved(result){
  setTransferOpen(false);setSelectedProfit([]);
  setTransferMessage('تم حفظ تغيير الأرباح: '+money(result.total)+' د.ع إلى '+result.ownerName+'.');
  setRefresh(n=>n+1);window.dispatchEvent(new Event('solar-notification'));
  Promise.resolve().then(()=>onChanged?.()).catch(()=>setError('تم الحفظ؛ حدّث البيانات لإظهار بقية الأقسام.'));
 }
 const distributionForm=<details className="distributionDetails companyDistribution" key={owner} open={owner!=='all'||undefined}>
  <summary>سحب أرباح الإدارة</summary><form className="uiPanel distributionForm" onSubmit={save}>
   <p>يُخصم المبلغ من الأرباح المتاحة ومن قاصة المستخدم المختار. لتحديد حصة الموظف افتح «تسويات المستخدمين».</p>
   {owner==='all'?<p className="fxNotice">افتح «أرباح المستخدمين» واختر اسم المستخدم لعرض أرباحه المتاحة وقاصته قبل التوزيع.</p>:cash?<>
    <dl className="companyFigures"><Figure label="الربح المتاح للتوزيع · كل الفترات" value={available}/>
     <Figure label={'دينار قاصة '+cash.ownerName} value={cash.summary.IQD}/></dl>
    <fieldset disabled={busy||!!pending.current}><div className="formGrid"><label>المبلغ الموزع · د.ع<MoneyInput value={distribution} onChange={setDistribution} aria-label="مبلغ توزيع الأرباح" required/></label>
     <label>بيان التوزيع<input value={note} onChange={e=>setNote(e.target.value)} maxLength={2000} placeholder="المستلم أو سبب التوزيع"/></label></div></fieldset>
    <button className="uiButton primary" type="submit" disabled={busy||!valid}>{busy?'جاري الحفظ…':pending.current?'إعادة تأكيد الحفظ':'حفظ التوزيع وخصمه من القاصة'}</button>
   </>:<p role="status">جاري تحميل القاصة والأرباح المتاحة…</p>}
  </form>
 </details>;
 return <section className="profitWorkspace companyProfit" dir="rtl" aria-label="تقرير أرباح الشركة">
  <div className="profitScopeBar">
   <ProfitScopeTabs scope={scope} onChange={selectScope} disabled={scopeLocked}/>
   <button type="button" disabled={scopeLocked} className="companyProfitRefresh profitScopeRefresh" aria-label="تحديث تقرير الأرباح" title="تحديث تقرير الأرباح" onClick={()=>setRefresh(n=>n+1)}><AppIcon name="refresh" size={18}/></button>
  </div>
  {userScope&&<CycleMode active={cycle} disabled={scopeLocked} onChange={value=>{if(value!==cycle){resetActions();setCycleMode(value);}}}/>}
  {!whole&&<ProfitPeriodFilters today={today} period={period} preset={preset} type={type} lockType={systems} onPeriod={selectPeriod} disabled={scopeLocked}
   onType={next=>{clearTransfer();setSaleType(next);}}/>}
  {userScope&&user&&<div className="profitSubject"><div><AppIcon name="user" size={18}/><strong>{ownerName}</strong></div>
   <button type="button" disabled={scopeLocked} onClick={()=>selectUser(null)}>كل المستخدمين <AppIcon name="arrow" size={15}/></button></div>}
  {!userList&&!cycle&&section!=='overview'&&<header className="pdBack">
   <button type="button" onClick={()=>selectSection('overview')} disabled={scopeLocked}><AppIcon name="arrow" size={16}/>الملخّص</button>
   <h2>{section==='metric'?history?'التوزيعات منذ البداية':metricTitle(metric,!userScope):reports.find(([id])=>id===section)?.[1]}</h2>
  </header>}
  {reportError?<div role="alert" className="accountAlert error">{reportError}<button type="button" className="uiButton" onClick={()=>setRefresh(n=>n+1)}>إعادة تحميل الأرباح</button></div>
   :(userList?directory.loading:!balance)&&<p className="companyReportStatus" role="status">جارٍ تحميل التقرير…</p>}
  {userList&&!directory.loading&&!directory.error&&<ProfitUsersList key={String(cycle)} users={directory.users} period={cycle?{from:'',to:today}:period} cycle={cycle} type={type} a4={a4} onSelect={selectUser}/>}
  {cycle&&balance&&<ProfitCycle key={owner} balance={balance} ownerName={ownerName} a4={a4}/>}
  {!userList&&!cycle&&<>
   {section==='overview'&&balance&&<ProfitHome {...{balance,rows,ownerName,a4}} onOpen={openMetric} onReport={selectSection} onUser={showUserPeriod}/>}
   {section==='metric'&&balance&&<ProfitDrill key={[owner,from,to,type,metric].join('/')} {...{balance,rows,ownerName,a4}}
    metric={history?'distributed':metric} saleLabel={saleLabels[type]} onOpen={openMetric} onReport={selectSection}/>}
   {includeItems&&balance&&<ProfitProducts key={[owner,from,to,type,section].join('/')} {...{balance,rows,ownerName,a4}} saleLabel={saleLabels[type]} byBrand={section==='brands'}/>}
   {systems&&balance&&<section className="pdPanel">
    <h3>المنظومات المغلقة · {rows.length}</h3>
    <p className="pdNote">تدخل المنظومة في الأرباح بعد إغلاق ملفها. راجع الملفات المفتوحة بشكل مستقل.</p>
    <button type="button" className="pdAction" aria-expanded={showPending} onClick={()=>setShowPending(v=>!v)}>{showPending?'إخفاء':'عرض'} المنظومات غير المغلقة</button>
    {showPending&&active&&<PendingSystems a4={a4} ownerId={owner==='all'?null:owner} from={from} to={to} revision={tx}/>}
   </section>}
   {['customers','receipts','systems'].includes(section)&&balance&&<ReceiptLookup key={[owner,from,to,type,section].join('/')}
    balance={balance} rows={rows} mode={section==='customers'?'customers':'receipts'} compare ownerName={ownerName} a4={a4}/>}
  {section==='sales'&&<div className="companyProfitView" aria-label="المبيعات والمنظومات">
   <section className="uiPanel"><h2>الأرباح حسب نوع البيع</h2>
    <div className="companySaleGroups">{subtotalByKind.map(group=>
     <article key={group.kind} data-profit-sale-kind={group.kind}><header><h3>{group.label}</h3><small>{group.count} فاتورة</small></header>
      <dl className="companyFigures"><Figure label="المبيعات" value={group.sales}/><Figure label="قيمة المواد" value={group.charges?.materials}/>
       <Figure label="مصاريف الفواتير على الشركة" value={group.charges?.invoiceExpenses}/>
       {group.kind==='system'?<Figure label="مصاريف التنصيب" value={group.charges?.installation}/>:<Figure label="مصاريف الزبون خارج الربح" value={group.charges?.customerExpenses}/>}
       <Figure label="الكلفة مع المصاريف" value={group.cost}/>
       <Figure label="ربح الفواتير" value={group.profit}/><div className="companyFigure"><dt>هامش الربح</dt><dd>{group.marginPercent==null||rows.some(r=>r.kind===group.kind&&r.incomplete)?'غير محتسب':<bdi dir="ltr">{money(group.marginPercent)}%</bdi>}</dd></div></dl>
     </article>)}</div>
   </section>
   <section className="uiPanel"><div className="companySectionHeading"><h2>تفاصيل فواتير البيع</h2>{balance&&<small>{rows.length} فاتورة</small>}</div>
    <div className="profitTransferTools"><button type="button" className="uiButton" disabled={transferLocked||!balance||!rows.some(row=>!row.incomplete)} onClick={()=>{setTransferOpen(v=>!v);setSelectedProfit([]);setTransferMessage('');}}>تحويل الأرباح لمستخدم آخر</button></div>
    {transferMessage&&<p role="status" className="accountAlert">{transferMessage}</p>}
    {transferOpen&&<WithStaff>{staff=><ProfitTransfer rows={rows.filter(r=>selectedProfit.includes(r.id))} staff={staff} onLocked={setTransferLocked} onClose={clearTransfer} onSaved={transferSaved}/>}</WithStaff>}
    {balance&&<div className="profitList">{rows.length?rows.slice(-saleLimit).reverse().map(t=><article className="profitRow profitCompanyRow" key={t.id}>
     {transferOpen&&<label className="profitTransferCheck"><input type="checkbox" aria-label={'تحويل ربح الفاتورة '+(t.receiptNo||t.id)} disabled={transferLocked||t.incomplete} checked={selectedProfit.includes(t.id)} onChange={ev=>setSelectedProfit(ids=>ev.target.checked?[...ids,t.id]:ids.filter(id=>id!==t.id))}/></label>}
     <ProfitMovement amountMode="earned" margins={t.margins} row={{key:t.key,kind:t.kind,receiptRestricted:t.receiptRestricted,date:t.date,label:(t.kind==='system'?'منظومة':'بيع جملة')+' · '+(t.party||'نقدي'),receiptNo:t.receiptNo,value:t.earned,available:t.available,settled:t.settled}}
      companyBasis={owner==='all'} ownerId={t.profitOwnerId} a4={a4} lastExternalReset={balance.lastExternalReset}
      meta={(userScope?'ربح المستخدم المعتمد ':'ربح الشركة ')+money(t.earned)+' د.ع'+(t.cost==null?'':(userScope?' · الكلفة المعتمدة للمستخدم ':' · كلفة الشركة ')+money(t.cost)+' د.ع')+(t.profitOwnerName?' · صاحب الربح '+t.profitOwnerName:'')}/>
    </article>):<p className="companyProfitEmpty">لا توجد مبيعات ضمن الاختيارات.</p>}</div>}
    {rows.length>saleLimit&&<button type="button" className="uiButton" onClick={()=>setSaleLimit(n=>n+25)}>عرض المزيد من الفواتير · {rows.length-saleLimit}</button>}
   </section>
  </div>}
  {section==='movements'&&<section className="uiPanel companyProfitView" aria-label="المصاريف والحركات"><h2>المصاريف والحركات الأخرى</h2>
   <dl className="companyFigures"><Figure label="المصاريف التشغيلية" value={balance?expenses:null}/><Figure label="فرق الصرف المحقّق" value={balance?fx:null}/><Figure label="الأرباح الخارجية" value={balance?externalProfit:null}/></dl>
   {companyExpenses>0&&balance&&<p className="companyAccountingNote">مصاريف وصولات الجملة على الشركة <ProfitAmount value={companyExpenses}/>، وهي مخصومة ضمن ربح الفواتير.</p>}
   <h3>حركات الفترة</h3>{balance&&<LedgerItems rows={movements} a4={a4} companyBasis={owner==='all'} lastExternalReset={balance.lastExternalReset} empty="لا توجد مصاريف أو حركات أخرى ضمن الفترة."/>}
  </section>}
  {section==='settled'&&<div className="companyProfitView" aria-label="التسويات والتوزيع">
   {balance&&<PeriodSettlements balance={balance}/>}
   <section className="uiPanel"><h2>{userScope?'تفاصيل التسويات وتعديلات الرصيد':'تسوية أرباح الشركة للفترة'}</h2>
   {!userScope&&<><dl className="companyFigures"><Figure label="إجمالي تسويات الحركات" value={balance?.period.settled}/><Figure label="صافي أثر حركات الفترة" value={balance?.period.available}/></dl>
    <p className="companyAccountingNote">تُظهر تسويات الحركات القيود المحاسبية على الفواتير والحركات. تظهر المبالغ المصروفة في الحصص المعتمدة أدناه.</p></>}
   {balance&&<LedgerItems rows={settledMovements} a4={a4} companyBasis={owner==='all'} lastExternalReset={balance.lastExternalReset} empty="لا توجد حركات تسوية أو تعديل ضمن الفترة."/>}
  </section>{approvalTotals?<ApprovedAllocations summary={approvalTotals} company={!userScope}/>:allocationState}{distributionForm}
  {receipt&&<section className="uiPanel"><h2>تم حفظ توزيع الأرباح #{receipt.receiptNo}</h2><ReportActions enabled html={a4('وصل توزيع الأرباح',cashReceiptBody(receipt),money(receipt.amount)+' د.ع')} filename={'توزيع-أرباح-'+receipt.receiptNo}/></section>}
  </div>}
  {section==='export'&&<section className="uiPanel companyProfitView companyReportExport" aria-label="تصدير التقرير"><h2>{reportTitle}</h2>
   <dl className="companyExportScope"><div><dt>صاحب الربح</dt><dd>{ownerName}</dd></div><div><dt>الفترة</dt><dd>{currentPeriod}</dd></div><div><dt>المبيعات</dt><dd>{saleLabels[type]}</dd></div></dl>
   {allocationState}<ReportActions enabled={canExport} html={canExport?a4(reportTitle,reportBody,userScope?money(unallocated)+' د.ع · الرصيد الحالي':money(net)+' د.ع · صافي الربح'):''} filename={reportTitle} disabledNotice="يتاح التصدير بعد اكتمال بيانات التقرير."/>
  </section>}
  </>}
  {error&&<p role="alert" className="accountAlert error">{error}</p>}
 </section>;
}
