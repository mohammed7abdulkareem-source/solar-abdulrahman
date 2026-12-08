'use client';
import {useOperationStatus} from './operation-controls';
import SystemPricingNotice from './system-pricing-notice';
import {useSystemMaterialPrices} from './use-system-material-prices';
import {systemMinimumQuote,systemMaterialTotal,belowSystemMinimum} from './system-pricing-utils.mjs';
import {userDisplayName} from './user-name-utils.mjs';

import dynamic from 'next/dynamic';
import {createLatestLoader,watchWorkspaceRefresh} from './data-refresh.mjs';
import {rememberSection} from './recent-sections.mjs';
import {cloudSnapshotAccess} from './cloud-snapshot-access.mjs';
import {salesAuthorizationKey} from './sales-read-scope.mjs';
import {currentCashBalances} from './cash-read-balances.mjs';
import {needsCloudSnapshot} from './startup-pages.mjs';
import {currentSaleItems,hasHiddenSaleCost,usesPersonalSalePrices,newSaleItemWithApprovedPrice} from './inventory-valuation.mjs';
import {VALUATION_EVENT} from './valuation-events.mjs';
import {signOutDevice} from './auth-session-fetch.mjs';
import {confirmLogout} from './logout-confirm.mjs';
import {watchAuthSession,sessionKey,pendingLogout,rememberLogout,finishLogout,logoutStorageKey} from './auth-lifecycle.mjs';
import PhoneActions from './phone-actions';

import {useWarehouseInventory,WarehouseField} from './warehouse-data';
import WarehouseBadge,{useWarehouseStatuses} from './warehouse-badge';
import {purchaseInboundText,savedInvoiceMessage} from './purchase-inbound.mjs';
import usePurchaseInbound from './use-purchase-inbound';
import SalePreparation from './sale-preparation';
import WarrantyEditor from './warranty-editor';
import WarrantyManage from './warranty-manage';

import {blankWarranty,warrantyPolicy,warrantyError,warrantyUrl} from './warranty-utils.mjs';
import {canManageQuotes} from './access-utils.mjs';
import {useEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import {readProfitLocation,openProfitNoticeLocation,subscribeProfitLocation,currentLocationSearch,serverLocationSearch} from './profit-notification-route.mjs';


import {normalizeSearch} from './party-search-utils.mjs';



import {canEditExchangeRate} from './currency-utils.mjs';
import {saveCurrencyInvoice,deleteCurrencyPurchase,recoverCurrencyInvoice} from './currency-store.mjs';
import {restoreInvoiceAttempt,clearInvoiceAttempt} from './invoice-attempt.mjs';
import {OpeningBalanceFields,useReconciliation} from './reconciliation-workspace';
import {accountLabel,accountEffect} from './reconciliation-utils.mjs';
import {supabase,loadCloud,saveCloud,loginWithPassword,watchRefreshThrottle} from './supabase';
import {invoiceError,installationCost} from './review-utils.mjs';
import {isEngineer,isAdministrator,canOpenPage,canDeleteSale,canDeletePurchase,canAccessSupplier} from './access-utils.mjs';


import {bookingSelectionKey} from './installation-utils.mjs';






import NotificationCenter from './notification-center';
const DeletionRequests=dynamic(()=>import('./deletion-requests'));
const WholesalePricing=dynamic(()=>import('./wholesale-pricing.jsx'));
import ReceiptDeletionRecovery from './receipt-deletion-recovery.jsx';
import {deletionResultMessage} from './receipt-deletion.mjs';
import AppUpdate from './app-update';

import {deleteSale} from './delete-sale';
import PartySearch from './party-search';
import {InvoiceShell,InvoiceField,InvoiceCatalog,InvoiceItems,InvoiceSummary,InvoiceActions} from './invoice-workspace';

import {disablePush} from './push-client';



import MenuSymbol from './app-icons';
import {a4} from './document-template.mjs';
import AppFrame from './app-frame';
import useWorkspaceNavigation from './workspace-navigation';
import {WORKSPACE_HISTORY,workspaceEntry} from './workspace-history.mjs';
import PremiumDashboard from './premium-dashboard';
import ReportActions from './report-actions';
import {formatMoney,purchaseDisplayTotal,currencyUnit} from './money-format.mjs';


import {currencyLabel} from './fx-utils.mjs';

import {salesDocument} from './sales-document.mjs';
import UserPhone from './user-phone';
import {receiptNumber,matchesReceipt,supplierLedger,supplierDocument} from './supplier-utils.mjs';
import {sharePdf} from './pdf-share.mjs';
import {previewPdf,savePdf} from './pdf-preview.mjs';

function SectionLoading(){return <div className="empty" role="status">جاري فتح القسم…</div>;}
const InvoiceAttemptRecovery=dynamic(()=>import('./invoice-attempt-recovery'));
const PurchasesHub=dynamic(()=>import('./purchases-hub'),{loading:SectionLoading});
const ProductsManager=dynamic(()=>import('./products-manager'),{loading:SectionLoading});
const CustomerWorkspace=dynamic(()=>import('./customer-workspace'),{loading:SectionLoading});
const CurrencyInvoice=dynamic(()=>import('./currency-invoice'),{loading:SectionLoading});
const ExchangeRate=dynamic(()=>import('./exchange-rate'),{loading:SectionLoading});
const OperationControls=dynamic(()=>import('./operation-controls'),{loading:SectionLoading});
const InstallationWorkflow=dynamic(()=>import('./installation-workflow'),{loading:SectionLoading});
const InstallationCalendar=dynamic(()=>import('./installation-calendar'),{loading:SectionLoading});
const SalesHistory=dynamic(()=>import('./sales-history'),{loading:SectionLoading});
const PaymentHistory=dynamic(()=>import('./payment-history'),{loading:SectionLoading});
const TahseelWorkspace=dynamic(()=>import('./tahseel-workspace'),{loading:SectionLoading});
const PartyBalances=dynamic(()=>import('./party-balances'),{loading:SectionLoading});
const StatementSaleEditor=dynamic(()=>import('./archived-sale-editor').then(module=>module.StatementSaleEditor),{loading:SectionLoading});
const CustomerStatement=dynamic(()=>import('./customer-statement'),{loading:SectionLoading});
const DataReset=dynamic(()=>import('./data-reset'),{loading:SectionLoading});
const CashTransfers=dynamic(()=>import('./cash-transfers'),{loading:SectionLoading});
const CashWorkspace=dynamic(()=>import('./cash-workspace'),{loading:SectionLoading});
const UserAdminWorkspace=dynamic(()=>import('./user-admin-workspace'),{loading:SectionLoading});
const UserActivity=dynamic(()=>import('./user-activity'),{loading:SectionLoading});
const ProfitWorkspace=dynamic(()=>import('./profit-workspace'),{loading:SectionLoading});
const SupplierDirectory=dynamic(()=>import('./supplier-directory'),{loading:SectionLoading});
const SupplierBalances=dynamic(()=>import('./supplier-balances'),{loading:SectionLoading});
const SystemPayment=dynamic(()=>import('./system-payment'),{loading:SectionLoading});
const CapitalWorkspace=dynamic(()=>import('./capital-workspace'),{loading:SectionLoading});
const WarrantyScanner=dynamic(()=>import('./warranty-scanner'),{loading:SectionLoading});
const InventoryWorkspace=dynamic(()=>import('./inventory-workspace'),{loading:SectionLoading});
const WarehouseWorkspace=dynamic(()=>import('./warehouse-workspace'),{loading:SectionLoading});
const StockMovements=dynamic(()=>import('./warehouse-workspace').then(m=>m.StockMovements),{loading:SectionLoading});
const SupplierPayment=dynamic(()=>import('./supplier-workspace').then(m=>m.SupplierPayment),{loading:SectionLoading});
const SupplierStatement=dynamic(()=>import('./supplier-workspace').then(m=>m.SupplierStatement),{loading:SectionLoading});
const sections=[['◇','تعريف المواد','products','gold'],['◆','إضافة البراندات','brands','teal'],['♙','العملاء','customers','blue'],['♙','إضافة زبون','customerCreate','blue'],['▤','بيع جملة','sale','blue'],['↓','تسديد جملة','customerPayment','teal'],['☀','بيع منظومات','system','gold'],['☀↓','تسديد منظومات','systemPayment','gold'],['⌂','الموردون','suppliers','violet'],['≡','كشف حساب عميل','customerStatement','blue'],['≡','كشف حساب مورد','supplierStatement','violet'],['▤','المشتريات','purchasesHub','blue'],['🛒','فاتورة شراء','purchase','violet'],['▦','المخزون','stock','teal'],['▥','الصندوق','cash','blue'],['↗','الأرباح','profit','teal'],['↓','التسديدات السابقة','paymentHistory','teal'],['◆','رأس المال','capital','gold'],['🛠','التنصيبات','installations','teal'],['⚙','إيقاف البيع والشراء','operationControl','slate'],['♟','المستخدمون والصلاحيات','users','slate'],['↗','نشاط المستخدمين','userActivity','teal'],['↻','تحديثات البرنامج','updates','violet']];
const load=(k,d)=>{if(typeof window==='undefined')return d;try{return JSON.parse(localStorage.getItem(k))||d}catch{return d}};
const fmt=n=>n===''?'':Number(n||0).toLocaleString('en-US',{maximumFractionDigits:2});
const rawMoney=value=>String(value??'').replace(/,/g,'').trim();
const moneyValue=value=>rawMoney(value)===''?'':fmt(rawMoney(value));
const openA4=html=>previewPdf(html);
const saveA4=(html,name)=>savePdf(html,name);
const shareA4=async(title,text,html)=>{if(!html)return alert('تعذر تجهيز المستند');try{const result=await sharePdf(title,html);if(result==='downloaded')alert('تم تنزيل المستند PDF. افتح الملف واختر مشاركة ثم واتساب.')}catch(e){console.error('PDF share',e);alert('تعذر تجهيز PDF. جرّب زر «حفظ PDF» ثم شارك الملف المحفوظ.')}};

export default function Home(){
 const reconcile=useReconciliation(),customerAttempt=useRef(null);
 const [quoteDirty,setQuoteDirty]=useState(false);
 const [phoneEditor,setPhoneEditor]=useState(false);
 const [profitLaunch,setProfitLaunch]=useState(0);
 const profitSearch=useSyncExternalStore(subscribeProfitLocation,currentLocationSearch,serverLocationSearch);
 const profitRoute=readProfitLocation(profitSearch);
 const groupDialog=useRef(null);

 const [selectedStockTransfer,setSelectedStockTransfer]=useState('');
 const [selectedInbound,setSelectedInbound]=useState('');
 const [selectedWarehouse,setSelectedWarehouse]=useState('');
 const [warehouseLaunch,setWarehouseLaunch]=useState(0);
 const [selectedTransfer,setSelectedTransfer]=useState('');
 const [selectedSupplier,setSelectedSupplier]=useState('');
 const [partyLaunch,setPartyLaunch]=useState(null);
 const cloudUser=useRef(null),verifiedProfile=useRef(null);
 const activeSession=useRef(''),leavingSession=useRef(''),logoutJob=useRef(null),observeSession=useRef(null);
 const [logoutState,setLogoutState]=useState(''),[authUnavailable,setAuthUnavailable]=useState(false);
 const [startupRefresh,setStartupRefresh]=useState('');
 const [cashSnapshot,setCashSnapshot]=useState(null);
 const [cloudSyncError,setCloudSyncError]=useState('');
 const [deletionRequest,setDeletionRequest]=useState('');const [page,setPageState]=useState('home'); const [notificationJob,setNotificationJob]=useState(null); const [cloudReady,setCloudReady]=useState(false); const [homeGroup,setHomeGroup]=useState(null); const [sharedInstall,setSharedInstall]=useState(false); const [isStandalone,setIsStandalone]=useState(false); const [authUser,setAuthUser]=useState(null); const [profile,setProfile]=useState(null); const [staff,setStaff]=useState([]); const [authReady,setAuthReady]=useState(false); const [products,setProducts]=useState([]); const [brands,setBrands]=useState([]); const [installPrompt,setInstallPrompt]=useState(null); const [sessionUser,setSessionUser]=useState(null); const [updatesUnlocked,setUpdatesUnlocked]=useState(false); const [customers,setCustomers]=useState([]); const [suppliers,setSuppliers]=useState([]); const [tx,setTx]=useState([]); const [invoiceItems,setInvoiceItems]=useState([]); const [search,setSearch]=useState('');
 const navigation=useWorkspaceNavigation({page,onPage:setPageState,userId:authUser?.id,profile,dirty:page==='tahseel'&&quoteDirty,onLeave:(from,to)=>{if(from==='updates'&&to!==from)setUpdatesUnlocked(false);}});
 const setPage=navigation.go;
 useEffect(()=>{if(authUser?.id===profile?.id)rememberSection(profile,page);},[authUser?.id,profile,page]);
 const refreshLock=useRef(false);const [refreshing,setRefreshing]=useState(false);
 function applyVerifiedProfile(next){
  const changed=salesAuthorizationKey(next)!==salesAuthorizationKey(verifiedProfile.current);
  verifiedProfile.current=next;
  if(changed){
   setCloudReady(false);setCashSnapshot(null);setTx([]);setProducts([]);setBrands([]);setCustomers([]);setSuppliers([]);setStaff([]);
   setHomeGroup(null);setPartyLaunch(null);setSelectedSupplier('');setInvoiceItems([]);setSearch('');setCloudSyncError('');
  }
  setProfile(next);
 }
 const applyCloudData=d=>{if(!verifiedProfile.current?.active||d.userId!==cloudUser.current||d.authorizationKey!==salesAuthorizationKey(verifiedProfile.current))return;setProducts(d.products);setBrands(d.brands);setCustomers(d.customers);setSuppliers(d.suppliers);setTx(d.tx);setCashSnapshot(d.cashBalances?{...d.cashBalances,transactions:d.tx}:null);setCloudReady(true);setCloudSyncError('');};
 useEffect(()=>{if(!homeGroup)return;const previous=document.activeElement,overflow=document.body.style.overflow;document.body.style.overflow='hidden';groupDialog.current?.querySelector('button')?.focus();const key=e=>{if(e.key==='Escape')setHomeGroup(null);if(e.key==='Tab'){const nodes=[...groupDialog.current.querySelectorAll('button,a')],first=nodes[0],last=nodes.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}};document.addEventListener('keydown',key);return()=>{document.body.style.overflow=overflow;document.removeEventListener('keydown',key);previous?.focus?.();};},[homeGroup]);
 useEffect(()=>{
  const params=new URLSearchParams(window.location.search);
  if(params.get('section')==='deletionRequests')setDeletionRequest(params.get('deleteRequest')||'');
  let live=true,opening='',starting=true;
  const stopWatchingRefresh=watchRefreshThrottle(paused=>{
   if(starting)setStartupRefresh(mode=>mode==='password'?mode:paused?'waiting':'');
  });
  const readProfile=createLatestLoader(id=>supabase.from('profiles').select('*').eq('id',id).maybeSingle());
  const refreshProfile=async()=>{
   const id=cloudUser.current,key=activeSession.current,authorization=liveInvoiceAuthorization.current;
   const current=()=>live&&activeSession.current===key&&!leavingSession.current&&liveInvoiceAuthorization.current===authorization;
   if(!id||leavingSession.current)return;
   try{
    const {data:p,error}=await readProfile(id,{fresh:true});
    if(!current())return;
    if(error)throw error;
    applyVerifiedProfile(p||{id,active:false,is_admin:false,permissions:{}});
   }catch{if(current())applyVerifiedProfile({id,active:false,accessUnavailable:true,permissions:{}});}
  };
  const observer=watchAuthSession(supabase.auth,{
   onIdentity(session,event){
    if(session||event==='SIGNED_OUT'){starting=false;setStartupRefresh('');}
    const key=sessionKey(session),previous=activeSession.current,u=session?.user||null;
    activeSession.current=key;cloudUser.current=u?.id||null;
    if(previous!==key){
     finishLogout(previous);
     leavingSession.current='';logoutJob.current=null;
     setLogoutState('');setPhoneEditor(false);applyVerifiedProfile(null);setCloudReady(false);setCashSnapshot(null);
     setTx([]);setProducts([]);setBrands([]);setCustomers([]);setSuppliers([]);setStaff([]);setInvoiceItems([]);setSearch('');
     setPartyLaunch(null);setSelectedSupplier('');setSelectedWarehouse('');setSelectedStockTransfer('');setSelectedInbound('');setSelectedTransfer('');
     setNotificationJob(null);setHomeGroup(null);setUpdatesUnlocked(false);setDeletionRequest(params.get('deleteRequest')||'');setPageState('home');
     opening=key;
    }
    if(key&&pendingLogout()===key&&!leavingSession.current){
     leavingSession.current=key;setLogoutState('failed');applyVerifiedProfile(null);
    }
    setAuthUser(u);setAuthReady(true);setAuthUnavailable(false);
   },
   async onRead(session,event,isCurrent){
    const u=session.user,key=sessionKey(session);
    const current=()=>isCurrent()&&activeSession.current===key&&!leavingSession.current;
    if(!current())return;
    try{
     const {data:p,error}=await readProfile(u.id,{fresh:opening===key});
     if(!current())return;
     if(error)throw error;
     applyVerifiedProfile(p||{id:u.id,active:false,is_admin:false,permissions:{}});
     if(opening!==key&&event!=='INITIAL_SESSION'){
      loadCloud().then(data=>{if(current())applyCloudData(data);}).catch(()=>{if(current())setCloudSyncError('تعذر تأكيد أرصدة القاصات. أعد تحديث البيانات.');});
     }
     if(opening===key){
      opening='';
      const requested=params.get('section');
      if(requested&&[...sections.map(x=>x[2]),'wholesalePricing','tahseel','warranty','cashTransfers','customerDebts','supplierBalances','supplierPayment','exchangeRate','salesHistory','stockMovement','warehouse','deletionRequests'].includes(requested)&&canOpenPage(p,requested)){
       setPageState(requested);
       if(requested==='installations')setNotificationJob(params.has('job')?{id:params.get('job')}:null);
       if(requested==='cashTransfers')setSelectedTransfer(params.get('transfer')||'');
       if(requested==='deletionRequests')setDeletionRequest(params.get('deleteRequest')||'');
      }
      if(requested==='warehouse'){setSelectedWarehouse(params.get('job')||'');setSelectedStockTransfer(params.get('stockTransfer')||'');setSelectedInbound(params.get('inbound')||'');
       setPageState(params.get('stockTransfer')&&!p?.is_admin&&p?.user_type!=='warehouse'?(canOpenPage(p,'stock')?'stock':'home'):canOpenPage(p,'warehouse')?'warehouse':canOpenPage(p,'salesHistory')?'salesHistory':'home');}
     }
    }catch{if(current())applyVerifiedProfile({id:u.id,active:false,accessUnavailable:true,permissions:{}});}
   },
   onUnavailable(){setAuthUnavailable(true);}
  });
  observeSession.current=observer.receive;
  const h=e=>{e.preventDefault();setInstallPrompt(e);};
  const storage=e=>{
   if(e.key===logoutStorageKey&&e.newValue&&e.newValue===activeSession.current){
    leavingSession.current=e.newValue;setLogoutState('failed');applyVerifiedProfile(null);
   }
  };
  window.addEventListener('storage',storage);window.addEventListener('beforeinstallprompt',h);
  const installRequested=params.get('install')==='1',standalone=window.matchMedia('(display-mode: standalone)').matches||window.navigator.standalone===true;
  setIsStandalone(standalone);if(installRequested&&!standalone)setSharedInstall(true);
  setSessionUser(localStorage.getItem('solar_access_version')==='1'?'authorized':null);
  window.addEventListener('focus',refreshProfile);window.addEventListener('online',refreshProfile);window.addEventListener('solar-profile-changed',refreshProfile);
  const profileTimer=setInterval(()=>{if(document.visibilityState==='visible')void refreshProfile();},30000);
  return()=>{live=false;observeSession.current=null;observer.stop();stopWatchingRefresh();clearInterval(profileTimer);window.removeEventListener('storage',storage);
   window.removeEventListener('focus',refreshProfile);window.removeEventListener('online',refreshProfile);window.removeEventListener('solar-profile-changed',refreshProfile);window.removeEventListener('beforeinstallprompt',h);};
 },[]);
 const save=async(k,v,set)=>{const actorId=cloudUser.current;const scope=salesAuthorizationKey(verifiedProfile.current);const stillAuthorized=()=>actorId&&cloudUser.current===actorId&&salesAuthorizationKey(verifiedProfile.current)===scope;const previous={solar_products:products,solar_brands:brands,solar_customers:customers,solar_suppliers:suppliers,solar_tx:tx}[k];try{const receipts=await saveCloud(k,v,previous);if(!stillAuthorized())return false;set(k==='solar_tx'?v.map(t=>({...t,...receipts.find(r=>r.id===t.id)})):v);if(k==='solar_brands'||k==='solar_products'||k==='solar_tx'){try{applyCloudData(await loadCloud({fresh:true}))}catch{setCloudSyncError(k==='solar_tx'?'تم الحفظ؛ حدّث البيانات لتأكيد أرصدة القاصات.':'تم حفظ التعديل؛ حدّث البيانات لعرض البراند الحالي.')}}return receipts}catch(e){if(!stillAuthorized())return false;console.error(e);alert('لم يكتمل الحفظ. أعد تحميل البيانات وتحقق قبل إعادة المحاولة.');return false}};
 const savePayment=async(row)=>{const receipts=await save('solar_tx',[...tx,{...row,createdBy:authUser?.id,cashboxUserId:authUser?.id}],setTx);return receipts?{...row,...receipts.find(r=>r.id===row.id)}:null};
 const isAdmin=isAdministrator(profile),engineer=isEngineer(profile),accountScopeKey=salesAuthorizationKey(profile);
 const visibleCustomers=useMemo(()=>isAdmin?customers:customers.filter(c=>c.ownerId===authUser?.id),[isAdmin,customers,authUser?.id]);
 const confirmedCash=cashSnapshot?.transactions===tx?currentCashBalances(cashSnapshot,profile):null,userCash=confirmedCash?.own.IQD;
 const cash=confirmedCash?(isAdmin?confirmedCash.total:confirmedCash.own):null;
 useEffect(()=>{
  if(!profile?.id||!profile.active)return;
  let live=true;
  const access=cloudSnapshotAccess(profile);
  const stillCurrent=()=>live&&salesAuthorizationKey(verifiedProfile.current)===accountScopeKey;
  const sync=()=>{loadCloud({fresh:true}).then(d=>{if(stillCurrent())applyCloudData(d);}).catch(()=>{if(stillCurrent())setCloudSyncError('تعذّر تحديث بيانات الحساب. أعد المحاولة.');});};
  sync();
  const refreshEvents=watchWorkspaceRefresh(sync);
  if(access.staff)supabase.rpc('solar_staff_directory').then(({data,error})=>{if(!error&&stillCurrent())setStaff(data||[]);});
  let channel=supabase.channel('solar-scoped-'+profile.id).on('postgres_changes',{event:'*',schema:'public',table:'profiles',filter:'id=eq.'+profile.id},()=>window.dispatchEvent(new Event('solar-profile-changed')));
  const tables=[...(access.transactions?['transactions','transaction_items']:[]),...(access.catalog==='inventory'?['products']:[]),...(access.brands?['brands']:[]),...(access.customers?['customers']:[]),...(access.suppliers?['suppliers']:[]),...(access.cashBalances?['solar_cash_entries']:[])];
  for(const table of tables)channel=channel.on('postgres_changes',{event:'*',schema:'public',table},refreshEvents.schedule);
  channel.subscribe(refreshEvents.subscriptionChanged);
  return()=>{live=false;refreshEvents.stop();void supabase.removeChannel(channel);};
 },[accountScopeKey]);
 const refreshCloud=async(afterWrite=false)=>{if(refreshLock.current){if(afterWrite===true)applyCloudData(await loadCloud({fresh:true}));return;}refreshLock.current=true;setRefreshing(true);setCashSnapshot(null);try{const d=await loadCloud({fresh:true});applyCloudData(d);return true;}catch(error){setCloudSyncError('تعذر تحديث البيانات. تحقق من الاتصال وأعد المحاولة.');return false;}finally{refreshLock.current=false;setRefreshing(false);}};
 useEffect(()=>{if(!authUser?.id)return;const refresh=()=>{setCashSnapshot(null);loadCloud({fresh:true}).then(applyCloudData).catch(()=>setCloudSyncError('تعذر تأكيد أرصدة القاصات. أعد تحديث البيانات.'));};window.addEventListener(VALUATION_EVENT,refresh);return()=>window.removeEventListener(VALUATION_EVENT,refresh);},[authUser?.id]);

 const stockValue=products.reduce((s,p)=>s+(+(p.bookQty??p.qty)||0)*(+p.cost||0),0);
 const addMaster=async(type,e)=>{e.preventDefault();const form=e.currentTarget,f=new FormData(form);const row={name:f.get('name').trim(),phone:f.get('phone')||'',customerType:f.get('customerType')||'',ownerId:(profile?.is_admin&&f.get('ownerId'))||authUser?.id||null};
  if(type==='customers'){
   const payload={...row,customerType:row.customerType.includes('جملة')?'wholesale':'system',openingBalance:f.get('hasOpening')==='on'?Number(f.get('openingAmount'))*Number(f.get('openingDirection')):null};
   const key=JSON.stringify(payload);if(customerAttempt.current?.key!==key)customerAttempt.current={key,id:Date.now()};
   try{await reconcile('create_customer',{...payload,id:customerAttempt.current.id});customerAttempt.current=null;form.reset();try{await refreshCloud()}catch{alert('تم حفظ العميل؛ حدّث البيانات لإظهاره.')}return true}catch(error){alert(error.message||'تعذر حفظ العميل');return false}
  }
  const ok=await save('solar_suppliers',[...suppliers,{...row,id:Date.now()}],setSuppliers);if(ok!==false)form.reset();return ok;
 };
 const addProduct=async e=>{e.preventDefault();const form=e.currentTarget,f=new FormData(form);const next=products.reduce((m,p)=>Math.max(m,parseInt(String(p.code||'').replace(/\D/g,''))||0),0)+1;const row={id:Date.now(),code:String(next).padStart(4,'0'),name:f.get('name').trim(),brand:f.get('brand')||'',category:f.get('category')||'',cost:'',qty:0};const ok=await save('solar_products',[...products,row],setProducts);if(ok!==false)form.reset();return ok;};
 const transact=(kind,e)=>{e.preventDefault();const f=new FormData(e.currentTarget),pid=+f.get('product'),qty=+f.get('qty'),price=+f.get('price'),currency=f.get('currency'),cashMode=f.get('mode')==='cash';const p=products.find(x=>x.id===pid);if(!p)return alert('اختر مادة');if((kind==='sale'||kind==='system')&&p.qty<qty)return alert('الكمية غير كافية');const updated=products.map(x=>x.id===pid?{...x,qty:x.qty+(kind==='purchase'?qty:-qty),cost:kind==='purchase'?price:x.cost}:x);save('solar_products',updated,setProducts);const row={id:Date.now(),kind,product:p.name,qty,price,total:qty*price,currency,cash:cashMode,date:new Date().toISOString(),party:f.get('party')||'',cost:p.cost};save('solar_tx',[...tx,row],setTx);e.currentTarget.reset();alert('تم الحفظ')};
 const deleteInvoice=async(inv)=>{try{const result=inv.kind==='purchase'?await deleteCurrencyPurchase(inv,profile):['sale','system'].includes(inv.kind)?await deleteSale(inv.id,profile):null;if(result){void refreshCloud(true).catch(()=>setCloudSyncError('تم تأكيد الحذف؛ حدّث البيانات لعرض الأرصدة الحالية.'));alert(deletionResultMessage(result));}return result;}catch(e){alert(e.message);return false;}};
 const invoiceAttempt=useRef(null),[pendingInvoice,setPendingInvoice]=useState(null),[invoiceRecovery,setInvoiceRecovery]=useState(null),[checkingInvoice,setCheckingInvoice]=useState(false),[invoiceFeedback,setInvoiceFeedback]=useState(''),[invoiceReview,setInvoiceReview]=useState(null);
 const liveInvoiceAuthorization=useRef(accountScopeKey),previousInvoiceAuthorization=useRef(null);liveInvoiceAuthorization.current=accountScopeKey;
 useEffect(()=>{setInvoiceRecovery(null);setInvoiceFeedback('');setCheckingInvoice(false);if(['sale','purchase','system'].some(kind=>canOpenPage(profile,kind)))setPendingInvoice(restoreInvoiceAttempt(invoiceAttempt,profile.id));else{invoiceAttempt.current=null;setPendingInvoice(null);}},[profile?.id,profile?.active,profile?.user_type]);
 useEffect(()=>{const next=profile?.id?accountScopeKey:null,previous=previousInvoiceAuthorization.current;previousInvoiceAuthorization.current=next;if(previous===null||previous===next)return;setInvoiceItems([]);setSearch('');setInvoiceReview(null);setInvoiceRecovery(null);setInvoiceFeedback('');setCheckingInvoice(false);setPendingInvoice(null);},[accountScopeKey]);
 const invoiceUiCurrent=previousInvoiceAuthorization.current===null||previousInvoiceAuthorization.current===accountScopeKey,scopedInvoiceReview=invoiceUiCurrent?invoiceReview:null;
 const submitInvoice=async(kind,meta,items,original=null)=>{
  const actor=authUser?.id,authorization=accountScopeKey;setInvoiceFeedback('');
  try{const result=await saveCurrencyInvoice(invoiceAttempt,kind,meta,items,original);refreshCloud(true).catch(()=>setCloudSyncError('تم حفظ الفاتورة؛ تعذر تحديث عرض البيانات.'));return result;}
  catch(error){if(error.invoiceRecovery&&cloudUser.current===actor&&liveInvoiceAuthorization.current===authorization){setInvoiceRecovery(error.invoiceRecovery);error.invoiceRecoveryHandled=true;}throw error;}
  finally{if(cloudUser.current===actor&&liveInvoiceAuthorization.current===authorization)setPendingInvoice(invoiceAttempt.current);}
 };
 const checkInvoice=async()=>{if(checkingInvoice)return;const actor=authUser?.id,authorization=accountScopeKey;setCheckingInvoice(true);setInvoiceFeedback('');try{const status=await recoverCurrencyInvoice(invoiceAttempt);if(cloudUser.current!==actor||liveInvoiceAuthorization.current!==authorization)return;setPendingInvoice(invoiceAttempt.current);if(status.state==='saved')setInvoiceRecovery(status);else setInvoiceFeedback(status.state==='deleted'?'الوصل السابق محذوف. راجع البيانات الحالية قبل حفظ فاتورة جديدة.':'المحاولة السابقة غير محفوظة. راجع المسودة واضغط حفظ.');}catch{if(cloudUser.current===actor&&liveInvoiceAuthorization.current===authorization)setInvoiceFeedback('تعذر التحقق من الحفظ السابق. تحقق من الاتصال وأعد المحاولة.');}finally{if(cloudUser.current===actor&&liveInvoiceAuthorization.current===authorization)setCheckingInvoice(false);}};
 const acknowledgeInvoice=()=>{clearInvoiceAttempt(invoiceAttempt,authUser.id);setPendingInvoice(null);setInvoiceRecovery(null);setInvoiceFeedback('تم تأكيد الوصل السابق. المسودة الحالية لم تُحفظ؛ احفظها فقط إذا كانت عملية أخرى.');};
 const reviewRecoveredInvoice=invoice=>{clearInvoiceAttempt(invoiceAttempt,authUser.id);setPendingInvoice(null);setInvoiceRecovery(null);setInvoiceFeedback('');setInvoiceReview(invoice);setPage('salesHistory');window.scrollTo({top:0,behavior:'instant'});};
 const updateInvoice=async(oldInv,newInv)=>{
  try{await submitInvoice(oldInv.kind,{...newInv,mode:oldInv.kind==='sale'?(newInv.mode||(oldInv.cash?'cash':'credit')):(oldInv.cash?'cash':'credit')},newInv.items,oldInv);alert(oldInv.kind==='purchase'?'تم تعديل وصل الشراء وتصحيح كلفة وربح الكميات المتأثرة.':'تم تعديل الفاتورة مع حفظ كلف المبيعات السابقة');return true;}
  catch(e){if(oldInv.kind==='purchase')throw e;if(!e.invoiceRecoveryHandled)alert(e.message||'لم يكتمل التعديل. أعد المحاولة بنفس البيانات.');return false;}
 };

 const logout=async()=>{
  const key=activeSession.current,id=cloudUser.current;
  if(!key||logoutJob.current)return;
  if(leavingSession.current!==key&&!await confirmLogout())return;
  if(activeSession.current!==key||logoutJob.current)return;
  const job={};logoutJob.current=job;leavingSession.current=key;rememberLogout(key);
  applyVerifiedProfile(null);setLogoutState('working');
  const current=()=>logoutJob.current===job&&activeSession.current===key;
  const watchdog=setTimeout(()=>{if(current())setLogoutState('slow');},22000);
  try{
   await disablePush({userId:id,isCurrent:current,timeoutMs:5000}).catch(()=>{});
   if(!current())return;
   const {data,error:sessionError}=await supabase.auth.getSession();
   if(sessionError)throw sessionError;
   if(!current())return;
   if(sessionKey(data.session)!==key){observeSession.current?.('INITIAL_SESSION',data.session);finishLogout(key);return;}
   const {error}=await signOutDevice(supabase.auth,data.session,current);
   if(error)throw error;
   if(current())observeSession.current?.('SIGNED_OUT',null);
   finishLogout(key);
  }catch{if(current())setLogoutState('failed');}
  finally{clearTimeout(watchdog);if(current())logoutJob.current=null;}
 };
 if(sharedInstall&&!isStandalone)return <InstallFirst installPrompt={installPrompt} onInstalled={()=>{setSharedInstall(false);setIsStandalone(true)}}/>;
 if(logoutState)return <main className="loginPage"><div className="loginCard">
  <h2>{logoutState==='working'?'جاري تسجيل الخروج…':'تعذر تأكيد تسجيل الخروج'}</h2>
  {logoutState==='slow'&&<button type="button" onClick={()=>window.location.reload()}>إعادة المحاولة</button>}
  {logoutState==='failed'&&<button type="button" onClick={logout}>إعادة المحاولة</button>}
 </div></main>;
 if(!authUser&&startupRefresh==='waiting')return <main className="loginPage"><div className="loginCard"><h2>جاري تجديد جلسة الدخول</h2><p role="status">سنحاول فتح حسابك المحفوظ تلقائياً بعد قليل.</p><button type="button" onClick={()=>setStartupRefresh('password')}>الدخول بكلمة المرور</button></div></main>;
 if(!authUser&&startupRefresh==='password')return <AuthLogin onLogin={loginWithPassword}/>;
 if(!authReady&&authUnavailable)return <main className="loginPage"><div className="loginCard"><h2>تعذّر التحقق من جلسة الدخول</h2><button type="button" onClick={()=>window.location.reload()}>إعادة المحاولة</button></div></main>;
 if(!authReady)return <main className="loginPage"><div className="loginCard"><div className="loginLogo"><MenuSymbol name="sun" size={35}/></div><h1>عبدالرحمن سولار V4.1.45</h1><p>جاري التحقق من الحساب...</p></div></main>;
 if(!authUser)return <AuthLogin onLogin={loginWithPassword}/>;
 if(!profile||profile.id!==authUser.id)return <main className="loginPage"><div className="loginCard"><p>جاري تحميل الصلاحيات…</p><button onClick={logout}>تسجيل خروج</button></div></main>;
 const visibleTx=isAdmin?tx:tx.filter(t=>t.createdBy===authUser?.id);if(profile&&!profile.active)return <main className="loginPage"><div className="loginCard"><h2>{profile.accessUnavailable?'تعذّر التحقق من الصلاحيات':'الحساب موقوف'}</h2>{profile.accessUnavailable?<button onClick={()=>window.dispatchEvent(new Event('solar-profile-changed'))}>إعادة التحقق</button>:<p>راجع مدير البرنامج.</p>}<button onClick={logout}>تسجيل خروج</button></div></main>;
 if(!profile.phone||phoneEditor)return <UserPhone key={profile.id} profile={profile} onSaved={phone=>{if(cloudUser.current!==profile.id)return;setProfile(p=>({...p,phone}));setPhoneEditor(false);refreshCloud().catch(()=>{});}} onClose={profile.phone?()=>setPhoneEditor(false):undefined} onLogout={logout}/>;
 const navigate=next=>{if(!navigation.canGo(next))return false;setInvoiceReview(null);setPartyLaunch(null);if(next==='stock')setSelectedStockTransfer('');if(next==='installations'&&page!=='installations')setNotificationJob(null);if(next==='warehouse'){setSelectedInbound('');setSelectedWarehouse('');setSelectedStockTransfer('');setWarehouseLaunch(v=>v+1);}if(page==='updates'&&next!=='updates')setUpdatesUnlocked(false);if(['sale','purchase'].includes(next)&&next!==page){setInvoiceItems([]);setSearch('');}setPage(next,{confirmed:true});setHomeGroup(null);return true;};
 const shellTools=<NotificationCenter profile={profile} onInbound={id=>{if(navigate('warehouse'))setSelectedInbound(id)}} onDeleteRequest={id=>{if(navigate('deletionRequests'))setDeletionRequest(id)}} admin={isAdmin} warehouse={canOpenPage(profile,'warehouse')} onProfit={target=>{if(navigate('profit')){openProfitNoticeLocation(target,authUser.id,page==='profit');setProfitLaunch(v=>v+1);}}} onStockTransfer={id=>{if(navigate(isAdmin||profile.user_type==='warehouse'?'warehouse':'stock')){setSelectedStockTransfer(id);setSelectedWarehouse('');}}} onWarehouse={(id,event)=>{const invoice=tx.find(t=>String(t.id)===String(id));if(event==='warehouse_ready'&&invoice?.kind==='system'&&canOpenPage(profile,'installations')){if(navigate('installations'))setNotificationJob({id:String(id)});}else if(event==='warehouse_ready'){navigate('salesHistory');}else{if(navigate(canOpenPage(profile,'warehouse')?'warehouse':'salesHistory'))setSelectedWarehouse(id);}}} key={authUser.id} userId={authUser.id} onOpen={job=>{if(navigate('installations'))setNotificationJob({id:String(job)})}} onTransfer={id=>{if(navigate('cashTransfers'))setSelectedTransfer(id)}}/>;
 const accountTools=<><button type="button" className="userPhoneButton" aria-label="تعديل رقم هاتفي" onClick={()=>{if(quoteDirty&&!confirm('توجد تعديلات غير محفوظة في التحصيل. مغادرة القسم لتعديل رقم الهاتف؟'))return;setPhoneEditor(true);}}><MenuSymbol name="phone" size={19}/>رقم هاتفي على الوصولات</button><AppUpdate/></>;
 const followInstallation=canOpenPage(profile,'installations')?id=>{if(navigate('installations'))setNotificationJob({id:String(id)});}:undefined;
 const statementActions={
  onFollowInstallation:followInstallation,
  renderSaleEditor:({movementId,customerId,onSaved,onCancel})=><StatementSaleEditor key={customerId+'|'+movementId} movementId={movementId} customerId={customerId} onSaved={onSaved} onCancel={onCancel} profile={profile} products={products} customers={visibleCustomers} staff={staff} onUpdateInvoice={updateInvoice} a4={a4} openA4={openA4} saveA4={saveA4} shareA4={shareA4}/>,
  onDeleteInvoice:deleteInvoice
 };
 const shellStatus=<><ReceiptDeletionRecovery key={accountScopeKey} profile={profile} userId={profile.id} onChanged={refreshCloud}/>{invoiceUiCurrent&&(pendingInvoice||invoiceRecovery||invoiceFeedback)&&<InvoiceAttemptRecovery pending={pendingInvoice} recovery={invoiceRecovery} busy={checkingInvoice} feedback={invoiceFeedback} onCheck={checkInvoice} onClose={()=>setInvoiceRecovery(null)} onContinue={acknowledgeInvoice} onReview={invoiceRecovery?.invoice?.kind!=='purchase'&&canOpenPage(profile,'salesHistory')?reviewRecoveredInvoice:undefined} onDismiss={()=>setInvoiceFeedback('')}/>}{cloudSyncError&&<div className="workspaceSyncError" role="alert"><span>{cloudSyncError}</span><button type="button" disabled={refreshing} onClick={refreshCloud}>{refreshing?"جاري التحديث…":"إعادة المحاولة"}</button></div>}</>;
 const launchParty=(target,party)=>{if((['supplierPayment','purchase'].includes(target)&&!canAccessSupplier(profile,party))||!navigate(target))return;setPartyLaunch({target,id:party.id,name:party.name,customerType:party.customerType||party.customer_type,source:page});if(target==='supplierPayment'||target==='purchase')setSelectedSupplier(party.name);};
 const searchAccount=(target,party)=>{if(!canOpenPage(profile,target)||target==='suppliers'&&(!canOpenPage(profile,'supplierStatement')||!canAccessSupplier(profile,party))||!navigate(target))return false;setPartyLaunch({target,id:party.id,name:party.name,customerType:party.customerType,source:target,launchId:crypto.randomUUID()});return true;};
 const purchaseEntry=workspaceEntry(window.history.state,profile.id);
 const fromPurchases=purchaseEntry?.fromPurchases===true&&purchaseEntry.page===page;
 const purchases=visibleTx.filter(row=>row.kind==='purchase');
 const hubEditId=fromPurchases&&page==='purchase'?purchaseEntry.purchaseId:null;
 const hubInvoice=hubEditId?purchases.find(row=>String(row.id)===String(hubEditId)):null;
 function openPurchaseAction(target,row){
  if(!navigate(target))return;
  const entry=workspaceEntry(window.history.state,profile.id);
  if(entry?.page!==target)return;
  window.history.replaceState({...window.history.state,[WORKSPACE_HISTORY]:{...entry,fromPurchases:true,purchaseId:row?.id??null}},'');
 }
 function returnToPurchases(){
  const current=workspaceEntry(window.history.state,profile.id);
  if(current?.fromPurchases&&current.page===page&&current.index===purchaseEntry?.index)navigation.back();
 }
 const customerPayment=c=>launchParty((c.customerType||c.customer_type)==='wholesale'?'customerPayment':'systemPayment',c);
 const customerSale=c=>launchParty((c.customerType||c.customer_type)==='wholesale'?'sale':'system',c);
 const title={userActivity:'نشاط المستخدمين',purchasesHub:'المشتريات',wholesalePricing:'أسعار المواد',deletionRequests:'طلبات حذف الوصولات',paymentHistory:'التسديدات السابقة',operationControl:'إيقاف البيع والشراء',warranty:'فحص ضمان فاتورة',exchangeRate:'سعر الصرف',customerDebts:'مدينون العملاء',supplierBalances:'الموردون',tahseel:'التحصيل',warehouse:'تجهيز المخزن',stockMovement:'حركة المواد والزبائن',cashTransfers:'استلام وتسليم القاصة',salesHistory:'المبيعات السابقة',products:'تعريف المواد',brands:'إضافة البراندات',customers:'العملاء',customerCreate:'إضافة زبون',customerPayment:'تسديد جملة',systemPayment:'تسديد منظومات',supplierPayment:'تسديد مورد',suppliers:'إضافة الموردين',customerStatement:'كشف حساب عميل',supplierStatement:'كشف حساب مورد',purchase:'شراء',sale:'بيع جملة',system:'بيع منظومات',stock:'المخزن',cash:'الصندوق',profit:'التقارير والأرباح',capital:'رأس المال',installations:'التنصيبات',users:'المستخدمون والصلاحيات',updates:'تحديثات البرنامج'}[page];
 if(page!=='home'&&!canOpenPage(profile,page))return <AppFrame profile={profile} page={page} onNavigate={navigate} toolbar={shellTools} accountTools={accountTools} status={shellStatus} onLogout={logout}><main><div className="empty">هذا القسم غير متاح لحسابك.</div><button onClick={()=>navigate('home')}>العودة للرئيسية</button></main></AppFrame>;
 if(needsCloudSnapshot(page)&&!engineer&&!cloudReady)return <AppFrame profile={profile} page={page} onNavigate={navigate} onOpenAccount={searchAccount} toolbar={shellTools} accountTools={accountTools} status={shellStatus} onLogout={logout}><main><div className="workspaceLoading" role="status"><span>جاري تحميل البيانات…</span><i/><i/><i/></div></main></AppFrame>;
 if(page!=='home')return <AppFrame profile={profile} page={page} onNavigate={navigate} onOpenAccount={searchAccount} toolbar={shellTools} accountTools={accountTools} status={shellStatus} onLogout={logout}><main className={['sale','purchase','system'].includes(page)?'invoicePage':undefined}>{fromPurchases?<button type="button" className="miniContextBack" onClick={returnToPurchases}><MenuSymbol name="arrow" size={16}/>رجوع إلى المشتريات</button>:page!=='cash'&&page!=='warehouse'&&<div className="top"><button type="button" className="workspaceBack" onClick={navigation.back} aria-label="الرجوع إلى الشاشة السابقة"><MenuSymbol name="arrow" size={18}/>رجوع</button><h2>{title}</h2></div>}{partyLaunch?.target===page&&!(page==='customers'&&partyLaunch.source===page)&&<button type="button" className="miniContextBack" onClick={()=>{if(['customerStatement','customerDebts','customers','customerCreate'].includes(partyLaunch.source))navigation.back();else{setPage(partyLaunch.source);window.scrollTo({top:0,behavior:'instant'});}}}><MenuSymbol name="arrow" size={16}/>الرجوع إلى الحساب</button>}{page==='updates'&&!updatesUnlocked?<ProtectedUpdates login={profile?.username||authUser?.email} onUnlock={()=>setUpdatesUnlocked(true)}/>:<>{page==='deletionRequests'&&<DeletionRequests profile={profile} initialId={deletionRequest} onChanged={refreshCloud}/>} {page==='warranty'&&<WarrantyScanner/>}{page==='operationControl'&&<OperationControls/>}{page==='wholesalePricing'&&<WholesalePricing key={profile.id} profile={profile}/>}{page==='exchangeRate'&&<ExchangeRate profile={profile}/>} {page==='supplierBalances'&&<SupplierBalances profile={profile} a4={a4}/>} {page==='customerDebts'&&<PartyBalances {...statementActions} key={accountScopeKey} mode="customers" onChanged={refreshCloud} initialAccountId={partyLaunch?.source===page?partyLaunch.id:null} onPayment={customerPayment} onSale={customerSale} profile={profile} a4={a4} openA4={openA4}/>} {page==='tahseel'&&<TahseelWorkspace personalPriceBasis={usesPersonalSalePrices(profile)} fullAccess={canManageQuotes(profile)} key={accountScopeKey} products={products} userId={authUser.id} a4={a4} openA4={openA4} onDirtyChange={setQuoteDirty}/>}{page==='purchasesHub'&&<PurchasesHub key={accountScopeKey} profile={profile} history={purchases} onNew={()=>openPurchaseAction('purchase')} onMaterial={canOpenPage(profile,'products')?()=>openPurchaseAction('products'):null} onEdit={row=>openPurchaseAction('purchase',row)} onDelete={deleteInvoice} onRefresh={refreshCloud} refreshing={refreshing} renderExport={row=><PurchaseExport row={row}/>}/>}
 {page==='products'&&<ProductsManager brands={brands} products={products} setProducts={v=>save('solar_products',v,setProducts)} addProduct={fromPurchases?async event=>{const result=await addProduct(event);if(result!==false)returnToPurchases();return result;}:addProduct}/>} {page==='brands'&&<BrandsManager brands={brands} setBrands={v=>save('solar_brands',v,setBrands)}/>} {(page==='customers'||page==='customerCreate')&&<CustomerWorkspace {...statementActions} key={accountScopeKey+'|'+page+String(partyLaunch?.launchId||partyLaunch?.id||'')} initialCreate={page==='customerCreate'} initialAccountId={partyLaunch?.source===page?partyLaunch.id:null} profile={profile} staff={staff} rows={visibleCustomers} onChanged={refreshCloud} a4={a4} onPayment={customerPayment} onSale={customerSale}/>} {page==='suppliers'&&<SupplierDirectory key={accountScopeKey+'|supplier-'+String(partyLaunch?.launchId||partyLaunch?.id||'')} initialAccountId={partyLaunch?.source===page?partyLaunch.id:null} profile={profile} suppliers={suppliers} onChanged={refreshCloud} a4={a4} tx={visibleTx} canEditRate={canEditExchangeRate(profile)} onPayment={r=>launchParty('supplierPayment',r)} onPurchase={r=>launchParty('purchase',r)} renderPurchaseEditor={(row,close)=><PurchaseCurrencyEditor contact={profile} row={row} products={products} suppliers={suppliers} onUpdate={updateInvoice} onCancel={close} canEditRate={canEditExchangeRate(profile)}/>}/>} {page==='supplierPayment'&&<SupplierPayment profile={profile} canEditRate={canEditExchangeRate(profile)} suppliers={suppliers} tx={visibleTx} initialParty={selectedSupplier} balance={userCash} onChanged={refreshCloud} a4={a4} openA4={openA4} saveA4={saveA4} shareA4={shareA4}/>} {page==='customerPayment'&&<SystemPayment profile={profile} key={'wholesale'+(partyLaunch?.id||'')} initialCustomerId={partyLaunch?.target==='customerPayment'?partyLaunch.id:''} ledgerType="wholesale" onChanged={refreshCloud} a4={a4}/>} {page==='systemPayment'&&<SystemPayment profile={profile} key={'system-payment'+(partyLaunch?.id||'')} initialCustomerId={partyLaunch?.target==='systemPayment'?partyLaunch.id:''} onChanged={refreshCloud} a4={a4}/>} {page==='customerStatement'&&<CustomerStatement {...statementActions} key={accountScopeKey} initialId={partyLaunch?.source===page?partyLaunch.id:''} onPayment={customerPayment} onSale={customerSale} profile={profile} canReconcile={canOpenPage(profile,'customerReconcile')} onChanged={refreshCloud} a4={a4} openA4={openA4} saveA4={saveA4} shareA4={shareA4}/>} {page==='supplierStatement'&&<SupplierStatement profile={profile} key={accountScopeKey} onPayment={r=>launchParty('supplierPayment',r)} onPurchase={r=>launchParty('purchase',r)} initialParty={selectedSupplier} canEditRate={canEditExchangeRate(profile)} suppliers={suppliers} tx={visibleTx} onChanged={refreshCloud} a4={a4} openA4={openA4} saveA4={saveA4} shareA4={shareA4} renderPurchaseEditor={(row,close)=><PurchaseCurrencyEditor contact={profile} row={row} products={products} suppliers={suppliers} onUpdate={updateInvoice} onCancel={close} canEditRate={canEditExchangeRate(profile)}/>}/>} {hubEditId&&(hubInvoice?<PurchaseCurrencyEditor key={accountScopeKey+'|'+hubEditId} contact={profile} row={hubInvoice} products={products} suppliers={suppliers} onUpdate={updateInvoice} onCancel={returnToPurchases} canEditRate={canEditExchangeRate(profile)}/>:<p className="empty" role="status">هذا الوصل غير متاح ضمن مشترياتك الحالية.</p>)}
 {(page==='sale'||page==='purchase'&&!hubEditId)&&<InvoiceBuilder hideHistory={fromPurchases} contact={profile} onChanged={refreshCloud} key={accountScopeKey+'|'+page+(partyLaunch?.id||'')} initialParty={partyLaunch?.target===page?partyLaunch.name:''} canDeleteSales={canDeleteSale(profile,profile.id,'sale')} history={visibleTx.filter(t=>t.kind===page)} onDeleteInvoice={deleteInvoice} onUpdateInvoice={updateInvoice} kind={page} products={products} parties={page==='purchase'?suppliers:visibleCustomers.filter(c=>String(c.customerType||'').includes('جملة'))} items={invoiceUiCurrent?invoiceItems:[]} setItems={setInvoiceItems} search={invoiceUiCurrent?search:''} setSearch={setSearch} onSave={async(meta,items)=>{const result=await submitInvoice(page,meta,items);alert(savedInvoiceMessage(result));if(fromPurchases)returnToPurchases();return result;}} canEditRate={canEditExchangeRate(profile)}/>} {page==='system'&&<SystemSale contact={profile} key={accountScopeKey+'system'+(partyLaunch?.id||'')} initialParty={partyLaunch?.target==='system'?partyLaunch.name:''} products={products} customers={visibleCustomers.filter(c=>String(c.customerType||'').includes('مفرد'))} installers={staff.filter(u=>u.user_type==='installer')} onSave={async(data)=>{try{return (await submitInvoice('system',{...data,mode:'credit'},data.items))}catch(e){if(!e.invoiceRecoveryHandled)alert(e.message||'تعذر حفظ المنظومة');return false;}}}/>} {page==='stock'&&<InventoryWorkspace key={accountScopeKey+'|'+(selectedStockTransfer||'inventory')} initialTransferId={selectedStockTransfer} profile={profile} a4={a4} onChanged={refreshCloud}/>} {page==='warehouse'&&<WarehouseWorkspace selectedInbound={selectedInbound} key={accountScopeKey+'|'+warehouseLaunch} onBack={navigation.back} selectedTransfer={selectedStockTransfer} onClearTransfer={()=>setSelectedStockTransfer('')} profile={profile} onClearSelection={()=>setSelectedWarehouse('')} a4={a4} openA4={openA4} shareA4={shareA4} onChanged={refreshCloud} selectedInvoice={selectedWarehouse}/>} {page==='stockMovement'&&<StockMovements key={accountScopeKey} profile={profile} a4={a4} openA4={openA4} shareA4={shareA4}/>} {page==='cash'&&<CashWorkspace revision={tx} profile={profile} staff={staff} onChanged={refreshCloud} a4={a4} onNavigate={navigate}/>} {page==='profit'&&<ProfitWorkspace key={[profitLaunch,profitRoute.tab,profitRoute.requestId,profile.id,profile.user_type,profile.is_admin,JSON.stringify(profile.permissions||{})].join('|')} initialTab={profitRoute.tab} initialTransferId={profitRoute.requestId} tx={tx} profile={profile} staff={staff} onChanged={refreshCloud} a4={a4}/>} {page==='cashTransfers'&&<CashTransfers profile={profile} onChanged={refreshCloud} selectedTransfer={selectedTransfer}/>} {page==='paymentHistory'&&<PaymentHistory key={accountScopeKey} profile={profile} a4={a4} onChanged={refreshCloud}/>} {page==='salesHistory'&&<SalesHistory key={accountScopeKey+'|'+(scopedInvoiceReview?.id||'archive')} initialSearch={scopedInvoiceReview?String(scopedInvoiceReview.receiptNo):''} initialKind={scopedInvoiceReview?.kind||''} onPrepareEdit={async()=>{if(!cloudReady)applyCloudData(await loadCloud());}} profile={profile} customers={customers} products={products} staff={staff} onUpdateInvoice={updateInvoice} onChanged={refreshCloud} a4={a4} openA4={openA4} saveA4={saveA4} shareA4={shareA4} onFollow={followInstallation}/>} {page==='installations'&&<InstallationWorkflow profile={profile} onChanged={refreshCloud} selectedJob={notificationJob}/>} {page==='capital'&&<CapitalWorkspace key={profile.id} profile={profile} revision={tx}/>} {page==='userActivity'&&<UserActivity key={profile.id} profile={profile} a4={a4}/>} {page==='users'&&(profile?.is_admin?<UserAdminWorkspace key={accountScopeKey} profile={profile}/>:<div className="empty">هذه الصفحة للأدمن فقط</div>)} {page==='updates'&&<div className="updateBox"><b>عبدالرحمن سولار V4.1.45 – تحويل ربح المنظومة بموافقة المستلم</b><span>النسخة المرجعية الحالية محفوظة في GitHub ويتم نشرها عبر Vercel.</span><em>V4.1.45 • النسخة المحفوظة ✓</em><div className="updateDownloads"><a href="https://github.com/mohammed7abdulkareem-source/solar-abdulrahman/archive/refs/heads/main.zip" download><MenuSymbol name="download" size={17}/> تنزيل نسخة البرمجة كاملة ZIP</a><button onClick={async()=>{const url=window.location.origin+'/?install=1';if(navigator.share)await navigator.share({title:'عبدالرحمن سولار V4.1.45',text:'افتح الرابط في Chrome على Android أو Safari على iPhone، ثم اضغط «تثبيت البرنامج»',url});else{await navigator.clipboard.writeText(url);alert('تم نسخ رابط التثبيت')}}}><MenuSymbol name="share" size={17}/> إرسال البرنامج لشخص</button><button onClick={async()=>{if(installPrompt){installPrompt.prompt();await installPrompt.userChoice;setInstallPrompt(null)}else alert('إذا كان التطبيق مثبتاً مسبقاً فلن يظهر طلب جديد. وإلا افتح قائمة المتصفح ⋮ واختر تثبيت التطبيق / إضافة إلى الشاشة الرئيسية.')}}><MenuSymbol name="download" size={17}/> تثبيت التطبيق على الهاتف</button></div><small className="updateNote">ملف ZIP يحتوي كود البرنامج حتى نقدر نكمل عليه مستقبلاً من نفس المرحلة. البرنامج مجهز كتطبيق PWA؛ بعد التثبيت يفتح من أيقونة مستقلة بدون واجهة المتصفح، والتحديثات تصل من نفس النسخة المنشورة.</small><div className="passwordInfo"><b>حماية البرنامج</b><span>كل مستخدم يدخل بحسابه الخاص. تنزيل البرمجة والتحديثات متاح للأدمن بعد تأكيد باسورد حسابه.</span></div><DataReset onReset={async()=>{setInvoiceItems([]);setSearch('');await refreshCloud()}}/><button className="logoutBtn" onClick={logout}>تسجيل خروج من هذا الجهاز</button></div>} {(page==='payments'||page==='statements')&&<div className="empty">هذا القسم جاهز للمرحلة التالية بعد ربط قاعدة البيانات.</div>}</>}</main></AppFrame>;
 return <AppFrame profile={profile} page={page} onNavigate={navigate} onOpenAccount={searchAccount} toolbar={shellTools} accountTools={accountTools} status={shellStatus} onLogout={logout}><main className="home"><PremiumDashboard profile={profile} ready={cloudReady&&(!cloudSnapshotAccess(profile).cashBalances||!!confirmedCash)} tx={isAdmin?tx:visibleTx} products={products} customers={visibleCustomers} cash={cash||{IQD:null,USD:null}} onNavigate={navigate} onGroup={setHomeGroup} onRefresh={refreshCloud} refreshing={refreshing}/>
{homeGroup&&<div className="groupOverlay" onClick={()=>setHomeGroup(null)}><div className="groupSheet" ref={groupDialog} role="dialog" aria-modal="true" aria-label={homeGroup==='add'?'إضافة وتعريف':'التسديدات والحسابات'} onClick={e=>e.stopPropagation()}><div className="groupHead"><h3>{homeGroup==='add'?'إضافة':'التسديدات والحسابات'}</h3><button type="button" aria-label="إغلاق الإجراءات" onClick={()=>setHomeGroup(null)}><MenuSymbol name="close" size={19}/></button></div><div className="groupGrid">{(homeGroup==='add'?[['◇','تعريف المواد','products','gold'],['◆','إضافة البراندات','brands','teal'],['♙','العملاء','customers','blue'],['⌂','الموردون','suppliers','violet']]:[['▤','مدينون العملاء','customerDebts','blue'],['⌂','الموردون','supplierBalances','violet'],['↓','تسديد بيع جملة','customerPayment','teal'],['☀↓','تسديد منظومة','systemPayment','gold'],['↓','تسديد مورد','supplierPayment','violet'],['≡','كشف حساب عميل','customerStatement','blue'],['≡','كشف حساب مورد','supplierStatement','violet']]).filter(x=>canOpenPage(profile,x[2])).map(([i,t,k,color])=><button className={color+(k==='supplierPayment'?' supplierPaymentTile':'')} key={t} onClick={()=>{setHomeGroup(null);setPage(k)}}><span className="menuIcon"><MenuSymbol name={k}/></span><b>{t}</b></button>)}</div></div></div>}<div className="version">V4.1.45 • التصميم العام</div></main></AppFrame>
}
function Master({onSubmit,rows}){return <><form onSubmit={onSubmit} className="card form"><input name="name" placeholder="الاسم" required/><input name="phone" placeholder="رقم الهاتف"/><button>حفظ</button></form><List rows={rows.map(x=>[x.name,x.phone])}/></>}
function TxForm({kind,products,parties,onSubmit}){return <form onSubmit={onSubmit} className="card form"><PartySearch rows={parties} name="party"/><select name="product" required><option value="">اختر المادة</option>{products.map(x=><option value={x.id} key={x.id}>{x.name} — متوفر {x.qty}</option>)}</select><input name="qty" type="number" step=".01" min=".01" placeholder="الكمية" required/><input name="price" type="number" step=".01" placeholder="السعر" required/><select name="currency"><option>USD</option><option>IQD</option></select><select name="mode"><option value="cash">نقدي</option><option value="credit">آجل</option></select><button>حفظ العملية</button></form>}
function List({rows}){return <div className="list">{rows.length?rows.map((r,i)=><div className="row" key={i}><b>{r[0]}</b><span>{r[1]}</span></div>):<div className="empty">لا توجد بيانات بعد</div>}</div>}

function InvoiceBuilder(props){
 const [historyOpen,setHistoryOpen]=useState(false);
 const statuses=useWarehouseStatuses(props.kind==='sale'?props.history:[],props.onChanged);
 const purchaseStatus=usePurchaseInbound(props.kind==='purchase'&&!props.hideHistory&&historyOpen?props.history.map(t=>t.id):[],salesAuthorizationKey(props.contact));
 const history=props.history.map(t=>({...t,warehouseStatus:statuses[t.id]||t.warehouseStatus,...(props.kind==='purchase'?{inboundReceipt:purchaseStatus.get(t.id)}:{})}));
 return <CurrencyInvoice {...props} a4={a4} openA4={openA4} saveA4={saveA4} shareA4={shareA4} renderHistory={props.hideHistory?undefined:begin=><details className="deskHistory" onToggle={event=>setHistoryOpen(event.currentTarget.open)}><summary>الفواتير السابقة <span>{props.history.length}</span></summary><InvoiceHistory profile={props.contact} onWarrantyChanged={props.onChanged} onBeginEdit={begin} canDelete={props.kind==='purchase'||props.canDeleteSales} kind={props.kind} history={history} products={props.products} parties={props.parties} onDelete={props.onDeleteInvoice} onUpdate={props.onUpdateInvoice}/></details>}/>;
}

function PurchaseExport({row}){
 const doc=supplierDocument(row);
 return <SavedInvoiceExport loading={row.inboundReceipt?.status==='loading'} html={a4(doc.title,doc.body,doc.total,doc.subtitle)} name={'وصل-'+receiptNumber(row)}/>;
}
function SavedInvoiceExport({html,name,loading=false}){const [open,setOpen]=useState(false);return <div className="savedInvoiceExport"><button type="button" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>{open?'إخفاء خيارات التصدير':'معاينة وحفظ ومشاركة'}</button>{open&&<ReportActions enabled={!loading} disabledNotice="جاري تحميل حالة استلام المخزن…" html={html} filename={name}/>}</div>;}
function InvoiceHistory({profile,onWarrantyChanged,onBeginEdit,initialEdit=false,canDelete=false,kind,history,products,parties,onDelete,onUpdate}){
 const [editing,setEditing]=useState(initialEdit?history[0]?.id:null),[draft,setDraft]=useState(initialEdit?{...history[0],items:(history[0]?.items||[]).map(x=>({...x}))}:null),[query,setQuery]=useState(''),[saving,setSaving]=useState(false);
 const filtered=history.filter(t=>matchesReceipt(t,query));
 const begin=t=>{if(onBeginEdit){onBeginEdit(t);return;}setEditing(t.id);setDraft({...t,items:(t.items||[]).map(x=>({...x})),expenses:t.expenses||'',notes:t.notes||''})};
 const changeItem=(id,k,v)=>setDraft({...draft,items:draft.items.map(x=>x.id===id?{...x,[k]:v===''?'':+v}:x)});
 const saveEdit=async()=>{if(saving)return;setSaving(true);try{const subtotal=draft.items.reduce((a,x)=>a+(+x.qty||0)*(+x.price||0),0);if(await onUpdate(history.find(x=>x.id===editing),{...draft,subtotal,total:subtotal+(+draft.expenses||0)})){setEditing(null);setDraft(null)}}finally{setSaving(false)}};
 const savedDoc=(t,priced=true)=>{const d=kind==='purchase'?supplierDocument(t):salesDocument({...t,party_name:t.party,created_at:t.date,items:(t.items||[]).map(i=>({...i,product_name:i.name,brand_name:i.brand}))},priced);return a4(d.title,d.body,d.total,d.subtitle)};

 return <div className="history"><h3>الفواتير السابقة</h3><input className="receiptSearch" value={query} onChange={e=>setQuery(e.target.value)} placeholder="ابحث برقم الوصل أو الاسم…" aria-label="بحث الفواتير السابقة"/>{filtered.length===0?<div className="empty">لا توجد فواتير محفوظة</div>:filtered.slice().reverse().map((t,i)=><div className="historyItem" key={t.id}>{editing===t.id?<div className="editInvoice"><b>تعديل فاتورة {kind==='sale'?'بيع':'شراء'} #{receiptNumber(t)}</b><PartySearch rows={parties} value={draft.party||''} onChange={party=>setDraft({...draft,party})}/>{draft.items.map(x=><div className="editInvoiceLine" key={x.id}><b>{x.name}</b><label>العدد<input inputMode="decimal" value={x.qty} onChange={e=>changeItem(x.id,"qty",e.target.value.replace(/,/g,""))}/></label><label>السعر<input inputMode="numeric" value={x.price===""?"":fmt(x.price)} onChange={e=>changeItem(x.id,"price",e.target.value.replace(/,/g,""))}/></label><button className="dangerMini" onClick={()=>setDraft({...draft,items:draft.items.filter(y=>y.id!==x.id)})}>حذف المادة</button></div>)}<select value="" onChange={e=>{const p=products.find(x=>String(x.id)===e.target.value);if(p&&!draft.items.some(x=>x.id===p.id))setDraft({...draft,items:[...draft.items,{...p,qty:1,price:kind==='purchase'?p.cost:p.saleIqd}]})}}><option value="">+ إضافة مادة</option>{products.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select><input inputMode="numeric" placeholder="المصاريف الإضافية" value={moneyValue(draft.expenses)} onChange={e=>setDraft({...draft,expenses:rawMoney(e.target.value)})}/><textarea placeholder="ملاحظات" value={draft.notes||''} onChange={e=>setDraft({...draft,notes:e.target.value})}/><div className="editActions"><button disabled={saving} onClick={saveEdit}>{saving?'جاري الحفظ…':'حفظ التعديل'}</button><button className="secondary" disabled={saving} onClick={()=>{setEditing(null);setDraft(null)}}>إلغاء</button></div></div>:<><details><summary className="deskSavedSummary"><span className="deskSavedIdentity">{kind==='sale'&&<WarehouseBadge status={t.warehouseStatus} compact/>}{kind==='purchase'&&purchaseInboundText(t.inboundReceipt)&&<small>{purchaseInboundText(t.inboundReceipt)}</small>}{t.warehouseName&&<span className="deskSavedWarehouseName"><MenuSymbol name="warehouse" size={15}/>{kind==='purchase'?'مخزن الاستلام: ':'مخزن التجهيز: '}{t.warehouseName}</span>}<b>{kind==='purchase'?'فاتورة شراء رقم':'فاتورة بيع رقم'} <bdi>{receiptNumber(t)}</bdi></b><span>{kind==='purchase'?'المجهّز: ':'العميل: '}{t.party||(kind==='purchase'?'غير محدد':'نقدي')}</span></span><time>{new Date(t.date).toLocaleDateString('ar-IQ')}</time><strong>{kind==='purchase'&&t.personalCostHidden?'الكلفة محجوبة':<>{formatMoney(purchaseDisplayTotal(t).value,purchaseDisplayTotal(t).currency)} {currencyUnit(purchaseDisplayTotal(t).currency)}{t.sourceCurrency==='USD'&&<small className="historyMeta">كلفة المخزون: {fmt(t.total)} د.ع</small>}</>}</strong></summary><div className="historyBody"><div>{t.party||'نقدي'}</div>{(t.items||[]).map((x,k)=><div className="historyLine" key={k}><span>{x.name}<small className="historyMeta">{x.brand||""}{x.brand&&x.category?" • ":""}{x.category||""}</small></span>{kind==='purchase'&&t.personalCostHidden?<span>{fmt(x.qty)}</span>:<><span>{fmt(x.qty)} × {formatMoney(kind==='purchase'?x.sourcePrice??x.price:x.price,t.sourceCurrency)}</span><b>{formatMoney((+x.qty||0)*Number(kind==='purchase'?x.sourcePrice??x.price:x.price),t.sourceCurrency)} {currencyUnit(t.sourceCurrency)}</b></>}</div>)}</div></details>{kind==='sale'&&<SalePreparation invoice={t} profile={profile} onPrepared={()=>{if(onWarrantyChanged)void Promise.resolve().then(onWarrantyChanged).catch(()=>{});}}/>}<div className="savedInvoiceActions">{kind==='sale'&&<WarrantyManage invoiceId={t.id} onChanged={onWarrantyChanged}/>}<SavedInvoiceExport loading={t.inboundReceipt?.status==='loading'} html={savedDoc(t,true)} name={'وصل-'+receiptNumber(t)}/>{kind==="sale"&&<button onClick={()=>openA4(savedDoc(t,false))}>نسخة مخزنية</button>}{!(kind==='purchase'&&t.personalCostHidden)&&<button onClick={()=>begin(t)}>تعديل</button>}{canDelete&&(kind!=='purchase'||canDeletePurchase(profile,t))&&<button className="dangerMini" onClick={()=>onDelete(t)}>حذف</button>}</div></>}</div>)}</div>
}
function InstallFirst({installPrompt,onInstalled}){
 const [msg,setMsg]=useState('');const [ios,setIos]=useState(false);const [android,setAndroid]=useState(false);
 useEffect(()=>{const ua=navigator.userAgent||'';setIos(/iPhone|iPad|iPod/i.test(ua));setAndroid(/Android/i.test(ua))},[]);
 const install=async()=>{if(installPrompt){await installPrompt.prompt();const choice=await installPrompt.userChoice;if(choice?.outcome==='accepted'){onInstalled();return}setMsg('لم يكتمل التثبيت. افتح الرابط في Chrome ثم اختر تثبيت التطبيق.');return}if(ios)setMsg('في Safari اضغط مشاركة □↑ ثم «إضافة إلى الشاشة الرئيسية» ثم «إضافة».');else if(android)setMsg('افتح هذا الرابط في Google Chrome، ثم اضغط ⋮ واختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية». لا تثبت أي APK يظهر من مصدر خارجي.');else setMsg('من قائمة المتصفح اختر تثبيت التطبيق / إضافة إلى الشاشة الرئيسية.')};
 return <main className="installFirstPage"><div className="installFirstCard"><div className="installInviteIcon">☀</div><h1>عبدالرحمن سولار</h1><p className="installLead">تثبيت آمن من المتصفح</p><button className="installMainBtn" onClick={install}>📱 تثبيت البرنامج</button>{android&&<div className="safeInstallNote"><b>Android</b><span>يتم التثبيت كتطبيق ويب PWA من Chrome فقط — بدون APK.</span></div>}{ios&&<div className="iosHint"><b>iPhone / iPad</b><span>Safari ← مشاركة □↑ ← إضافة إلى الشاشة الرئيسية</span></div>}{msg&&<div className="installHelp">{msg}</div>}<small>بعد التثبيت افتح التطبيق من الأيقونة ثم سجل الدخول.</small></div></main>
}
function AuthLogin({onLogin}){
 const [error,setError]=useState(''),[busy,setBusy]=useState(false),[visible,setVisible]=useState(false),[caps,setCaps]=useState(false);
 const pending=useRef(null);
 useEffect(()=>()=>pending.current?.abort(),[]);
 async function submit(event){
  event.preventDefault();
  if(pending.current)return;
  const fields=new FormData(event.currentTarget),login=String(fields.get('username')||'').trim(),password=String(fields.get('password')||'');
  if(!login||!password){setError('أدخل اسم المستخدم أو البريد وكلمة المرور.');return;}
  const attempt=new AbortController();
  pending.current=attempt;setBusy(true);setError('');
  try{await onLogin(login,password,attempt.signal);}
  catch(e){if(!attempt.signal.aborted)setError(e.message||'تعذر تسجيل الدخول. حاول مرة ثانية.');}
  finally{if(pending.current===attempt){pending.current=null;if(!attempt.signal.aborted)setBusy(false);}}
 }
 return <main className="loginPage"><div className="loginCard"><div className="loginLogo"><MenuSymbol name="sun" size={35}/></div><h1>عبدالرحمن سولار V4.1.45</h1><p>تسجيل الدخول بالاسم أو البريد الإلكتروني</p>
  <form onSubmit={submit} onChange={()=>setError('')}>
   <input name="username" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} aria-label="اسم المستخدم أو البريد الإلكتروني" placeholder="اسم المستخدم أو البريد الإلكتروني" required/>
   <input name="password" type={visible?'text':'password'} autoComplete="current-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} aria-label="الباسورد" placeholder="الباسورد" onKeyUp={e=>setCaps(e.getModifierState('CapsLock'))} onBlur={()=>setCaps(false)} required/>
   <label className="loginShowPassword"><input type="checkbox" checked={visible} onChange={e=>setVisible(e.target.checked)}/>إظهار كلمة المرور</label>
   {caps&&<small role="status">زر الأحرف الكبيرة (Caps Lock) مفعّل.</small>}
   {error&&<div className="loginError" role="alert">{error}</div>}
   <button disabled={busy}>{busy?'جاري الدخول…':'دخول'}</button>
  </form></div></main>;
}
function ProtectedUpdates({onUnlock,login}){const [password,setPassword]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);const submit=async e=>{e.preventDefault();if(busy)return;setBusy(true);try{const {data,error:requestError}=await supabase.functions.invoke('solar-login',{body:{login,password}});if(requestError||data?.error||!data?.access_token){setError('الباسورد غير صحيح');return}onUnlock()}catch{setError('تعذر التحقق، حاول مرة ثانية')}finally{setBusy(false);setPassword('')}};return <div className="protectedUpdates"><div className="loginLogo"><MenuSymbol name="refresh" size={30}/></div><h3>تحديثات البرنامج محمية</h3><p>أكد باسورد حساب الإدارة لفتح التحديثات والنسخة البرمجية.</p><form onSubmit={submit}><input type="password" value={password} onChange={e=>{setPassword(e.target.value);setError('')}} placeholder="باسورد حسابك" autoComplete="current-password" required/>{error&&<div className="loginError">{error}</div>}<button disabled={busy}>{busy?'جاري التحقق…':'فتح تحديثات البرنامج'}</button></form></div>}

function LoginScreen({onLogin}){const [password,setPassword]=useState(''),[error,setError]=useState('');const submit=e=>{e.preventDefault();if(!onLogin(password)){setError('الباسورد غير صحيح');setPassword('')}};return <main className="loginPage"><div className="loginCard"><div className="loginLogo"><MenuSymbol name="sun" size={35}/></div><h1>عبدالرحمن سولار</h1><p>اكتب باسورد البرنامج للدخول</p><form onSubmit={submit}><input type="password" inputMode="numeric" value={password} onChange={e=>{setPassword(e.target.value);setError('')}} placeholder="الباسورد" autoComplete="current-password" autoFocus/>{error&&<div className="loginError">{error}</div>}<button disabled={busy}>{busy?"جاري الدخول…":"دخول"}</button></form></div></main>}
function BrandsManager({brands,setBrands}){const [edit,setEdit]=useState(null);const add=e=>{e.preventDefault();const f=new FormData(e.currentTarget),name=String(f.get('name')||'').trim();if(!name)return;if(brands.some(b=>b.name.toLowerCase()===name.toLowerCase()))return alert('البراند موجود مسبقاً');setBrands([...brands,{id:Date.now(),name}]);e.currentTarget.reset()};const saveEdit=e=>{e.preventDefault();const f=new FormData(e.currentTarget),name=String(f.get('name')||'').trim();if(!name)return;setBrands(brands.map(b=>b.id===edit.id?{...b,name}:b));setEdit(null)};return <><form onSubmit={add} className="card form"><input name="name" placeholder="اسم البراند" required/><button>إضافة البراند</button></form>{edit&&<form onSubmit={saveEdit} className="card form"><b>تعديل البراند</b><input name="name" defaultValue={edit.name} required/><button>حفظ التعديل</button></form>}<div className="list">{brands.length===0?<div className="empty">لا توجد براندات بعد</div>:brands.map(b=><div className="row manageRow" key={b.id}><b>{b.name}</b><div className="rowActions"><button onClick={()=>setEdit(b)}>تعديل</button><button className="dangerMini" onClick={()=>confirm('حذف البراند من القائمة؟')&&setBrands(brands.filter(x=>x.id!==b.id))}>حذف</button></div></div>)}</div></>}

function PartyManager({canPay=false,customer=false,isAdmin=false,staff=[],rows,setRows,tx,onAdd,onPayment}){
 const [open,setOpen]=useState(null);
 const [edit,setEdit]=useState(null),[adding,setAdding]=useState(false),[formKey,setFormKey]=useState(0);
 const relevant=(r)=>tx.filter(t=>(t.partyId!=null?String(t.partyId)===String(r.id):t.party===r.name)&&(customer?['sale','system','customer_payment','system_payment'].includes(t.kind):['purchase','supplier_payment'].includes(t.kind)));
 const isPay=(t)=>['customer_payment','supplier_payment','system_payment'].includes(t.kind);
 const movementName=t=>customer?accountLabel(t):isPay(t)&&Number(t.total)<0?({charge_extra_expense:'مصروف إضافي',charge_old_balance:'حساب قديم',charge_other:'إضافة أخرى'}[t.mode]||'إضافة على الحساب'):isPay(t)?'تسديد':'فاتورة';
 const balance=(r)=>customer?relevant(r).reduce((sum,t)=>sum+accountEffect(t),0):tx.filter(t=>t.fxAccountEntry&&String(t.partyId)===String(r.id)&&t.accountRevision===(r.currencyRevision||0)).reduce((sum,t)=>sum+t.accountAmount,0);
 function editSave(e){e.preventDefault();const f=new FormData(e.currentTarget);const next=rows.map(r=>{if(r.id!==edit.id)return r;const owner=f.get('ownerId');return {...r,name:f.get('name'),phone:f.get('phone')||'',customerType:f.get('customerType')||'',ownerId:isAdmin&&owner?owner:r.ownerId};});setRows(next);setEdit(null)}
 return <div>
  <form key={formKey} onSubmit={async e=>{e.preventDefault();if(adding)return;setAdding(true);try{const ok=await onAdd(e);if(ok!==false)setFormKey(k=>k+1)}finally{setAdding(false)}}} className="card form">
   <input name="name" placeholder={customer?'اسم الزبون':'اسم المورد'} required/>
   <input name="phone" placeholder="رقم الهاتف"/>
   {customer?<select name="customerType" defaultValue=""><option value="">نوع الزبون</option><option value="مفرد - منظومات">مفرد - منظومات</option><option value="جملة - بيع جملة">جملة - بيع جملة</option></select>:null}
   {customer&&isAdmin?<select name="ownerId" defaultValue=""><option value="">اختر المستخدم المسؤول عن الزبون</option>{staff.map(u=><option key={u.id} value={u.id}>{userDisplayName(u,'مستخدم')}</option>)}</select>:null}
   {customer&&<OpeningBalanceFields/>}<button disabled={adding}>{adding?'جاري الحفظ…':customer?'إضافة عميل':'إضافة مورد'}</button>
  </form>
  {edit?<form onSubmit={editSave} className="card form">
   <input name="name" defaultValue={edit.name}/>
   <input name="phone" defaultValue={edit.phone}/>
   {customer?<select name="customerType" defaultValue={edit.customerType||''}><option value="">نوع الزبون</option><option value="مفرد - منظومات">مفرد - منظومات</option><option value="جملة - بيع جملة">جملة - بيع جملة</option></select>:null}
   {customer&&isAdmin?<select name="ownerId" defaultValue={edit.ownerId||''}><option value="">اختر المستخدم المسؤول</option>{staff.map(u=><option key={u.id} value={u.id}>{userDisplayName(u,'مستخدم')}</option>)}</select>:null}
   <button>حفظ التعديل</button>
  </form>:null}
  <div className="list">{rows.map(r=><div className="partyCard" key={r.id}>
   <div className="partyTop"><div><b>{r.name}</b><span>{customer?(r.customerType||''):('عملة الحساب: '+(r.accountCurrency||'IQD'))}</span></div><strong>الرصيد: {balance(r).toLocaleString('en-US',{maximumFractionDigits:2})} {customer?'د.ع':currencyLabel(r.accountCurrency)}</strong></div>
   <div className="partyActions"><button onClick={()=>setOpen(open===r.id?null:r.id)}>الحساب والفواتير</button>{!customer&&canPay?<button onClick={()=>onPayment(r)}>تسديد</button>:null}<button onClick={()=>setEdit(r)}>تعديل</button><button className="dangerMini" onClick={()=>confirm('حذف من القائمة؟ الحركات القديمة تبقى محفوظة.')&&setRows(rows.filter(x=>x.id!==r.id))}>حذف</button></div>
   {open===r.id?<div className="accountBox">{relevant(r).slice().reverse().map(t=><div className="accountLine" key={t.id}><span>{new Date(t.date).toLocaleDateString('ar-IQ')}</span><span>{movementName(t)}</span><b>{Number(t.total)<0?'+ ':isPay(t)?'− ':''}{fmt(Math.abs(t.total))} د.ع</b></div>)}</div>:null}
  </div>)}</div>
 </div>
}


function SystemSale({contact,products:catalogProducts,customers,installers=[],onSave,initialParty=''}){
 const [saving,setSaving]=useState(false),[warranty,setWarranty]=useState(blankWarranty),[saved,setSaved]=useState(null);
 const [draftItems,setItems]=useState([]),[q,setQ]=useState(''),[party,setParty]=useState(initialParty),[salePrice,setSalePrice]=useState(''),[notes,setNotes]=useState(''),[installerId,setInstallerId]=useState(''),[booking,setBooking]=useState(null),[scheduleEnabled,setScheduleEnabled]=useState(false),[installDate,setInstallDate]=useState(''),[installTime,setInstallTime]=useState(''),[address,setAddress]=useState('');
 const catalogVersion=useMemo(()=>JSON.stringify(catalogProducts||[]),[catalogProducts]);
 const inventory=useWarehouseInventory({versionKey:catalogVersion}),products=inventory.products;
 const valuedItems=currentSaleItems(draftItems,products,[],usesPersonalSalePrices(contact));
 const materialPrices=useSystemMaterialPrices(valuedItems,null,salesAuthorizationKey(contact));
 const items=materialPrices.items.map(item=>newSaleItemWithApprovedPrice(item,item.materialPrice));
 const materialsTotal=systemMaterialTotal(items),hiddenCost=hasHiddenSaleCost(items);
 const expenses=0;
 const {data:pricingStatus,error:pricingStatusError,reload:reloadPricing}=useOperationStatus(),pricingReady=!!pricingStatus&&!pricingStatusError&&typeof pricingStatus.systemFreePricing==='boolean';
 const minimumQuote=pricingStatus?.systemFreePricing===false&&materialsTotal!==null?systemMinimumQuote(items,pricingStatus.systemMarkupPercent,expenses,0,'materialPrice'):null,belowMinimum=!!minimumQuote&&salePrice!==''&&belowSystemMinimum(salePrice,minimumQuote.minimum);
 const cost=items.reduce((a,i)=>a+(+i.qty||0)*(+i.cost||0),0),profit=(+salePrice||0)-cost-(+expenses||0);
 const add=p=>{if(!items.some(i=>i.id===p.id))setItems(current=>current.some(i=>i.id===p.id)?current:[{...p,availableQty:+p.qty||0,qty:''},...current])};
 const installer=installers.find(u=>String(u.id)===String(installerId));
 const doc=(customerCopy=true)=>{
  const d=salesDocument({creatorName:userDisplayName(contact),creatorPhone:contact?.phone,warehouseId:Number(inventory.warehouseId),warehouseName:inventory.warehouseName,warranty:warrantyPolicy(warranty,items),draft:true,kind:'system',receipt_no:'مسودة',party_name:party,created_at:new Date().toISOString(),installerName:userDisplayName(installer),installation_status:'pending',customer_address:address,customer_phone:customers.find(c=>c.name===party)?.phone,install_date:scheduleEnabled?installDate:'',install_time:scheduleEnabled?installTime:'',notes,total:Number(salePrice||0),items:items.map(i=>({...i,product_name:i.name,brand_name:i.brand}))},customerCopy);
  return a4(d.title,d.body,d.total,d.subtitle);
 };
 const share=async(customerCopy)=>shareA4(customerCopy?'وصل-منظومة-للعميل':'وصل-منظومة-مخزني',(customerCopy?'وصل العميل':'وصل مخزني')+' - '+(party||'')+'\n'+items.map(i=>i.name+' × '+i.qty).join('\n')+(customerCopy?'\nالسعر: '+fmt(salePrice)+' د.ع':materialsTotal===null?'':'\nمجموع أسعار المواد: '+fmt(materialsTotal)+' د.ع'),doc(customerCopy));
 const saveSystem=async()=>{if(saving)return;if(!materialPrices.ready)return alert(materialPrices.error||'انتظر تحميل أسعار المواد.');if(!pricingReady)return alert('انتظر تأكيد سياسة تسعير المنظومات أو حدّث الحالة');if(pricingStatus.systemFreePricing===false&&materialsTotal!==null&&(!minimumQuote||belowMinimum))return alert(minimumQuote?'أقل سعر بيع مسموح: '+fmt(minimumQuote.minimum)+' د.ع؛ الربح الكلي لا يقل عن '+minimumQuote.percent+'٪':'أدخل كلفة وكميات صحيحة لحساب الحد الأدنى');if(!inventory.ready||!inventory.warehouseId)return alert(inventory.error||'اختر المخزن وانتظر تحميل الرصيد');if(!party)return alert('اختر العميل');if(!installerId)return alert('اختيار مهندس التنصيب إجباري');if(!address.trim())return alert('اكتب عنوان التنصيب');if(scheduleEnabled&&(!installDate||!installTime))return alert('حدد يوم وساعة الموعد أو ألغِ خيار تحديد الموعد');if(scheduleEnabled&&(booking?.key!==bookingSelectionKey(installDate,installerId,installTime,null)||!booking.valid))return alert(booking?.conflict?'الموعد محجوز؛ اختر وقتًا آخر من جدول المهندس.':'انتظر تحميل جدول الحجوزات أو أعد تحديثه قبل الحفظ.');const validation=invoiceError(items.map(i=>({...i,price:0})),products,'system');if(validation)return alert(validation);const guaranteeError=warrantyError(warranty,items);if(guaranteeError)return alert(guaranteeError);if(!Number.isFinite(Number(salePrice))||Number(salePrice)<=0||!Number.isFinite(Number(expenses||0))||Number(expenses||0)<0)return alert('أدخل سعر المنظومة والمصاريف بصورة صحيحة');setSaving(true);try{const ok=await onSave({systemMaterialPriceTokens:materialPrices.tokens,valuationRevision:inventory.valuationRevision,warehouseId:Number(inventory.warehouseId),warehouseName:inventory.warehouseName,warranty:warrantyPolicy(warranty,items),items:items.map(i=>({...i,qty:+i.qty||0})),total:+salePrice,expenses:+expenses||0,cost,profit,currency:'IQD',party,notes,cash:true,installerId,installDate:scheduleEnabled?installDate:'',installTime:scheduleEnabled?installTime:'',customerAddress:address,customerPhone:customers.find(c=>c.name===party)?.phone||'',installationStatus:'pending'});if(!ok)return;inventory.refresh();if(ok.receiptNo){const d=salesDocument({kind:'system',...ok,installerName:userDisplayName(installer),installation_status:'pending',customer_address:address,customer_phone:customers.find(c=>c.name===party)?.phone,install_date:scheduleEnabled?installDate:'',install_time:scheduleEnabled?installTime:'',notes,warranty:ok.warranty||warrantyPolicy(warranty,items),party_name:party,created_at:ok.date||new Date().toISOString(),total:Number(salePrice),items:items.map(i=>({...i,product_name:i.name,brand_name:i.brand}))});setSaved({number:ok.receiptNo,token:ok.warrantyToken,html:a4(d.title,d.body,d.total,d.subtitle)});}setWarranty(blankWarranty());setItems([]);setParty('');setInstallerId('');setScheduleEnabled(false);setInstallDate('');setInstallTime('');setAddress('');setSalePrice('');setNotes('');alert('تم حفظ المنظومة وإسناد مهمة التنصيب للمهندس')}finally{setSaving(false)}};
 return <><InvoiceShell kind="system" title="فاتورة بيع منظومة" saving={saving} className="systemWorkspace"><WarehouseField inventory={inventory} disabled={saving} label="مخزن تجهيز المنظومة"/>
  <section className="systemCustomerSection"><div className="systemStepTitle"><span>1</span><h2>العميل والفاتورة</h2></div><div className="deskMeta"><InvoiceField label="العميل · مطلوب"><PartySearch rows={customers} value={party} onChange={setParty}/></InvoiceField><InvoiceField label="نوع الفاتورة"><div className="deskReadonly">بيع منظومة مع تنصيب</div></InvoiceField><InvoiceField label="العملة"><div className="deskReadonly">الدينار العراقي (IQD)</div></InvoiceField></div></section>
  <section className="deskInstall"><div className="systemStepTitle"><span>2</span><h2>بيانات التنصيب</h2><small>المهندس والعنوان</small></div><div className="deskInstallGrid"><InvoiceField label="مهندس التنصيب · مطلوب"><select aria-label="مهندس التنصيب" required value={installerId} onChange={e=>setInstallerId(e.target.value)}><option value="">اختر مهندس التنصيب</option>{installers.map(u=><option key={u.id} value={u.id}>{userDisplayName(u)}</option>)}</select>{!installers.length&&<small>لا يوجد مهندس فعّال. أضف مستخدماً بنوع مهندس تنصيب أولاً.</small>}</InvoiceField><InvoiceField label="عنوان التنصيب · مطلوب"><input aria-label="عنوان التنصيب" value={address} onChange={e=>setAddress(e.target.value)} placeholder="المنطقة، الشارع، أقرب نقطة دالة…"/></InvoiceField></div>
  <label className="deskSchedule"><input aria-label="تحديد موعد التنصيب" type="checkbox" checked={scheduleEnabled} onChange={e=>{setScheduleEnabled(e.target.checked);if(!e.target.checked){setInstallDate('');setInstallTime('')}}}/>تحديد موعد التنصيب <small>اختياري · بدون موعد تظهر المهمة يوميًا</small></label>
  {!scheduleEnabled&&<p className="installationNoAppointment" role="status">بدون موعد · تظهر في أعمال كل يوم إلى أن يُنجز التنصيب، وتُنفذ حسب الوقت المتاح.</p>}{scheduleEnabled&&<div className="deskDates"><InvoiceField label="يوم التنصيب"><input aria-label="يوم التنصيب" required type="date" value={installDate} onChange={e=>setInstallDate(e.target.value)}/></InvoiceField><InvoiceField label="ساعة التنصيب"><input aria-label="ساعة التنصيب" required type="time" value={installTime} onChange={e=>setInstallTime(e.target.value)}/></InvoiceField></div>}{scheduleEnabled&&<InstallationCalendar date={installDate} selectedInstallerId={installerId} selectedTime={installTime} onAvailability={setBooking} onEngineerChange={setInstallerId} onPick={v=>{setInstallerId(v.installerId);setInstallDate(v.date);setInstallTime(v.time);}}/>}</section>
  <div className="deskBody"><InvoiceCatalog availableOnly products={products} items={items} query={q} onQuery={setQ} onAdd={add}/><InvoiceItems products={products} items={items} kind="system" materialPricesReady={materialPrices.ready} materialPriceError={materialPrices.error} onEdit={(id,k,value)=>setItems(items.map(i=>i.id===id?{...i,[k]:value}:i))} onRemove={id=>setItems(items.filter(i=>i.id!==id))}/></div>
  <section className="systemPricingSection"><div className="systemStepTitle"><span>3</span><h2>سعر المنظومة</h2><small>جميع المبالغ بالدينار</small></div><SystemPricingNotice status={pricingStatus} error={materialPrices.error||pricingStatusError} reload={()=>{materialPrices.refresh();void reloadPricing();}} quote={minimumQuote} hiddenCost={materialPrices.ready&&materialsTotal===null} price={salePrice} onUseMinimum={minimumQuote?()=>setSalePrice(String(minimumQuote.minimum)):undefined}/><div className="deskFooterFields deskSystemFields"><InvoiceField label="سعر المنظومة · د.ع"><input aria-label="سعر المنظومة" inputMode="decimal" placeholder="أدخل سعر المنظومة" value={moneyValue(salePrice)} onChange={e=>setSalePrice(rawMoney(e.target.value))}/></InvoiceField><InvoiceField label="ملاحظات الفاتورة"><textarea aria-label="ملاحظات الفاتورة" placeholder="اكتب ملاحظات الفاتورة هنا…" value={notes} onChange={e=>setNotes(e.target.value)}/></InvoiceField></div></section>
  <p className="systemExpenseNotice">تُحفظ المنظومة بدون مصاريف أولية. بعد التجهيز تعتمد الإدارة المصاريف النهائية وتغلق الملف.</p>
  <WarrantyEditor value={warranty} items={items} onChange={setWarranty}/>
  <InvoiceSummary entries={[["عدد الأصناف",items.length],["مجموع الكميات",fmt(items.reduce((sum,i)=>sum+(+i.qty||0),0))],["مجموع أسعار المواد",materialsTotal===null?"—":fmt(materialsTotal)+' د.ع'],["الربح الصافي",hiddenCost?"يُحسب عند الحفظ":salePrice?fmt(profit)+' د.ع':'—']]} label="سعر المنظومة" total={salePrice} empty={!salePrice}/>
  <InvoiceActions saveDisabled={!inventory.ready||!pricingReady||!materialPrices.ready||belowMinimum} documentHtml={doc(true)} documentName={'فاتورة-منظومة-'+(party||'عميل')} saving={saving} onSave={saveSystem} saveLabel="حفظ المنظومة وإسناد التنصيب" onPreview={()=>openA4(doc(true))} onPdf={()=>saveA4(doc(true),'فاتورة-منظومة-'+(party||'عميل'))} onShare={()=>share(true)}><button onClick={()=>openA4(doc(false))}>معاينة النسخة المخزنية</button><button onClick={()=>saveA4(doc(false),'وصل-منظومة-مخزني')}>حفظ نسخة المخزن</button><button onClick={()=>share(false)}>مشاركة للمخزن</button></InvoiceActions>
 </InvoiceShell>{saved&&<section className="warrantySaved"><h2>تم حفظ منظومة #{saved.number}</h2>{saved.token&&<a href={warrantyUrl(saved.token)} target="_blank" rel="noopener noreferrer">فتح شهادة الضمان</a>}<ReportActions enabled html={saved.html} filename={'فاتورة-منظومة-'+saved.number}/><button onClick={()=>setSaved(null)}>إغلاق</button></section>}</>;
}

function StockReport({products,reconciliation}){const [cost,setCost]=useState(true),[query,setQuery]=useState(''),[brand,setBrand]=useState(''),[category,setCategory]=useState('');const available=products.filter(p=>(+p.qty||0)>0&&(!brand||p.brand===brand)&&(!category||p.category===category)&&[p.name,p.code,p.brand,p.category].join(' ').toLowerCase().includes(query.trim().toLowerCase()));const total=available.reduce((a,p)=>a+p.qty*p.cost,0);const makeText=()=>available.map(p=>p.name+' | '+p.qty+(cost?' | '+p.cost+' د.ع | '+fmt((+(p.bookQty??p.qty)||0)*(+p.cost||0))+' د.ع':'')).join('\n')+(cost?'\nالمجموع الكلي: '+fmt(total)+' د.ع':'');const stockHtml=()=>{const rows=available.map(p=>'<tr><td>'+p.name+'<br><small>'+(p.brand||'')+' '+(p.category||'')+'</small></td><td>'+(p.qty||'')+'</td>'+(cost?'<td>'+Number(p.cost||0).toLocaleString('en-US')+'</td><td>'+((+(p.bookQty??p.qty)||0)*(+p.cost||0)).toLocaleString('en-US')+'</td>':'')+'</tr>').join('');const body='<table><thead><tr><th>المادة</th><th>العدد</th>'+(cost?'<th>الكلفة د.ع</th><th>المجموع د.ع</th>':'')+'</tr></thead><tbody>'+rows+'</tbody></table>';return a4('كشف المخزون',body,cost?total.toLocaleString('en-US')+' د.ع':'',new Date().toLocaleDateString('ar-IQ'))}; const preview=()=>openA4(stockHtml());const share=async()=>{const text='مخزون عبدالرحمن سولار\n'+makeText();await shareA4('كشف-المخزون',text,stockHtml())};return <div><ReportActions enabled html={stockHtml()} filename="كشف-المخزون"/>{reconciliation}<div className="reportFilters"><input aria-label="بحث المخزون" placeholder="ابحث بالاسم أو الكود…" value={query} onChange={e=>setQuery(e.target.value)}/><select aria-label="البراند" value={brand} onChange={e=>setBrand(e.target.value)}><option value="">كل البراندات</option>{[...new Set(products.map(p=>p.brand).filter(Boolean))].map(b=><option key={b}>{b}</option>)}</select><select aria-label="الصنف" value={category} onChange={e=>setCategory(e.target.value)}><option value="">كل الأصناف</option>{[...new Set(products.map(p=>p.category).filter(Boolean))].map(c=><option key={c}>{c}</option>)}</select><small>{available.length} مادة متوفرة ضمن الفلتر</small></div><div className="reportOptions"><label><input type="checkbox" checked={cost} onChange={e=>setCost(e.target.checked)}/> مع الكلفة</label></div><div className={"stockTable"+(cost?"":" unpriced")}><div className="stockRow head"><b>المادة</b><b>العدد</b>{cost&&<><b>السعر</b><b>المجموع</b></>}</div>{available.map(p=><div className="stockRow" key={p.id}><span className="stockMaterial"><b>{p.name}</b><small>{p.brand||"بدون براند"} • {p.category||"بدون صنف"}</small></span><span>{p.qty}</span>{cost&&<><span>{fmt(p.cost)} د.ع</span><span>{fmt((+(p.bookQty??p.qty)||0)*(+p.cost||0))} د.ع</span></>}</div>)}</div>{cost&&<div className="grandTotal"><span>المجموع الكلي</span><b>{fmt(total)} د.ع</b></div>}</div>}

function PurchaseCurrencyEditor({contact,row,products,suppliers,onUpdate,onCancel,canEditRate}){
 const [items,setItems]=useState([]),[search,setSearch]=useState('');
 return <CurrencyInvoice contact={contact} kind="purchase" initialInvoice={row} products={products} parties={suppliers} items={items} setItems={setItems} search={search} setSearch={setSearch} history={[row]} onUpdateInvoice={onUpdate} onCancel={onCancel} canEditRate={canEditRate} a4={a4} openA4={openA4} saveA4={saveA4} shareA4={shareA4}/>;
}
