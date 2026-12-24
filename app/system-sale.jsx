'use client';
import CustomerDebtNotice,{useCustomerDebt} from './customer-debt-notice';

import {formatWholeDinar} from './money-format.mjs';
import {useOperationStatus} from './operation-controls';
import SystemPriceField from './system-pricing-notice';
import {systemPricePreview,priceDistance} from './system-price-preview.mjs';
import {useSystemMaterialPrices} from './use-system-material-prices';
import {systemMinimumQuote,materialTotal,systemMaterialTotal,belowSystemMinimum} from './system-pricing-utils.mjs';
import {selectableInstallers} from './installer-assignments.mjs';
import {userDisplayName} from './user-name-utils.mjs';
import {salesAuthorizationKey} from './sales-read-scope.mjs';
import {currentSaleItems,hasHiddenSaleCost,usesPersonalSalePrices,newSaleItemWithApprovedPrice} from './inventory-valuation.mjs';
import {useWarehouseInventory,WarehouseField} from './warehouse-data';
import WarrantyEditor from './warranty-editor';
import {blankWarranty,warrantyPolicy,warrantyUrl} from './warranty-utils.mjs';
import {useEffect,useMemo,useState} from 'react';
import {systemSaleChecks} from './system-sale-readiness.mjs';
import {materialItemTotal} from './material-quantity.mjs';
import AppIcon from './app-icons';
import './system-sale-form.css';
import './system-materials.css';
import {useInvoiceDraft} from './invoice-drafts';
import PartySearch from './party-search';
import {InvoiceShell,InvoiceField,InvoiceCatalog,InvoiceItems,InvoiceSummary,InvoiceActions} from './invoice-workspace';
import {a4} from './document-template.mjs';
import ReportActions from './report-actions';
import {salesDocument} from './sales-document.mjs';
import dynamic from 'next/dynamic';
import {fmt,openA4,saveA4,shareA4} from './invoice-helpers';
const InstallationCalendar=dynamic(()=>import('./installation-calendar'),{loading:()=> <div role="status">جاري تحميل المواعيد…</div>});

const steps=['العميل','التنصيب','المواد','السعر','المراجعة'];

function jumpToStep(number){
 const section=document.getElementById('system-step-'+number);
 section?.focus({preventScroll:true});
 section?.scrollIntoView({block:'start'});
}

function StepHeading({number,title,complete,priceWarning}){
 return <div className="systemFormHeading">
  <span>{number}</span>
  <h2 id={'system-title-'+number}>{title}</h2>
  {priceWarning?<small className="systemPriceCaution"><AppIcon name="info" size={15}/>تنبيه</small>
   :complete&&<small><AppIcon name="check" size={15}/>مكتمل</small>}
 </div>;
}

function SaleStep({number,title,complete,priceWarning,className,children}){
 return <section id={'system-step-'+number} tabIndex={-1} aria-labelledby={'system-title-'+number} className={'systemFormStep '+className}>
  <StepHeading number={number} title={title} complete={complete} priceWarning={priceWarning}/>
  {children}
 </section>;
}

export function SystemSale({contact,revision,products:catalogProducts,customers,installers:staff=[],onFollow,onSave,initialParty=''}){
 const installers=selectableInstallers(contact,staff);
 const onlyAssigned=Array.isArray(contact.permissions?.installerIds)&&installers.length===1&&!contact.is_admin;
 const [saving,setSaving]=useState(false),[warranty,setWarranty]=useState(blankWarranty),[saved,setSaved]=useState(null);
 const [draftItems,setItems]=useState([]),[q,setQ]=useState(''),[party,setParty]=useState(initialParty),[salePrice,setSalePrice]=useState(''),[notes,setNotes]=useState(''),[selectedId,setInstallerId]=useState(null),[booking,setBooking]=useState(null),[scheduleEnabled,setScheduleEnabled]=useState(false),[installDate,setInstallDate]=useState(''),[installTime,setInstallTime]=useState(''),[address,setAddress]=useState('');
 const [customerId,setCustomerId]=useState(null);
 const customer=customerId==null?customers.find(c=>c.name===party):customers.find(c=>String(c.id)===String(customerId));
 const catalogVersion=useMemo(()=>revision??JSON.stringify(catalogProducts||[]),[revision,catalogProducts]);
 const inventory=useWarehouseInventory({invoiceKind:'system',versionKey:catalogVersion}),products=inventory.products;
 const personalPrices=usesPersonalSalePrices(contact);
 const valuedItems=currentSaleItems(draftItems,products,[],personalPrices);
 const materialPrices=useSystemMaterialPrices(valuedItems,null,salesAuthorizationKey(contact));
 const items=materialPrices.items.map(item=>newSaleItemWithApprovedPrice(item,item.materialPrice));
 const materialsTotal=systemMaterialTotal(items),hiddenCost=hasHiddenSaleCost(items);
 const expenses=0;
 const operation=useOperationStatus();
 const {data:pricingStatus,error:pricingStatusError,reload:reloadPricing}=operation,pricingReady=!!pricingStatus&&!pricingStatusError&&typeof pricingStatus.systemFreePricing==='boolean';
 const minimumQuote=pricingStatus?.systemFreePricing===false&&materialsTotal!==null?systemMinimumQuote(items,pricingStatus.systemMarkupPercent,expenses,0,'materialPrice'):null,belowMinimum=!!minimumQuote&&salePrice!==''&&belowSystemMinimum(salePrice,minimumQuote.minimum);
 const cost=materialTotal(items,'cost'),profit=(+salePrice||0)-cost-(+expenses||0);
 const add=p=>{if(!items.some(i=>i.id===p.id))setItems(current=>current.some(i=>i.id===p.id)?current:[{...p,availableQty:+p.qty||0,qty:''},...current])};
 const installerId=selectedId??(onlyAssigned?installers[0].id:'');
 const installer=installers.find(u=>String(u.id)===String(installerId));
 const resetForm=()=>{
  setWarranty(blankWarranty());setItems([]);setParty('');setCustomerId(null);setInstallerId(null);
  setScheduleEnabled(false);setBooking(null);setQ('');setInstallDate('');setInstallTime('');
  setAddress('');setSalePrice('');setNotes('');
 };
 const localDraft=useInvoiceDraft({kind:'system',profile:contact,inventory,parties:customers,installers,items:draftItems,
  fields:{warehouseId:inventory.warehouseId,partyId:customer?.id,installerId:selectedId,address,notes,installDate,installTime,salePrice,scheduleEnabled,warranty},
  onRestore:(data,rows)=>{
   setItems(rows.items);setWarranty(rows.warranty);setParty(rows.party?.name||'');setCustomerId(rows.party?.id??null);
   setInstallerId(rows.installer?.id??null);setAddress(data.address);setNotes(data.notes);setSalePrice(data.salePrice);
   setBooking(null);setScheduleEnabled(data.scheduleEnabled);setInstallDate(data.installDate);setInstallTime(data.installTime);
  },onReset:resetForm
 });
 const doc=(customerCopy=true)=>{
  const d=salesDocument({creatorName:userDisplayName(contact),creatorPhone:contact?.phone,warehouseId:Number(inventory.warehouseId),warehouseName:inventory.warehouseName,warranty:warrantyPolicy(warranty,items),draft:true,kind:'system',receipt_no:'مسودة',party_name:party,created_at:new Date().toISOString(),installerName:userDisplayName(installer),installation_status:'pending',customer_address:address,customer_phone:customer?.phone,install_date:scheduleEnabled?installDate:'',install_time:scheduleEnabled?installTime:'',notes,total:Number(salePrice||0),items:items.map(i=>({...i,product_name:i.name,brand_name:i.brand}))},customerCopy);
  return a4(d.title,d.body,d.total,d.subtitle);
 };
 const shareWarehouse=()=>shareA4('وصل-منظومة-مخزني','وصل مخزني - '+(party||''),doc(false));
 const debt=useCustomerDebt(contact,customer?.id,Number(salePrice)||0);
 const checks=systemSaleChecks({
  party,inventory,installer,installers,address,scheduleEnabled,installDate,installTime,installerId,booking,
  items,products,materialPrices,pricingReady,pricingStatus,pricingStatusError,materialsTotal,minimumQuote,
  belowMinimum,salePrice,expenses,warranty
 });
 if(debt.blocked&&!checks[3])checks[3]='السعر يتجاوز سقف الدين المتاح. راجع التسعير أو سجّل تسديداً.';
 const firstIssue=checks.findIndex(Boolean);
 const ready=firstIssue===-1;
 const preview=systemPricePreview({
  items,materialsTotal,pricesReady:materialPrices.ready,priceError:materialPrices.error,
  inventoryReady:inventory.ready,inventoryError:inventory.error,lineError:checks[2],price:salePrice
 });
 const priceWarning=preview.difference<0;
 const linesReady=inventory.ready&&!checks[2];
 useEffect(()=>{if(saved)jumpToStep('saved');},[saved]);
 const saveSystem=async()=>{
  if(saving||localDraft.offline)return;
  if(!ready)return jumpToStep(firstIssue+1);
  setSaving(true);
  try{
   const clientDraft=localDraft.prepare();
   const ok=await onSave({
    clientDraft,accessRevision:contact?.access_revision,saleCustomerId:customer?.id,systemMaterialPriceTokens:materialPrices.tokens,valuationRevision:inventory.valuationRevision,
    warehouseId:Number(inventory.warehouseId),warehouseName:inventory.warehouseName,
    warranty:warrantyPolicy(warranty,items),items:items.map(i=>({...i,qty:+i.qty||0})),
    total:+salePrice,expenses:+expenses||0,cost,profit,currency:'IQD',party,notes,cash:true,
    installerId,installDate:scheduleEnabled?installDate:'',installTime:scheduleEnabled?installTime:'',
    customerAddress:address,customerPhone:customer?.phone||'',installationStatus:'pending'
   });
   if(!ok)return;
   localDraft.complete(clientDraft);inventory.refresh();
   if(ok.receiptNo){
    const d=salesDocument({kind:'system',...ok,installerName:userDisplayName(installer),installation_status:'pending',customer_address:address,customer_phone:customer?.phone,install_date:scheduleEnabled?installDate:'',install_time:scheduleEnabled?installTime:'',notes,warranty:ok.warranty||warrantyPolicy(warranty,items),party_name:party,created_at:ok.date||new Date().toISOString(),total:Number(salePrice),items:items.map(i=>({...i,product_name:i.name,brand_name:i.brand}))});
    setSaved({id:ok.id,number:ok.receiptNo,token:ok.warrantyToken,html:a4(d.title,d.body,d.total,d.subtitle)});
   }else setSaved(null);
   resetForm();
   if(!ok.receiptNo)alert('تم حفظ المنظومة وإسناد مهمة التنصيب للمهندس')
  }finally{setSaving(false)}
 };
 if(localDraft.pending)return localDraft.panel;
 const saveHint=ready?priceWarning&&<button type="button" className="systemReviewIssue systemReviewPriceAlert" onClick={()=>jumpToStep(4)}>
  <b>سعر البيع أقل من مجموع المواد</b>
  <strong>{priceDistance(preview.difference)}</strong>
  <span>اضغط لمراجعة السعر قبل الحفظ.</span>
 </button>:<div role="status">
  <button type="button" className="systemReviewIssue" onClick={()=>jumpToStep(firstIssue+1)}>
   <b>أكمل الخطوة {firstIssue+1} · {steps[firstIssue]}</b>
   <span>{checks[firstIssue]}</span>
  </button>
 </div>;
 const review=<div className="systemReview" id="system-step-5" tabIndex={-1} aria-labelledby="system-title-5">
  <StepHeading number={5} title="مراجعة الفاتورة" complete={ready} priceWarning={priceWarning}/>
  <dl>
   {[
    ['العميل',party,1],['مخزن التجهيز',inventory.warehouseName,1],
    ['مهندس التنصيب',installer&&userDisplayName(installer),2],['العنوان',address.trim(),2],
    ['الموعد',scheduleEnabled?[installDate,installTime].filter(Boolean).join(' '):'دون موعد محدد',2],
    ['الضمان',warranty.enabled?'مضاف':'دون ضمان',4]
   ].map(([label,value,step])=><div key={label}><dt>{label}</dt><dd><button type="button" aria-label={'مراجعة '+label+'، '+(value||'غير محدد')} onClick={()=>jumpToStep(step)}><bdi>{value||'غير محدد'}</bdi><AppIcon name="chevron" size={13}/></button></dd></div>)}
  </dl>
  <button className="systemReviewEdit" type="button" onClick={()=>jumpToStep(3)}>مراجعة المواد والكميات<AppIcon name="chevron" size={15}/></button>
 </div>;
 return <>
  {saved&&<section id="system-step-saved" tabIndex={-1} className="warrantySaved systemSaleSaved">
   <h2>تم حفظ فاتورة المنظومة <bdi>#{saved.number}</bdi></h2>
   <p>أُسندت مهمة التنصيب إلى المهندس.</p>
   {saved.token&&<a href={warrantyUrl(saved.token)} target="_blank" rel="noopener noreferrer">فتح شهادة الضمان</a>}
   <ReportActions enabled html={saved.html} filename={'فاتورة-منظومة-'+saved.number}/>
   <div className="systemSavedActions">{saved.id&&onFollow&&<button type="button" onClick={()=>onFollow(String(saved.id))}>متابعة التجهيز والتنصيب</button>}
    <button type="button" onClick={()=>setSaved(null)}>إغلاق</button>
   </div>
  </section>}
  {localDraft.panel}
  <InvoiceShell kind="system" operation={operation} title="فاتورة بيع منظومة" saving={saving} className="systemWorkspace azmSystemSale" checkoutIntro={review}>
   <nav className="systemProgress" aria-label="خطوات فاتورة المنظومة">
    {steps.map((text,index)=>{
     const warning=priceWarning&&index>=3;
     const complete=index===4?ready:!checks[index]&&(index!==3||linesReady);
     return <button type="button" key={text} data-warning={warning} data-complete={complete&&!warning} aria-current={(ready?4:firstIssue)===index?'step':undefined}
      aria-label={text+(warning?'، راجع السعر':complete?'، مكتمل':'')} onClick={()=>jumpToStep(index+1)}>
      <span>{warning?<AppIcon name="info" size={16}/>:complete?<AppIcon name="check" size={16}/>:index+1}</span>{text}
     </button>;
    })}
   </nav>
   <SaleStep number={1} title="العميل ومخزن التجهيز" className="systemCustomerSection" complete={!checks[0]}>
    <div className="deskMeta">
     <InvoiceField label="العميل"><PartySearch rows={customers} value={party} selectedId={customerId} onSelectRow={row=>{setCustomerId(row?.id??null);setParty(row?.name||'');}}/></InvoiceField>
     <WarehouseField inventory={inventory} disabled={saving} label="مخزن تجهيز المنظومة"/>
    </div>
   </SaleStep>
   <SaleStep number={2} title="بيانات التنصيب" className="deskInstall" complete={!checks[1]}>
    <div className="deskInstallGrid"><InvoiceField label="مهندس التنصيب"><select aria-label="مهندس التنصيب" required disabled={!installers.length} value={installerId} onChange={e=>setInstallerId(e.target.value)}><option value="">اختر مهندس التنصيب</option>{installers.map(u=><option key={u.id} value={u.id}>{userDisplayName(u)}</option>)}</select>{!installers.length?<small role="status">{contact.is_admin?'أضف مهندس تنصيب فعّالاً من المستخدمين والصلاحيات.':'لا يوجد مهندس تنصيب متاح لحسابك. راجع مدير البرنامج لتعيين مهندس.'}</small>:onlyAssigned&&<small>المهندس المخصّص لحسابك</small>}</InvoiceField><InvoiceField label="عنوان التنصيب"><input aria-label="عنوان التنصيب" value={address} onChange={e=>setAddress(e.target.value)} required placeholder="المنطقة، الشارع، أقرب نقطة دالة"/></InvoiceField></div>
    <label className="deskSchedule">
     <input aria-label="تحديد موعد التنصيب" disabled={!installers.length} type="checkbox" checked={scheduleEnabled} onChange={e=>{setScheduleEnabled(e.target.checked);setBooking(null);if(!e.target.checked){setInstallDate('');setInstallTime('')}}}/>
     <span><b>تحديد موعد التنصيب</b> · اختياري
      {!scheduleEnabled&&<small>دون موعد، تظهر المهمة يوميًا للمهندس حتى إنجازها.</small>}
     </span>
    </label>
    {scheduleEnabled&&<div className="deskDates"><InvoiceField label="يوم التنصيب"><input aria-label="يوم التنصيب" required type="date" value={installDate} onChange={e=>setInstallDate(e.target.value)}/></InvoiceField><InvoiceField label="ساعة التنصيب"><input aria-label="ساعة التنصيب" required type="time" value={installTime} onChange={e=>setInstallTime(e.target.value)}/></InvoiceField></div>}{scheduleEnabled&&<InstallationCalendar date={installDate} selectedInstallerId={installerId} selectedTime={installTime} onAvailability={setBooking} onEngineerChange={setInstallerId} onPick={v=>{setInstallerId(v.installerId);setInstallDate(v.date);setInstallTime(v.time);}}/>}
   </SaleStep>
   <SaleStep number={3} title="المواد والكميات" className="systemMaterials" complete={!checks[2]}>
    <div className="deskBody"><InvoiceCatalog placeholder="المادة أو الكود" availableOnly products={products} items={items} query={q} onQuery={setQ} onAdd={add}/><InvoiceItems products={products} items={items} kind="system" materialPricesReady={materialPrices.ready} materialPriceError={materialPrices.error} onEdit={(id,k,value)=>setItems(items.map(i=>i.id===id?{...i,[k]:value}:i))} onRemove={id=>setItems(items.filter(i=>i.id!==id))}/></div>
    {items.length>0&&checks[2]&&<p className="systemLineWarning" role="status">{checks[2]}</p>}
   </SaleStep>
   <SaleStep number={4} title="تسعير المنظومة" className="systemPricingSection" complete={linesReady&&!checks[3]} priceWarning={priceWarning}>
    <SystemPriceField
     preview={preview} price={salePrice} onChange={setSalePrice} onMaterials={()=>jumpToStep(3)}
     status={pricingStatus} error={materialPrices.error||pricingStatusError}
     reload={()=>{materialPrices.refresh();void reloadPricing();}}
     quote={minimumQuote} belowMinimum={belowMinimum}
     onUseMinimum={minimumQuote?()=>setSalePrice(String(minimumQuote.minimum)):undefined}
    />
    <CustomerDebtNotice debt={debt} disabled={saving}/>
    <p className="systemExpenseNotice"><AppIcon name="info" size={17}/>
     <span>تُخصم مصاريف التنصيب من الربح عند اعتمادها وإغلاق الملف.</span>
    </p>
    <div className="systemInvoiceOptions">
     <InvoiceField label="ملاحظات الفاتورة · اختياري">
      <textarea aria-label="ملاحظات الفاتورة" rows={2} placeholder="تعليمات التجهيز أو تفاصيل إضافية"
       value={notes} onChange={e=>setNotes(e.target.value)}/>
     </InvoiceField>
     <WarrantyEditor value={warranty} items={items} onChange={setWarranty}/>
    </div>
    <button type="button" className="systemReviewJump" onClick={()=>jumpToStep(5)}>التالي · مراجعة الفاتورة<AppIcon name="chevron" size={16}/></button>
   </SaleStep>
   <InvoiceSummary entries={[
    ['عدد الأصناف',items.length],
    ['مجموع الكميات',items.length?materialItemTotal(items):'—'],
    ['مجموع أسعار المواد بالمفرد',preview.state==='ready'?formatWholeDinar(preview.total)+' د.ع':'—'],
    [personalPrices?'ربح المستخدم قبل مصاريف التنصيب':'ربح الشركة حسب الكلفة الفعلية',!linesReady||!Number(salePrice)?'—':preview.state==='hidden'||hiddenCost||cost===null?'يُحسب عند الحفظ':fmt(profit)+' د.ع']
   ]} label="سعر المنظومة" total={salePrice} empty={!Number(salePrice)}/>
   <InvoiceActions saveHint={saveHint} saveDisabled={!ready||localDraft.offline} documentHtml={()=>doc(true)} draftTitle="معاينة وطباعة نسخة العميل"
    documentName={'فاتورة-منظومة-'+(party||'عميل')} saving={saving} onSave={saveSystem} saveLabel="حفظ المنظومة وإسناد التنصيب">
    <button onClick={()=>openA4(doc(false))}>معاينة النسخة المخزنية</button><button onClick={()=>saveA4(doc(false),'وصل-منظومة-مخزني')}>حفظ نسخة المخزن</button><button onClick={()=>shareWarehouse()}>مشاركة للمخزن</button>
   </InvoiceActions>
  </InvoiceShell>
 </>;
}
