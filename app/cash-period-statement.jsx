'use client';
import dynamic from 'next/dynamic';
import {useEffect,useMemo,useRef,useState} from 'react';
import {supabase} from './supabase';
import AppIcon from './app-icons';
import ReportActions from './report-actions';
import {CashFigure} from './cash-ledger-rows';
import {cashDate} from './cash-movement-utils.mjs';
import {cashTypeOptions} from './cash-finance-utils.mjs';
import {cashStatementDocument,cashStatementDetails,cashStatementNotes,cashStatementKind,
 cashStatementCurrencyTotals,statementDate,statementBreakdown} from './cash-statement-report.mjs';
import {afterMovement,currencies,directions,filterStatement,ledgerKey,ranges,statementRange,
 statementDay,statementTime,verifyStatement,visibleLedgers,cashStatementIndex} from './cash-period-model.mjs';
import PaymentAdjustmentNotice from './payment-adjustment-notice';
import {canAdjustPayment} from './payment-adjustment.mjs';

const PaymentEditor=dynamic(()=>import('./statement-payment-editor'));
const rowBatch=28;

function Options({label,items,value,onChange}){
 return <div className="csChoice" role="group" aria-label={label}>
  {items.map(([key,text])=><button key={key} type="button" aria-pressed={value===key} onClick={()=>onChange(key)}>{text}</button>)}
 </div>;
}

function Totals({summary,data}){
 const {currency,opening,incoming,outgoing,closing}=summary;
 const figure=n=><CashFigure value={n} currency={currency}/>;
 const {held,available}=statementBreakdown(data,summary);
 return <section className={'csTotal '+currency} aria-label={'ملخص '+currency}>
  <header><span><AppIcon name={currency==='IQD'?'wallet':'coins'} size={19}/>{currency==='IQD'?'الدينار العراقي':'الدولار الأمريكي'}</span><bdi>{currency}</bdi></header>
  <div className="csClosing"><small>الرصيد الختامي</small><strong className={closing<0?'isDebt':''}>{figure(closing)}</strong></div>
  <dl>
   <div><dt>الرصيد الافتتاحي</dt><dd>{figure(opening)}</dd></div>
   <div className="csIn"><dt>إجمالي الداخل</dt><dd>{figure(incoming)}</dd></div>
   <div className="csOut"><dt>إجمالي الخارج</dt><dd>{figure(outgoing)}</dd></div>
   {held!==0&&<><div className="csHeld"><dt>قيد التسليم</dt><dd>{figure(held)}</dd></div>
    <div><dt>المتاح في القاصات</dt><dd>{figure(available)}</dd></div></>}
  </dl>
 </section>;
}

function MatchingTotals({data,summaries}){
 return <div className="csMatches" aria-label="إجمالي الحركات المطابقة">
  {summaries.map(summary=>{
   const {matchIn,matchOut}=statementBreakdown(data,summary);
   return <div key={summary.currency}>
    {[[matchIn,'الداخل المطابق'],[matchOut,'الخارج المطابق'],[matchIn-matchOut,'صافي النتائج']].map(([value,label])=>
     <span key={label}>{label}<b><CashFigure value={value} currency={summary.currency}/></b></span>)}
   </div>;
  })}
 </div>;
}

function StatementMovement({row,group,profile,onEdit}){
 const delta=Number(row.delta),balance=afterMovement(row,group.currency),incoming=delta>0,outgoing=delta<0;
 const title=cashStatementKind(row),day=statementDay(row);
 const details=cashStatementDetails(row).filter(item=>item!==row.party&&item!=='وصل #'+row.receipt_no);
 const note=cashStatementNotes(row);
 const editable=canAdjustPayment(profile,row);
 return <details className={'csMovement '+(incoming?'csPlus':outgoing?'csMinus':'csFlat')} data-statement-id={row.id}>
  <summary>
   <span className="csLine"><span className="csKind"><small>{incoming?'داخل':outgoing?'خارج':'تسوية'}</small>{title}</span>
    <strong className="csDelta"><CashFigure value={delta} signed currency={group.currency}/></strong></span>
   {!row.receiptRestricted&&row.party&&<b className="csParty" dir="auto">{row.party}</b>}
   <span className="csStamp"><time dateTime={row.created_at}><bdi>{day}</bdi> · <bdi>{statementTime(row)}</bdi></time>
    {!row.receiptRestricted&&row.receipt_no!=null&&<span>وصل <bdi dir="ltr">#{row.receipt_no}</bdi></span>}
    <AppIcon name="chevron" size={16}/></span>
   <span className="csRunning">الرصيد بعد الحركة <strong><CashFigure value={balance} currency={group.currency}/></strong></span>
  </summary>
  <div className="csExtra">
   <div className="csLine">الرصيد قبل الحركة <b><CashFigure value={balance-delta} currency={group.currency}/></b></div>
   {row.hasAdjustments&&!row.receiptRestricted&&<div className="csLine">صافي التسديد الحالي <b><CashFigure value={row.netTotal} currency={group.currency}/></b></div>}
   {details.map((item,i)=><p key={i}>{item}</p>)}
   {note&&!row.receiptRestricted&&<p className="csNote">{note}</p>}
   {editable&&<button type="button" className="csSecondary" onClick={e=>onEdit(row,e.currentTarget)}><AppIcon name="edit" size={17}/>تعديل التسديد</button>}
  </div>
 </details>;
}

function StatementBook({group,profile,onEdit,newest,first,filtered}){
 const [limit,setLimit]=useState(rowBatch);
 const rows=newest?group.rows.slice(-limit).reverse():group.rows.slice(0,limit);
 const title=group.ownerId==null?'قيد التسليم':'قاصة '+group.ownerName;
 return <details className="csBook" open={first||filtered&&!!group.rows.length}>
  <summary>
   <span className="csBookHeading"><span><AppIcon name="wallet" size={17}/>{title}</span><bdi>{group.currency}</bdi><AppIcon name="chevron" size={17}/></span>
   <span className="csBookFigures"><span>أول الفترة<b><CashFigure value={group.opening} currency={group.currency}/></b></span>
    <span>نهاية الفترة<b><CashFigure value={group.closing} currency={group.currency}/></b></span></span>
   <span className="csBookCount">{group.rows.length} حركة {filtered?'مطابقة':''}</span>
  </summary>
  <div className="csEntries">
   {rows.map(row=><StatementMovement key={row.id} row={row} group={group} profile={profile} onEdit={onEdit}/>)}
   {!rows.length&&<p className="csEmpty">لا توجد حركات خلال الفترة.</p>}
   {group.rows.length>limit&&<button type="button" className="csSecondary" onClick={()=>setLimit(n=>n+rowBatch)}>عرض المزيد · المتبقي {group.rows.length-limit}</button>}
  </div>
 </details>;
}

function StatementExport({data,a4}){
 const html=useMemo(()=>cashStatementDocument(data,a4),[data,a4]);
 return <div className="csExportPanel">
  <p>يشمل الملف {data.count} حركة مرتّبة من الأقدم إلى الأحدث مع أرصدة الفترة لكل قاصة وعملة.</p>
  <ReportActions enabled showPrint html={html} filename={'كشف-الصندوق-'+data.ownerName+'-'+data.from+'-'+data.to}/>
 </div>;
}

export default function CashPeriodStatement({owner,owners=[],onOwner,ownerName,revision,refresh,a4,profile,onChanged}){
 const [range,setRange]=useState('month'),[dates,setDates]=useState(()=>statementRange('month'));
 const [currency,setCurrency]=useState('all'),[type,setType]=useState('all'),[retry,setRetry]=useState(0);
 const [direction,setDirection]=useState('all'),[query,setQuery]=useState(''),[newest,setNewest]=useState(true);
 const [state,setState]=useState(null),[exportKey,setExportKey]=useState('');
 const [editing,setEditing]=useState(null),[notice,setNotice]=useState('');
 const section=useRef(null),origin=useRef(null);
 const {from,to}=dates;
 const key=JSON.stringify([owner,from,to,currency,refresh,retry]);
 const filterKey=JSON.stringify([key,type,direction,query]);
 const invalid=!from||!to||from>to;
 useEffect(()=>{
  if(invalid)return;
  const controller=new AbortController();
  let live=true;
  const payload={owner_id:owner||null,date_from:from,date_to:to,currency_filter:currency};
  const timeout=setTimeout(()=>controller.abort(),18000);
  const timer=setTimeout(async()=>{
   try{
    const {data,error}=await supabase.rpc('solar_cash_statement',payload).abortSignal(controller.signal);
    if(error)throw error;
    if(live)setState({key,data:verifyStatement(data,payload),revision});
   }catch(e){
    if(live)setState({key,revision,error:controller.signal.aborted?'انتهت مهلة الكشف. حدّد فترة أقصر أو أعد المحاولة.':e.message||'تعذّر تحميل كشف الصندوق.'});
   }finally{clearTimeout(timeout);}
  },150);
  return()=>{live=false;clearTimeout(timer);clearTimeout(timeout);controller.abort();};
 },[key,owner,from,to,currency,revision,invalid]);
 const current=state?.key===key&&state.revision===revision?state:null;
 const raw=current?.data,filtered=!!query.trim()||direction!=='all'||type!=='all';
 const searching=!!query.trim();
 const index=useMemo(()=>raw&&searching?cashStatementIndex(raw):null,[raw,searching]);
 const data=useMemo(()=>raw?filterStatement(raw,{query,direction,type},index):null,[raw,index,query,direction,type]);
 const summaries=useMemo(()=>data?cashStatementCurrencyTotals(data,currency):[],[data,currency]);
 const groups=useMemo(()=>data?visibleLedgers(data):[],[data]);
 const changeRange=next=>{setRange(next);if(next!=='custom')setDates(statementRange(next));};
 const reload=()=>{setExportKey('');if(range!=='custom')changeRange(range);setRetry(n=>n+1);};
 const edit=(row,node)=>{origin.current=node;setNotice('');setEditing(row);};
 function close(result){
  setEditing(null);
  if(result){
   setNotice(result);
   reload();onChanged?.();
  }
  requestAnimationFrame(()=>{
   const node=!result&&origin.current?.isConnected?origin.current:section.current;
   node?.focus({preventScroll:true});node?.scrollIntoView({block:'start'});
  });
 }
 return <section ref={section} tabIndex={-1} className="cashPeriodStatement csStatement" aria-label="كشف حساب الصندوق">
  {editing&&<PaymentEditor profile={profile} movement={editing} onBack={()=>close()} onChanged={close} a4={a4} backLabel="الرجوع إلى كشف الصندوق"/>}
  <div className="csMain" hidden={!!editing}>
   <PaymentAdjustmentNotice result={notice} a4={a4}/>
   <div className="csControl">
    <header><h2><AppIcon name="document" size={20}/>{onOwner?'نطاق الكشف':ownerName||'كشف حساب الصندوق'}</h2>
     <button type="button" onClick={reload} aria-label="تحديث كشف الفترة"><AppIcon name="refresh" size={17}/>تحديث</button></header>
    {onOwner&&<label className="csSelect">القاصة<select aria-label="قاصة التقرير" value={owner} onChange={e=>onOwner(e.target.value)}>
     <option value="">جميع القاصات المسموحة</option>{owner&&!owners.some(o=>o.id===owner)&&<option value={owner}>{ownerName||'القاصة المحددة'}</option>}
     {owners.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}</select></label>}
    <Options items={ranges} value={range} onChange={changeRange} label="الفترة"/>
    {range==='custom'&&<div className="csDates">
     <label>من تاريخ<input aria-label="من تاريخ كشف الصندوق" type="date" required value={from} max={to||undefined} onChange={e=>setDates({...dates,from:e.target.value})}/></label>
     <label>إلى تاريخ<input aria-label="إلى تاريخ كشف الصندوق" type="date" required value={to} min={from||undefined} onChange={e=>setDates({...dates,to:e.target.value})}/></label>
    </div>}
    <Options items={currencies} value={currency} onChange={setCurrency} label="عملة كشف الفترة"/>
    <div className="csRange"><span><bdi>{statementDate(from)}</bdi> — <bdi>{statementDate(to)}</bdi></span><span>توقيت بغداد</span></div>
   </div>
   {invalid?<p role="alert" className="workflowError">تحقّق من تاريخ بداية الفترة ونهايتها.</p>:current?.error?
    <p role="alert" className="workflowError">{current.error} <button type="button" onClick={reload}>إعادة المحاولة</button></p>
    :!data?<p role="status" className="cfLoading">جارٍ مطابقة الحركات مع رصيد القاصة…</p>:<>
    <div className="csOverview" role="region" aria-label="ملخص كشف الحساب">{summaries.map(s=><Totals key={s.currency} data={data} summary={s}/>)}</div>
    <section className="csControl">
     <header><h2>حركات الفترة <small>{data.count}</small></h2>
      {a4&&<button type="button" aria-expanded={exportKey===filterKey} onClick={()=>setExportKey(exportKey===filterKey?'':filterKey)}>
       <AppIcon name="printer" size={17}/>طباعة وPDF</button>}</header>
     <label className="csSearch"><AppIcon name="search" size={19}/>
      <input type="search" aria-label="البحث في كشف الصندوق" placeholder="الاسم أو رقم الوصل أو المبلغ" value={query} maxLength={120} onChange={e=>setQuery(e.target.value)}/>
     </label>
     <Options items={directions} value={direction} onChange={setDirection} label="اتجاه الحركة"/>
     <div className="csSort"><select aria-label="نوع حركة التقرير" value={type} onChange={e=>setType(e.target.value)}>
      <option value="all">جميع الحركات</option>{cashTypeOptions.map(([k,label])=><option key={k} value={k}>{label}</option>)}</select>
      <button type="button" onClick={()=>setNewest(!newest)}>{newest?'الأحدث أولاً':'الأقدم أولاً'}</button></div>
     {filtered&&<div className="csFilterNote"><p>تطابق {data.count} من {raw.count} حركة. الأرصدة تشمل جميع حركات الفترة.</p>
      <button type="button" onClick={()=>{setQuery('');setDirection('all');setType('all');}}>مسح التصفية</button></div>}
     {filtered&&data.count>0&&<MatchingTotals data={data} summaries={summaries}/>}
     {exportKey===filterKey&&!editing&&a4&&<StatementExport data={data} a4={a4}/>}
     <small className="csTime">آخر تحديث <bdi dir="ltr">{cashDate(data.asOf)}</bdi></small>
    </section>
    {!groups.length?<p className="csEmpty">{filtered?'لا توجد حركة تطابق البحث.':'لا توجد حركات أو أرصدة خلال الفترة.'}</p>:
     <div className="csBooks">{groups.map((group,index)=><StatementBook key={filterKey+ledgerKey(group)} group={group} profile={profile}
       first={index===0} filtered={filtered} newest={newest} onEdit={edit}/>)}</div>}
   </>}
  </div>
 </section>;
}
