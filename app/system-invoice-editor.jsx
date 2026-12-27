'use client';
import CustomerDebtNotice,{useCustomerDebt} from './customer-debt-notice';
import {creditSaleChange} from './debt-limit-utils.mjs';

import {formatWholeDinar} from './money-format.mjs';
import {userDisplayName} from './user-name-utils.mjs';

import {useEffect,useMemo,useRef,useState} from 'react';
import {useOperationStatus} from './operation-controls';
import SystemPriceField from './system-pricing-notice';
import {priceDistance,systemPricePreview} from './system-price-preview.mjs';
import {readSystemMaterialPrices,useSystemMaterialPrices} from './use-system-material-prices';
import {salesAuthorizationKey} from './sales-read-scope.mjs';
import {systemMinimumQuote,systemMaterialTotal,systemEditStock,systemEconomicsChanged,belowSystemMinimum,systemEditPricingPercent} from './system-pricing-utils.mjs';
import SystemAppointment from './system-appointment';
import {SaleStep,SaleOptions} from './sale-form';
import {bookingSelectionKey} from './installation-utils.mjs';
import {useWarehouseInventory,WarehouseField} from './warehouse-data';
import {InvoiceShell,InvoiceField,InvoiceCatalog,InvoiceItems,InvoiceSummary,InvoiceActions} from './invoice-workspace';
import PartySearch from './party-search';
import {selectableInstallers,originalAppointmentUnchanged} from './installer-assignments.mjs';
import {warrantyPolicy,warrantyError} from './warranty-utils.mjs';
import {invoiceError} from './review-utils.mjs';
import {salesDocument} from './sales-document.mjs';
import {money} from './supplier-utils.mjs';
import {currentSaleItems,usesPersonalSalePrices} from './inventory-valuation.mjs';
export default function SystemInvoiceEditor({profile,original,customers,staff,products:catalogProducts,onUpdate,onCancel,onSaved,a4,canEditExpenses=false}){
 const [installationAmount,setInstallationAmount]=useState(String(original.installationExpenses||'')),[scheduleEnabled,setScheduleEnabled]=useState(!!original.installDate&&!!original.installTime);
 const [draftItems,setItems]=useState(original.items),[query,setQuery]=useState(''),[party,setParty]=useState(original.currentCustomerName||customers.find(c=>String(c.id)===String(original.partyId))?.name||original.party),[partyId,setPartyId]=useState(original.partyId??null),[installerId,setInstallerId]=useState(original.installerId||''),[address,setAddress]=useState(original.customerAddress),[date,setDate]=useState(original.installDate||''),[time,setTime]=useState((original.installTime||'').slice(0,5)),[total,setTotal]=useState(String(original.total)),[notes,setNotes]=useState(original.notes||''),[warranty,setWarranty]=useState(original.warranty),[booking,setBooking]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const catalogVersion=useMemo(()=>JSON.stringify(catalogProducts||[]),[catalogProducts]);
 const inventory=useWarehouseInventory({invoiceKind:'system',versionKey:catalogVersion,initialWarehouseId:original.warehouseId});
 const personalPrices=usesPersonalSalePrices(profile);
 const valuedItems=currentSaleItems(draftItems,inventory.products,original.items,personalPrices,true);
 const materialsChanged=systemEconomicsChanged(original,valuedItems,original.total);
 const sourceInvoice=materialsChanged||Number(total)!==Number(original.total)?null:original.id;
 const materialPrices=useSystemMaterialPrices(valuedItems,sourceInvoice,salesAuthorizationKey(profile)),items=materialPrices.items;
 const materialsTotal=systemMaterialTotal(items);
 const products=useMemo(()=>systemEditStock(inventory.products,original.items),[inventory.products,original.items]);
 const installationExpenses=canEditExpenses?Number(installationAmount||0):Number(original.installationExpenses||0),expenses=Number(original.expenses||0)+installationExpenses,installers=selectableInstallers(profile,staff);
 const installer=installers.find(s=>s.id===installerId);
 const priorAssignment=!!original.installerId&&!installers.some(s=>s.id===original.installerId);
 const keepPrior=priorAssignment&&installerId===original.installerId;
 const unchanged=originalAppointmentUnchanged(original,installerId,scheduleEnabled?date:'',scheduleEnabled?time:'');
 function chooseInstaller(id){
  if(id===installerId)return;
  setInstallerId(id);
  setBooking(null);
  if(priorAssignment&&id===original.installerId){
   setDate(original.installDate||'');setTime((original.installTime||'').slice(0,5));
   setScheduleEnabled(!!original.installDate&&!!original.installTime);
  }
 }
 const [bookingAttempted,setBookingAttempted]=useState(false);
 const selection=bookingSelectionKey(date,installerId,time,original.id);
 const bookingError=scheduleEnabled&&!keepPrior&&date&&time&&installerId
  &&(booking?.key!==selection||!booking.valid)
  ?booking?.key===selection&&booking.conflict?'الموعد محجوز. اختر وقتًا آخر.':'انتظر تحميل الحجوزات أو أعد تحديث الجدول.'
  :'';
 const operation=useOperationStatus();
 const {data:pricingStatus,error:pricingStatusError,reload:reloadPricing}=operation,pricingReady=!!pricingStatus&&!pricingStatusError&&typeof pricingStatus.systemFreePricing==='boolean';
 const requiredPercent=systemEditPricingPercent(pricingStatus,original,items,total),minimumQuote=materialsTotal===null||requiredPercent==null?null:systemMinimumQuote(items,requiredPercent,original.expenses||0,installationExpenses,'materialPrice'),belowMinimum=!!minimumQuote&&total!==''&&belowSystemMinimum(total,minimumQuote.minimum);
 const lineError=invoiceError(items.map(i=>({...i,price:0})),products,'system');
 const preview=systemPricePreview({
  items,materialsTotal,pricesReady:materialPrices.ready,priceError:materialPrices.error,
  inventoryReady:inventory.ready,inventoryError:inventory.error,lineError,price:total,expenses
 });
 const priceGap=preview.afterExpenses??preview.difference;
 const priceNotice=priceGap<0&&!belowMinimum&&<p className="systemEditPriceWarning">
  سعر البيع أقل من {preview.afterExpenses!=null?'المواد والمصاريف':'مجموع المواد'} بمقدار <b>{priceDistance(priceGap)}</b>
 </p>;
 const minimumRequest=useRef(null),activeTerms=useRef(''),[checkingMinimum,setCheckingMinimum]=useState(false);
 activeTerms.current=JSON.stringify([original.id,salesAuthorizationKey(profile),items.map(i=>[i.id,i.qty]),total,expenses,pricingStatus?.systemMarkupPercent,pricingStatus?.systemFreePricing]);
 useEffect(()=>()=>minimumRequest.current?.abort(),[]);
 async function useCurrentMinimum(){
  if(!minimumQuote||pricingStatus.systemFreePricing||busy||checkingMinimum)return;
  if(sourceInvoice===null){setTotal(String(minimumQuote.minimum));return;}
  // Accepting a different total reprices the agreement. Read today's prices
  // before filling that amount, even while the original terms are displayed.
  const controller=new AbortController(),terms=activeTerms.current;
  minimumRequest.current=controller;setCheckingMinimum(true);setError('');
  const timeout=setTimeout(()=>controller.abort(),15000);
  try{
   const ids=[...new Set(items.map(item=>Number(item.id)))];
   const {prices}=await readSystemMaterialPrices(ids,null,controller.signal);
   if(terms!==activeTerms.current||controller.signal.aborted)return;
   const fresh=items.map(item=>({...item,materialPrice:prices.get(String(item.id))}));
   const quote=systemMinimumQuote(fresh,pricingStatus.systemMarkupPercent,original.expenses||0,installationExpenses,'materialPrice');
   if(quote)setTotal(String(quote.minimum));
   else setError('أدخل سعر المنظومة المتفق عليه. يتحقق النظام من الحد الأدنى عند الحفظ.');
  }catch(failure){if(terms===activeTerms.current)setError(controller.signal.aborted?'تعذّر تحديث أسعار المواد. أعد المحاولة.':failure.message);}
  finally{clearTimeout(timeout);minimumRequest.current=null;setCheckingMinimum(false);}
 }
 const customer=partyId!=null?customers.find(c=>String(c.id)===String(partyId)):customers.find(c=>c.name===party);
 const debt=useCustomerDebt(profile,customer?.id,creditSaleChange(customer?.id,total,original));
 const changes={...original,accessRevision:profile?.access_revision,systemMaterialPriceTokens:materialPrices.tokens,...(canEditExpenses?{requestedInstallationExpenses:installationExpenses}:{}),valuationRevision:inventory.valuationRevision,items,party,partyId,saleCustomerId:partyId,installerId,customerAddress:address,customerPhone:customer?.phone??(party===original.party?original.customerPhone:''),installDate:scheduleEnabled?date:'',installTime:scheduleEnabled?time:'',total:Number(total),notes,warranty:warrantyPolicy(warranty,items),mode:original.cash?'cash':'credit'};
 function draftDocument(){
  const d=salesDocument({...changes,draft:true,party_name:party,created_at:original.date,
   customer_address:address,customer_phone:changes.customerPhone,
   install_date:changes.installDate,install_time:changes.installTime,
   installerName:keepPrior?original.installerName:userDisplayName(installer),
   items:items.map(i=>({...i,product_name:i.name,brand_name:i.brand}))});
  return a4(d.title,d.body,d.total,'مسودة تعديل غير محفوظة');
 }
 async function save(){
  if(busy||debt.blocked)return;setError('');if(!materialPrices.ready){setError(materialPrices.error||'انتظر تحميل أسعار المواد.');return;}if(!pricingReady){setError('انتظر تأكيد سياسة تسعير المنظومات أو حدّث الحالة.');return;}if(belowMinimum){setError('أقل سعر بيع مسموح: '+money(minimumQuote.minimum)+' د.ع؛ الربح الكلي لا يقل عن '+minimumQuote.percent+'٪');return;}
  const invalid=canEditExpenses&&(!Number.isFinite(installationExpenses)||installationExpenses<0||installationExpenses>1e9)?'أدخل مصاريف تنصيب صحيحة':!inventory.ready?'انتظر تحميل المخزن':!party?'اختر الزبون':!installer&&!(keepPrior&&unchanged)?'اختر مهندس التنصيب المسموح لحسابك':!address.trim()?'اكتب عنوان التنصيب':scheduleEnabled&&(!date||!time)?'حدد يوم وساعة الموعد أو اختر بدون موعد':!Number.isFinite(Number(total))||Number(total)<=0?'اكتب سعر المنظومة':lineError||warrantyError(warranty,items);
  if(invalid){setError(invalid);return;}
  setBookingAttempted(true);
  if(bookingError)return;
  setBusy(true);
  try{if(await onUpdate(original,changes))await onSaved();}
  catch(e){setError(e.message||'تعذر حفظ التعديل.');}
  finally{setBusy(false);}
 }
 return <InvoiceShell kind="system" operation={operation} title="تعديل فاتورة بيع منظومة"
  className="systemWorkspace azmSystemSale systemAmendment" saving={busy} editing={{number:original.receiptNo,date:original.date}}>
  <SaleStep number={1} title="العميل ومخزن التجهيز" className="systemCustomerSection">
   <div className="deskMeta">
    <InvoiceField label="الزبون">
     <PartySearch rows={customers} value={party} selectedId={partyId}
      onSelectRow={row=>{setParty(row?.name||'');setPartyId(row?.id??null);}}/>
    </InvoiceField>
    <WarehouseField inventory={inventory} disabled label="مخزن تجهيز المنظومة"/>
   </div>
  </SaleStep>
  <SaleStep number={2} title="بيانات التنصيب" className="deskInstall">
   <div className="deskInstallGrid">
    <InvoiceField label="مهندس التنصيب">
     <select aria-label="مهندس تعديل الفاتورة" value={installerId} onChange={e=>chooseInstaller(e.target.value)}>
      <option value="">اختر المهندس</option>
      {priorAssignment&&<option value={original.installerId}>{original.installerName||'المهندس السابق'} · إبقاء الإسناد السابق</option>}
      {installers.map(s=><option key={s.id} value={s.id}>{userDisplayName(s)}</option>)}
     </select>
    </InvoiceField>
    <InvoiceField label="عنوان التنصيب">
     <input aria-label="عنوان تعديل الفاتورة" value={address} onChange={e=>setAddress(e.target.value)}/>
    </InvoiceField>
   </div>
   {keepPrior&&<p className="saleEditNotice" role="status">الإسناد السابق محفوظ. لتغيير الموعد، اختر مهندسًا من القائمة المسموحة لحسابك.</p>}
   <SystemAppointment enabled={scheduleEnabled} onEnabled={setScheduleEnabled} disabled={keepPrior}
    date={date} time={time} onDate={setDate} onTime={setTime} installerId={installerId} invoiceId={original.id}
    onAvailability={setBooking}
    onPick={v=>{chooseInstaller(v.installerId);setDate(v.date);setTime(v.time);}}/>
  </SaleStep>
  <SaleStep number={3} title="المواد والكميات" className="systemMaterials saleMaterials">
  <div className="deskBody"><InvoiceCatalog placeholder="المادة أو الكود" availableOnly products={products} items={items} query={query} onQuery={setQuery} onAdd={p=>setItems(current=>current.some(i=>i.id===p.id)?current:[{...p,qty:''},...current])}/><InvoiceItems kind="system" materialPricesReady={materialPrices.ready} materialPriceError={materialPrices.error} products={products} items={items} onEdit={(id,key,value)=>setItems(current=>current.map(i=>i.id===id?{...i,[key]:value}:i))} onRemove={id=>setItems(current=>current.filter(i=>i.id!==id))}/></div>
   {lineError&&<p className="systemLineWarning" role="status">{lineError}</p>}
   {materialsChanged&&
    <p className="saleEditNotice" role="status">تغيير المواد يُعيد مراجعة التجهيز وإغلاق الملف.</p>}
  </SaleStep>
  <SaleStep number={4} title="سعر المنظومة والخيارات" className="systemPricingSection" priceWarning={priceGap<0||belowMinimum}>
  <SystemPriceField editing historical={sourceInvoice!==null} preview={preview} price={total} onChange={setTotal}
   expenses={expenses} status={pricingStatus} error={materialPrices.error||pricingStatusError}
   reload={()=>{materialPrices.refresh();void reloadPricing();}}
   quote={minimumQuote} belowMinimum={belowMinimum}
   minimumActionLabel={checkingMinimum?'جارٍ تحديث أسعار المواد…':sourceInvoice!==null?'استخدام الحد الأدنى الحالي للمنظومة':undefined}
   minimumActionDisabled={checkingMinimum||busy} onUseMinimum={minimumQuote?useCurrentMinimum:undefined}
  />
  <CustomerDebtNotice debt={debt} disabled={busy}/>
   {!canEditExpenses&&installationExpenses>0&&<p className="saleEditNotice">
    مصاريف التنصيب المعتمدة <bdi>{money(installationExpenses)} د.ع</bdi> · للعرض فقط
   </p>}
   <SaleOptions items={items} warranty={warranty} onWarranty={setWarranty} notes={notes}
    onNotes={setNotes} notesLabel="ملاحظات تعديل المنظومة"
    expense={canEditExpenses?{label:'مصاريف التنصيب',inputLabel:'تعديل مصاريف التنصيب المعتمدة',
     original:original.installationExpenses,value:installationAmount,onChange:setInstallationAmount}:null}>
    <p>عند الحفظ يُخصم فرق الزيادة فقط، ويُردّ فرق التخفيض إلى قاصة من دفع المصاريف.</p>
   </SaleOptions>
  </SaleStep>
  <InvoiceSummary saleItems={items} total={total} empty={!Number(total)} entries={[
   ["عدد الأصناف",items.length],
   ["مجموع أسعار المواد",preview.state!=="ready"?"—":formatWholeDinar(preview.total)+' د.ع'],
   ["مصاريف الفاتورة والتنصيب",money(expenses)+' د.ع']
  ]}/>
  {(error||bookingAttempted&&bookingError)&&<p className="workflowError" role="alert">{error||bookingError}</p>}
  <InvoiceActions saveHint={priceNotice} saveDisabled={debt.blocked||checkingMinimum||!inventory.ready||!pricingReady||!materialPrices.ready||belowMinimum}
   saving={busy} onSave={save} saveLabel="حفظ التعديل" onCancel={onCancel} documentHtml={draftDocument}
   documentName={'تعديل-منظومة-'+original.receiptNo}/>
 </InvoiceShell>;
}
