'use client';
import {userDisplayName} from './user-name-utils.mjs';
import dynamic from 'next/dynamic';
import {createLatestLoader,watchWorkspaceRefresh} from './data-refresh.mjs';
import {startSectionLayout} from './section-layout';
import {rememberSection} from './recent-sections.mjs';
import {cloudSnapshotAccess,workspaceChangeTables} from './cloud-snapshot-access.mjs';
import {salesAuthorizationKey} from './sales-read-scope.mjs';
import {currentCashBalances} from './cash-read-balances.mjs';
import {needsCloudSnapshot,workspaceSnapshotScope} from './startup-pages.mjs';
import {usesPersonalSalePrices} from './inventory-valuation.mjs';
import {VALUATION_EVENT} from './valuation-events.mjs';
import {signOutDevice} from './auth-session-fetch.mjs';
import {confirmLogout} from './logout-confirm.mjs';
import {watchAuthSession,sessionKey,pendingLogout,rememberLogout,finishLogout,logoutStorageKey} from './auth-lifecycle.mjs';
import {savedInvoiceMessage} from './purchase-inbound.mjs';
import {canManageQuotes,isEngineer,isAdministrator,canOpenPage,canDeleteSale,canAccessSupplier} from './access-utils.mjs';
import {useEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import {readProfitLocation,openProfitNoticeLocation,subscribeProfitLocation,currentLocationSearch,serverLocationSearch} from './profit-notification-route.mjs';
import {canEditExchangeRate} from './currency-utils.mjs';
import {saveCurrencyInvoice,deleteCurrencyPurchase,recoverCurrencyInvoice} from './currency-store.mjs';
import {restoreInvoiceAttempt,clearInvoiceAttempt} from './invoice-attempt.mjs';
import {OpeningBalanceFields,useReconciliation} from './reconciliation-workspace';
import {accountLabel,accountEffect} from './reconciliation-utils.mjs';
import {supabase,loadCloud,saveCloud,loginWithPassword,watchRefreshThrottle} from './supabase';
import NotificationCenter from './notification-center';
import ReceiptDeletionRecovery from './receipt-deletion-recovery.jsx';
import {deletionResultMessage} from './receipt-deletion.mjs';
import AppUpdate from './app-update';
import DisplayPreference from './display-preference.jsx';
import {deleteSale} from './delete-sale';
import PartySearch from './party-search';
import {disablePush} from './push-client';
import MenuSymbol from './app-icons';
import {a4} from './document-template.mjs';
import AppFrame from './app-frame';
import useWorkspaceNavigation from './workspace-navigation';
import {WORKSPACE_HISTORY,workspaceEntry} from './workspace-history.mjs';
import PremiumDashboard from './premium-dashboard';
import ReportActions from './report-actions';
import {currencyLabel} from './fx-utils.mjs';
import UserPhone from './user-phone';
import {fmt,openA4,saveA4,shareA4} from './invoice-helpers';
const SystemSale=dynamic(()=>import('./system-sale').then(m=>m.SystemSale),{loading:SectionLoading});
const InvoiceBuilder=dynamic(()=>import('./invoice-builder').then(m=>m.InvoiceBuilder),{loading:SectionLoading});
const PurchaseCurrencyEditor=dynamic(()=>import('./invoice-builder').then(m=>m.PurchaseCurrencyEditor),{loading:SectionLoading});
const PurchaseExport=dynamic(()=>import('./saved-invoice-export').then(m=>m.PurchaseExport),{loading:SectionLoading});

const DeletionRequests=dynamic(()=>import('./deletion-requests'));
const WholesalePricing=dynamic(()=>import('./wholesale-pricing.jsx'));
function SectionLoading(){return <div className="empty" role="status">جاري فتح القسم…</div>;}
const InvoiceAttemptRecovery=dynamic(()=>import('./invoice-attempt-recovery'));
const PurchasesHub=dynamic(()=>import('./purchases-hub'),{loading:SectionLoading});
const ProductsManager=dynamic(()=>import('./products-manager'),{loading:SectionLoading});
const CustomerWorkspace=dynamic(()=>import('./customer-workspace'),{loading:SectionLoading});
const ExchangeRate=dynamic(()=>import('./exchange-rate'),{loading:SectionLoading});
const OperationControls=dynamic(()=>import('./operation-controls'),{loading:SectionLoading});
const InstallationWorkflow=dynamic(()=>import('./installation-workflow'),{loading:SectionLoading});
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
const ReplacementWorkspace=dynamic(()=>import('./replacement-workspace'),{loading:SectionLoading});
const WarehouseWorkspace=dynamic(()=>import('./warehouse-workspace'),{loading:SectionLoading});
const StockMovements=dynamic(()=>import('./stock-movements'),{loading:SectionLoading});
const SupplierPayment=dynamic(()=>import('./supplier-workspace').then(m=>m.SupplierPayment),{loading:SectionLoading});
const SupplierStatement=dynamic(()=>import('./supplier-workspace').then(m=>m.SupplierStatement),{loading:SectionLoading});
const sections=[['◇','تعريف المواد','products','gold'],['◆','إضافة البراندات','brands','teal'],['♙','العملاء','customers','blue'],['♙','إضافة زبون','customerCreate','blue'],['▤','بيع جملة','sale','blue'],['↓','تسديد جملة','customerPayment','teal'],['☀','بيع منظومات','system','gold'],['☀↓','تسديد منظومات','systemPayment','gold'],['⌂','الموردون','suppliers','violet'],['≡','كشف حساب عميل','customerStatement','blue'],['≡','كشف حساب مورد','supplierStatement','violet'],['▤','المشتريات','purchasesHub','blue'],['🛒','فاتورة شراء','purchase','violet'],['▦','المخزون','stock','teal'],['▥','الصندوق','cash','blue'],['↗','الأرباح','profit','teal'],['↓','التسديدات السابقة','paymentHistory','teal'],['◆','رأس المال','capital','gold'],['🛠','التنصيبات','installations','teal'],['⚙','إيقاف البيع والشراء','operationControl','slate'],['♟','المستخدمون والصلاحيات','users','slate'],['↗','نشاط المستخدمين','userActivity','teal'],['↻','تحديثات البرنامج','updates','violet']];
const load=(k,d)=>{if(typeof window==='undefined')return d;try{return JSON.parse(localStorage.getItem(k))||d}catch{return d}};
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
 const [replacementTarget,setReplacementTarget]=useState(null);
 const [selectedTransfer,setSelectedTransfer]=useState('');
 const [selectedSupplier,setSelectedSupplier]=useState('');
 const [partyLaunch,setPartyLaunch]=useState(null);
 const cloudUser=useRef(null),verifiedProfile=useRef(null),layoutStart=useRef(null);
 const activeSession=useRef(''),leavingSession=useRef(''),logoutJob=useRef(null),observeSession=useRef(null);
 const [logoutState,setLogoutState]=useState(''),[authUnavailable,setAuthUnavailable]=useState(false);
 const [startupRefresh,setStartupRefresh]=useState('');
 const [cashSnapshot,setCashSnapshot]=useState(null);
 const [financeRevision,setFinanceRevision]=useState(0);
 const [cloudSyncError,setCloudSyncError]=useState('');
 const [deletionRequest,setDeletionRequest]=useState('');const [page,setPageState]=useState('home'); const [notificationJob,setNotificationJob]=useState(null); const [loadedScope,setCloudReady]=useState(false); const [homeGroup,setHomeGroup]=useState(null); const [sharedInstall,setSharedInstall]=useState(false); const [isStandalone,setIsStandalone]=useState(false); const [authUser,setAuthUser]=useState(null); const [profile,setProfile]=useState(null); const [staff,setStaff]=useState([]); const [authReady,setAuthReady]=useState(false); const [products,setProducts]=useState([]); const [brands,setBrands]=useState([]); const [installPrompt,setInstallPrompt]=useState(null); const [sessionUser,setSessionUser]=useState(null); const [updatesUnlocked,setUpdatesUnlocked]=useState(false); const [customers,setCustomers]=useState([]); const [suppliers,setSuppliers]=useState([]); const [tx,setTx]=useState([]); const [invoiceItems,setInvoiceItems]=useState([]); const [search,setSearch]=useState('');
 const [homeMode,setHomeMode]=useState('');
 const scope=workspaceSnapshotScope(page,homeMode);
 const cloudReady=loadedScope===scope;
 const currentScope=useRef(scope);
 currentScope.current=scope;
 const navigation=useWorkspaceNavigation({page,onPage:setPageState,userId:authUser?.id,profile,dirty:page==='tahseel'&&quoteDirty,onLeave:(from,to)=>{if(from==='updates'&&to!==from)setUpdatesUnlocked(false);}});
 const setPage=navigation.go;
 useEffect(()=>{if(authUser?.id===profile?.id)rememberSection(profile,page);},[authUser?.id,profile,page]);
 const refreshLock=useRef(false);const [refreshing,setRefreshing]=useState(false);
 function applyVerifiedProfile(next){
  const changed=salesAuthorizationKey(next)!==salesAuthorizationKey(verifiedProfile.current);
  verifiedProfile.current=next;
  if(changed){
   setHomeMode('');setCloudReady(false);setCashSnapshot(null);setTx([]);setProducts([]);setBrands([]);setCustomers([]);setSuppliers([]);setStaff([]);
   setHomeGroup(null);setPartyLaunch(null);setSelectedSupplier('');setInvoiceItems([]);setSearch('');setCloudSyncError('');
  }
  // Keep profile-dependent forms and protected reads stable on a successful
  // heartbeat. A changed name, phone or permission must still propagate.
  setProfile(previous=>JSON.stringify(previous)===JSON.stringify(next)?previous:next);
 }
 const applyCloudData=d=>{if(d.scope!==currentScope.current||!verifiedProfile.current?.active||d.userId!==cloudUser.current||d.authorizationKey!==salesAuthorizationKey(verifiedProfile.current))return;setProducts(d.products);setBrands(d.brands);setCustomers(d.customers);setSuppliers(d.suppliers);setTx(d.tx);setCashSnapshot(d.cashBalances?{...d.cashBalances,transactions:d.tx}:null);setCloudReady(d.scope);setCloudSyncError('');};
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
     layoutStart.current=null;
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
     // Layout is a personal preference. Fetch it alongside the profile, but
     // never mount the workspace before verifying the current user's access.
     const profileRequest=readProfile(u.id,{fresh:opening===key});
     if(opening===key&&!layoutStart.current)layoutStart.current=startSectionLayout(u.id);
     const {data:p,error}=await profileRequest;
     if(!current())return;
     if(error)throw error;
     applyVerifiedProfile(p||{id:u.id,active:false,is_admin:false,permissions:{}});
     if(opening!==key&&event!=='INITIAL_SESSION'&&currentScope.current!=='none'){
      if(currentScope.current==='finance')setFinanceRevision(n=>n+1);
      else loadCloud({scope:currentScope.current}).then(data=>{if(current())applyCloudData(data);}).catch(()=>{if(current())setCloudSyncError('تعذر تأكيد أرصدة القاصات. أعد تحديث البيانات.');});
     }
     if(opening===key){
      opening='';
      const requested=params.get('section');
      if(requested&&[...sections.map(x=>x[2]),'wholesalePricing','tahseel','warranty','cashTransfers','customerDebts','supplierBalances','supplierPayment','exchangeRate','salesHistory','stockMovement','warehouse','deletionRequests','replacements'].includes(requested)&&canOpenPage(p,requested)){
       setPageState(requested);
       if(requested==='replacements'&&/^[1-9][0-9]{0,15}$/.test(params.get('replacement')||''))setReplacementTarget({id:params.get('replacement')});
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
 const save=async(k,v,set)=>{const actorId=cloudUser.current;const actorAccess=salesAuthorizationKey(verifiedProfile.current);const stillAuthorized=()=>actorId&&cloudUser.current===actorId&&salesAuthorizationKey(verifiedProfile.current)===actorAccess;const previous={solar_products:products,solar_brands:brands,solar_customers:customers,solar_suppliers:suppliers,solar_tx:tx}[k];try{const receipts=await saveCloud(k,v,previous);if(!stillAuthorized())return false;if(scope!==currentScope.current)return receipts;set(k==='solar_tx'?v.map(t=>({...t,...receipts.find(r=>r.id===t.id)})):v);if(k==='solar_brands'||k==='solar_products'||k==='solar_tx'){try{applyCloudData(await loadCloud({fresh:true,scope}))}catch{if(stillAuthorized()&&scope===currentScope.current)setCloudSyncError(k==='solar_tx'?'تم الحفظ؛ حدّث البيانات لتأكيد أرصدة القاصات.':'تم حفظ التعديل؛ حدّث البيانات لعرض البراند الحالي.')}}return receipts}catch(e){if(!stillAuthorized())return false;console.error(e);alert('لم يكتمل الحفظ. أعد تحميل البيانات وتحقق قبل إعادة المحاولة.');return false}};
 const savePayment=async(row)=>{const receipts=await save('solar_tx',[...tx,{...row,createdBy:authUser?.id,cashboxUserId:authUser?.id}],setTx);return receipts?{...row,...receipts.find(r=>r.id===row.id)}:null};
 const isAdmin=isAdministrator(profile),engineer=isEngineer(profile),accountScopeKey=salesAuthorizationKey(profile);
 const visibleCustomers=useMemo(()=>isAdmin?customers:customers.filter(c=>c.ownerId===authUser?.id),[isAdmin,customers,authUser?.id]);
 const confirmedCash=cashSnapshot?.transactions===tx?currentCashBalances(cashSnapshot,profile):null,userCash=confirmedCash?.own.IQD;
 const cash=confirmedCash?(isAdmin?confirmedCash.total:confirmedCash.own):null;
 useEffect(()=>{
  if(!profile?.id||!profile.active)return;
  let live=true;
  setCloudSyncError('');
  // Keep permission changes live even on pages that use their own data.
  const channel=supabase.channel('solar-scoped-'+profile.id+'-'+scope).on('postgres_changes',{event:'*',schema:'public',table:'profiles',filter:'id=eq.'+profile.id},()=>window.dispatchEvent(new Event('solar-profile-changed')));
  setCloudReady(false);
  if(scope==='none'){
   channel.subscribe();
   return ()=>{live=false;void supabase.removeChannel(channel);};
  }
  const access=cloudSnapshotAccess(profile,scope);
  const stillCurrent=()=>live&&salesAuthorizationKey(verifiedProfile.current)===accountScopeKey;
  // Cash and capital read their own protected reports on mount. Realtime
  // events, reconnections and resume invalidate those reports directly.
  const sync=scope==='finance'?()=>{if(stillCurrent())setFinanceRevision(n=>n+1);}:()=>{loadCloud({fresh:true,scope}).then(d=>{if(stillCurrent())applyCloudData(d);}).catch(()=>{if(stillCurrent())setCloudSyncError('تعذّر تحديث بيانات الحساب. أعد المحاولة.');});};
  if(scope!=='finance')sync();
  const refreshEvents=watchWorkspaceRefresh(sync);
  if(access.staff)supabase.rpc('solar_staff_directory').then(({data,error})=>{if(!error&&stillCurrent())setStaff(data||[]);});
  const tables=workspaceChangeTables(profile,scope);
  for(const table of tables)channel.on('postgres_changes',{event:'*',schema:'public',table},refreshEvents.schedule);
  channel.subscribe(refreshEvents.subscriptionChanged);
  return()=>{live=false;refreshEvents.stop();void supabase.removeChannel(channel);};
 },[accountScopeKey,scope]);
 const refreshCloud=async(afterWrite=false)=>{
  if(scope==='none'||scope!==currentScope.current)return;
  if(scope==='finance'){setFinanceRevision(n=>n+1);return true;}
  if(refreshLock.current===scope){
   if(afterWrite===true)applyCloudData(await loadCloud({fresh:true,scope}));
   return;
  }
  refreshLock.current=scope;setRefreshing(true);setCashSnapshot(null);
  try{applyCloudData(await loadCloud({fresh:true,scope}));return true;}
  catch{
   if(currentScope.current===scope)setCloudSyncError('تعذر تحديث البيانات. تحقق من الاتصال وأعد المحاولة.');
   return false;
  }finally{if(refreshLock.current===scope){refreshLock.current=false;setRefreshing(false);}}
 };
 useEffect(()=>{
  if(!authUser?.id||scope==='none')return;
  const refresh=()=>{void refreshCloud(true).catch(()=>setCloudSyncError('تعذر تأكيد أرصدة القاصات. أعد تحديث البيانات.'));};
  window.addEventListener(VALUATION_EVENT,refresh);
  return()=>window.removeEventListener(VALUATION_EVENT,refresh);
 },[authUser?.id,scope]);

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
 if(!authReady)return <main className="loginPage"><div className="loginCard"><img className="loginLogo azmAppLogo" src="/icon-192.png?v=azm1" alt="" width="76" height="76"/><h1>عبدالرحمن سولار V4.2.6</h1><p>جاري التحقق من الحساب...</p></div></main>;
 if(!authUser)return <AuthLogin onLogin={loginWithPassword}/>;
 if(!profile||profile.id!==authUser.id)return <main className="loginPage"><div className="loginCard"><p>جاري تحميل الصلاحيات…</p><button onClick={logout}>تسجيل خروج</button></div></main>;
 const visibleTx=isAdmin?tx:tx.filter(t=>t.createdBy===authUser?.id);if(profile&&!profile.active)return <main className="loginPage"><div className="loginCard"><h2>{profile.accessUnavailable?'تعذّر التحقق من الصلاحيات':'الحساب موقوف'}</h2>{profile.accessUnavailable?<button onClick={()=>window.dispatchEvent(new Event('solar-profile-changed'))}>إعادة التحقق</button>:<p>راجع مدير البرنامج.</p>}<button onClick={logout}>تسجيل خروج</button></div></main>;
 if(!profile.phone||phoneEditor)return <UserPhone key={profile.id} profile={profile} onSaved={phone=>{if(cloudUser.current!==profile.id)return;setProfile(p=>({...p,phone}));setPhoneEditor(false);refreshCloud().catch(()=>{});}} onClose={profile.phone?()=>setPhoneEditor(false):undefined} onLogout={logout}/>;
 function openStockMovement(productId,warehouseId){
  if(!canOpenPage(profile,'stockMovement')||!navigate('stockMovement'))return;
  const entry=workspaceEntry(window.history.state,profile.id);
  if(entry?.page!=='stockMovement')return;
  // Carry identifiers only, scoped to this browser history entry. The
  // inventory endpoint rechecks the current user's product and warehouse.
  const movement={productId:String(productId),warehouseId:String(warehouseId??'')};
  window.history.replaceState({...window.history.state,[WORKSPACE_HISTORY]:{...entry,movement}},'');
 }
 const navigate=next=>{if(!navigation.canGo(next))return false;setInvoiceReview(null);setPartyLaunch(null);setReplacementTarget(null);if(next==='stock')setSelectedStockTransfer('');if(next==='installations'&&page!=='installations')setNotificationJob(null);if(next==='warehouse'){setSelectedInbound('');setSelectedWarehouse('');setSelectedStockTransfer('');setWarehouseLaunch(v=>v+1);}if(page==='updates'&&next!=='updates')setUpdatesUnlocked(false);if(['sale','purchase'].includes(next)&&next!==page){setInvoiceItems([]);setSearch('');}setPage(next,{confirmed:true});setHomeGroup(null);return true;};
 const openReplacement=target=>{if(navigate('replacements'))setReplacementTarget(target);};
 const shellTools=<NotificationCenter profile={profile} onReplacement={id=>openReplacement({id})} onInbound={id=>{if(navigate('warehouse'))setSelectedInbound(id)}} onDeleteRequest={id=>{if(navigate('deletionRequests'))setDeletionRequest(id)}} admin={isAdmin} warehouse={canOpenPage(profile,'warehouse')} onProfit={target=>{if(navigate('profit')){openProfitNoticeLocation(target,authUser.id,page==='profit');setProfitLaunch(v=>v+1);}}} onStockTransfer={id=>{if(navigate(isAdmin||profile.user_type==='warehouse'?'warehouse':'stock')){setSelectedStockTransfer(id);setSelectedWarehouse('');}}} onWarehouse={async(id,event)=>{
   let invoice=cloudReady&&tx.find(t=>String(t.id)===String(id));
   if(event==='warehouse_ready'&&!invoice&&canOpenPage(profile,'installations')){
    const {data}=await supabase.from('transactions').select('kind').eq('id',id).maybeSingle();
    if(accountScopeKey!==salesAuthorizationKey(verifiedProfile.current))return;
    invoice=data;
    // Some roles can see the installation but cannot read the sale directly.
    if(!invoice){
     const {data:jobs}=await supabase.rpc('solar_installation_jobs');
     if(accountScopeKey!==salesAuthorizationKey(verifiedProfile.current))return;
     if(jobs?.some(job=>String(job.id)===String(id)))invoice={kind:'system'};
    }
   }
   if(event==='warehouse_ready'&&invoice?.kind==='system'&&canOpenPage(profile,'installations')){if(navigate('installations'))setNotificationJob({id:String(id)});}else if(event==='warehouse_ready'){navigate('salesHistory');}else{if(navigate(canOpenPage(profile,'warehouse')?'warehouse':'salesHistory'))setSelectedWarehouse(id);}}} key={authUser.id} userId={authUser.id} onOpen={job=>{if(navigate('installations'))setNotificationJob({id:String(job)})}} onTransfer={id=>{if(navigate('cashTransfers'))setSelectedTransfer(id)}}/>;
 const accountTools=<><button type="button" className="userPhoneButton" aria-label="تعديل رقم هاتفي" onClick={()=>{if(quoteDirty&&!confirm('توجد تعديلات غير محفوظة في التحصيل. مغادرة القسم لتعديل رقم الهاتف؟'))return;setPhoneEditor(true);}}><MenuSymbol name="phone" size={19}/>رقم هاتفي على الوصولات</button><h3 className="accountGroupLabel">إعدادات البرنامج</h3><DisplayPreference userId={profile.id}/><AppUpdate/></>;
 const followInstallation=canOpenPage(profile,'installations')?id=>{if(navigate('installations'))setNotificationJob({id:String(id)});}:undefined;
 const statementActions={
  onFollowInstallation:followInstallation,
  renderSaleEditor:({movementId,customerId,onSaved,onCancel})=><StatementSaleEditor key={customerId+'|'+movementId} movementId={movementId} customerId={customerId} onSaved={onSaved} onCancel={onCancel} profile={profile} products={products} customers={visibleCustomers} staff={staff} onUpdateInvoice={updateInvoice} a4={a4} openA4={openA4} saveA4={saveA4} shareA4={shareA4}/>,
  onDeleteInvoice:deleteInvoice
 };
 const shellStatus=<><ReceiptDeletionRecovery key={accountScopeKey} profile={profile} userId={profile.id} onChanged={refreshCloud}/>{invoiceUiCurrent&&(pendingInvoice||invoiceRecovery||invoiceFeedback)&&<InvoiceAttemptRecovery pending={pendingInvoice} recovery={invoiceRecovery} busy={checkingInvoice} feedback={invoiceFeedback} onCheck={checkInvoice} onClose={()=>setInvoiceRecovery(null)} onContinue={acknowledgeInvoice} onReview={invoiceRecovery?.invoice?.kind!=='purchase'&&canOpenPage(profile,'salesHistory')?reviewRecoveredInvoice:undefined} onDismiss={()=>setInvoiceFeedback('')}/>}{cloudSyncError&&<div className="workspaceSyncError" role="alert"><span>{cloudSyncError}</span><button type="button" disabled={refreshing} onClick={refreshCloud}>{refreshing?"جاري التحديث…":"إعادة المحاولة"}</button></div>}</>;
 const launchParty=(target,party,accountReturn)=>{if((['supplierPayment','purchase'].includes(target)&&!canAccessSupplier(profile,party))||!navigate(target))return;setPartyLaunch({target,id:party.id,name:party.name,customerType:party.customerType||party.customer_type,source:page,accountReturn:['customerDebts','customerStatement'].includes(page)?accountReturn:null});if(target==='supplierPayment'||target==='purchase')setSelectedSupplier(party.name);};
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
 const customerPayment=(c,accountReturn)=>launchParty((c.customerType||c.customer_type)==='wholesale'?'customerPayment':'systemPayment',c,accountReturn);
 const customerSale=(c,accountReturn)=>launchParty((c.customerType||c.customer_type)==='wholesale'?'sale':'system',c,accountReturn);
 const title={replacements:'استبدال',userActivity:'نشاط المستخدمين',purchasesHub:'المشتريات',wholesalePricing:'أسعار المواد',deletionRequests:'طلبات حذف الوصولات',paymentHistory:'التسديدات السابقة',operationControl:'إيقاف البيع والشراء',warranty:'فحص ضمان فاتورة',exchangeRate:'سعر الصرف',customerDebts:'مدينون العملاء',supplierBalances:'الموردون',tahseel:'التحصيل',warehouse:'تجهيز المخزن',stockMovement:'حركة المواد والزبائن',cashTransfers:'استلام وتسليم القاصة',salesHistory:'المبيعات السابقة',products:'تعريف المواد',brands:'إضافة البراندات',customers:'العملاء',customerCreate:'إضافة زبون',customerPayment:'تسديد جملة',systemPayment:'تسديد منظومات',supplierPayment:'تسديد مورد',suppliers:'إضافة الموردين',customerStatement:'كشف حساب عميل',supplierStatement:'كشف حساب مورد',purchase:'شراء',sale:'بيع جملة',system:'بيع منظومات',stock:'المخزن',cash:'الصندوق',profit:'التقارير والأرباح',capital:'رأس المال',installations:'التنصيبات',users:'المستخدمون والصلاحيات',updates:'تحديثات البرنامج'}[page];
 if(page!=='home'&&!canOpenPage(profile,page))return <AppFrame layoutStart={layoutStart} profile={profile} page={page} onNavigate={navigate} toolbar={shellTools} accountTools={accountTools} status={shellStatus} onLogout={logout}><main><div className="empty">هذا القسم غير متاح لحسابك.</div><button onClick={()=>navigate('home')}>العودة للرئيسية</button></main></AppFrame>;
 if(needsCloudSnapshot(page)&&!engineer&&!cloudReady)return <AppFrame layoutStart={layoutStart} profile={profile} page={page} onNavigate={navigate} onOpenAccount={searchAccount} toolbar={shellTools} accountTools={accountTools} status={shellStatus} onLogout={logout}><main><div className="workspaceLoading" role="status"><span>جاري تحميل البيانات…</span><i/><i/><i/></div></main></AppFrame>;
 if(page!=='home')return <AppFrame layoutStart={layoutStart} profile={profile} page={page} onNavigate={navigate} onOpenAccount={searchAccount} toolbar={shellTools} accountTools={accountTools} status={shellStatus} onLogout={logout}><main className={['sale','purchase','system'].includes(page)?'invoicePage':undefined}>{fromPurchases?<button type="button" className="miniContextBack" onClick={returnToPurchases}><MenuSymbol name="arrow" size={16}/>رجوع إلى المشتريات</button>:page!=='cash'&&page!=='warehouse'&&page!=='installations'&&page!=='customerDebts'&&page!=='customerStatement'&&page!=='replacements'&&<div className="top"><button type="button" className="workspaceBack" onClick={navigation.back} aria-label="الرجوع إلى الشاشة السابقة"><MenuSymbol name="arrow" size={18}/>رجوع</button><h2>{title}</h2></div>}{partyLaunch?.target===page&&!(page==='customers'&&partyLaunch.source===page)&&<button type="button" className="miniContextBack" onClick={()=>{if(['customerStatement','customerDebts','customers','customerCreate'].includes(partyLaunch.source))navigation.back();else{setPage(partyLaunch.source);window.scrollTo({top:0,behavior:'instant'});}}}><MenuSymbol name="arrow" size={16}/>{partyLaunch.accountReturn?.fromList?'الرجوع إلى قائمة المدينين':'الرجوع إلى الحساب'}</button>}{page==='updates'&&!updatesUnlocked?<ProtectedUpdates login={profile?.username||authUser?.email} onUnlock={()=>setUpdatesUnlocked(true)}/>:<>{page==='deletionRequests'&&<DeletionRequests key={accountScopeKey} profile={profile} initialId={deletionRequest} onChanged={refreshCloud}/>} {page==='warranty'&&<WarrantyScanner/>}{page==='operationControl'&&<OperationControls/>}{page==='wholesalePricing'&&<WholesalePricing key={profile.id} profile={profile}/>}{page==='exchangeRate'&&<ExchangeRate profile={profile}/>} {page==='supplierBalances'&&<SupplierBalances profile={profile} a4={a4}/>} {page==='customerDebts'&&<PartyBalances {...statementActions} key={accountScopeKey} onBack={navigation.back} returnState={partyLaunch?.source===page?partyLaunch.accountReturn:null} onChanged={refreshCloud} initialAccountId={partyLaunch?.source===page?partyLaunch.id:null} onPayment={customerPayment} onSale={customerSale} profile={profile} a4={a4} openA4={openA4}/>} {page==='tahseel'&&<TahseelWorkspace personalPriceBasis={usesPersonalSalePrices(profile)} fullAccess={canManageQuotes(profile)} key={accountScopeKey} products={products} userId={authUser.id} a4={a4} openA4={openA4} onDirtyChange={setQuoteDirty}/>}{page==='purchasesHub'&&<PurchasesHub key={accountScopeKey} profile={profile} history={purchases} onNew={()=>openPurchaseAction('purchase')} onMaterial={canOpenPage(profile,'products')?()=>openPurchaseAction('products'):null} onEdit={row=>openPurchaseAction('purchase',row)} onDelete={deleteInvoice} onRefresh={refreshCloud} refreshing={refreshing} renderExport={row=><PurchaseExport row={row}/>}/>}
 {page==='replacements'&&<ReplacementWorkspace key={accountScopeKey} profile={profile} target={replacementTarget} onBack={navigation.back} onChanged={refreshCloud} a4={a4} openA4={openA4} shareA4={shareA4}/>}
 {page==='products'&&<ProductsManager brands={brands} products={products} setProducts={v=>save('solar_products',v,setProducts)} addProduct={fromPurchases?async event=>{const result=await addProduct(event);if(result!==false)returnToPurchases();return result;}:addProduct}/>} {page==='brands'&&<BrandsManager brands={brands} setBrands={v=>save('solar_brands',v,setBrands)}/>} {(page==='customers'||page==='customerCreate')&&<CustomerWorkspace {...statementActions} key={accountScopeKey+'|'+page+String(partyLaunch?.launchId||partyLaunch?.id||'')} initialCreate={page==='customerCreate'} initialAccountId={partyLaunch?.source===page?partyLaunch.id:null} profile={profile} staff={staff} rows={visibleCustomers} onChanged={refreshCloud} a4={a4} onPayment={customerPayment} onSale={customerSale}/>} {page==='suppliers'&&<SupplierDirectory key={accountScopeKey+'|supplier-'+String(partyLaunch?.launchId||partyLaunch?.id||'')} initialAccountId={partyLaunch?.source===page?partyLaunch.id:null} profile={profile} suppliers={suppliers} onChanged={refreshCloud} a4={a4} tx={visibleTx} canEditRate={canEditExchangeRate(profile)} onPayment={r=>launchParty('supplierPayment',r)} onPurchase={r=>launchParty('purchase',r)} renderPurchaseEditor={(row,close)=><PurchaseCurrencyEditor contact={profile} row={row} products={products} suppliers={suppliers} onUpdate={updateInvoice} onCancel={close} canEditRate={canEditExchangeRate(profile)}/>}/>} {page==='supplierPayment'&&<SupplierPayment profile={profile} canEditRate={canEditExchangeRate(profile)} suppliers={suppliers} tx={visibleTx} initialParty={selectedSupplier} balance={userCash} onChanged={refreshCloud} a4={a4} openA4={openA4} saveA4={saveA4} shareA4={shareA4}/>} {page==='customerPayment'&&<SystemPayment profile={profile} key={accountScopeKey+'wholesale'+(partyLaunch?.id||'')} initialCustomerId={partyLaunch?.target==='customerPayment'?partyLaunch.id:''} ledgerType="wholesale" onChanged={refreshCloud} a4={a4}/>} {page==='systemPayment'&&<SystemPayment profile={profile} key={accountScopeKey+'system-payment'+(partyLaunch?.id||'')} initialCustomerId={partyLaunch?.target==='systemPayment'?partyLaunch.id:''} onChanged={refreshCloud} a4={a4}/>} {page==='customerStatement'&&<CustomerStatement {...statementActions} key={accountScopeKey} onBack={navigation.back} returnState={partyLaunch?.source===page?partyLaunch.accountReturn:null} initialId={partyLaunch?.source===page?partyLaunch.id:''} onPayment={customerPayment} onSale={customerSale} profile={profile} canReconcile={canOpenPage(profile,'customerReconcile')} onChanged={refreshCloud} a4={a4} openA4={openA4} saveA4={saveA4} shareA4={shareA4}/>} {page==='supplierStatement'&&<SupplierStatement profile={profile} key={accountScopeKey} onPayment={r=>launchParty('supplierPayment',r)} onPurchase={r=>launchParty('purchase',r)} initialParty={selectedSupplier} canEditRate={canEditExchangeRate(profile)} suppliers={suppliers} tx={visibleTx} onChanged={refreshCloud} a4={a4} openA4={openA4} saveA4={saveA4} shareA4={shareA4} renderPurchaseEditor={(row,close)=><PurchaseCurrencyEditor contact={profile} row={row} products={products} suppliers={suppliers} onUpdate={updateInvoice} onCancel={close} canEditRate={canEditExchangeRate(profile)}/>}/>} {hubEditId&&(hubInvoice?<PurchaseCurrencyEditor key={accountScopeKey+'|'+hubEditId} contact={profile} row={hubInvoice} products={products} suppliers={suppliers} onUpdate={updateInvoice} onCancel={returnToPurchases} canEditRate={canEditExchangeRate(profile)}/>:<p className="empty" role="status">هذا الوصل غير متاح ضمن مشترياتك الحالية.</p>)}
 {(page==='sale'||page==='purchase'&&!hubEditId)&&<InvoiceBuilder refreshing={refreshing} hideHistory={fromPurchases} contact={profile} onChanged={refreshCloud} key={accountScopeKey+'|'+page+(partyLaunch?.id||'')} initialParty={partyLaunch?.target===page?partyLaunch.name:''} canDeleteSales={canDeleteSale(profile,profile.id,'sale')} history={visibleTx.filter(t=>t.kind===page)} onDeleteInvoice={deleteInvoice} onUpdateInvoice={updateInvoice} kind={page} products={products} parties={page==='purchase'?suppliers:visibleCustomers.filter(c=>String(c.customerType||'').includes('جملة'))} items={invoiceUiCurrent?invoiceItems:[]} setItems={setInvoiceItems} search={invoiceUiCurrent?search:''} setSearch={setSearch} onSave={async(meta,items)=>{const result=await submitInvoice(page,meta,items);alert(savedInvoiceMessage(result));if(fromPurchases)returnToPurchases();return result;}} canEditRate={canEditExchangeRate(profile)}/>} {page==='system'&&<SystemSale onFollow={followInstallation} contact={profile} key={accountScopeKey+'system'+(partyLaunch?.id||'')} initialParty={partyLaunch?.target==='system'?partyLaunch.name:''} products={products} customers={visibleCustomers.filter(c=>String(c.customerType||'').includes('مفرد'))} installers={staff.filter(u=>u.user_type==='installer')} onSave={async(data)=>{try{return (await submitInvoice('system',{...data,mode:'credit'},data.items))}catch(e){if(!e.invoiceRecoveryHandled)alert(e.message||'تعذر حفظ المنظومة');return false;}}}/>} {page==='stock'&&<InventoryWorkspace onOpenMovement={canOpenPage(profile,'stockMovement')?openStockMovement:null} key={accountScopeKey+'|'+(selectedStockTransfer||'inventory')} initialTransferId={selectedStockTransfer} profile={profile} a4={a4} onChanged={refreshCloud}/>} {page==='warehouse'&&<WarehouseWorkspace onReplacements={()=>openReplacement({warehouse:true})} selectedInbound={selectedInbound} key={accountScopeKey+'|'+warehouseLaunch} onBack={navigation.back} selectedTransfer={selectedStockTransfer} onClearTransfer={()=>setSelectedStockTransfer('')} profile={profile} onClearSelection={()=>setSelectedWarehouse('')} a4={a4} openA4={openA4} shareA4={shareA4} onChanged={refreshCloud} selectedInvoice={selectedWarehouse}/>} {page==='stockMovement'&&<StockMovements initialSelection={workspaceEntry(window.history.state,profile.id)?.movement} key={accountScopeKey} profile={profile} a4={a4} openA4={openA4} shareA4={shareA4}/>} {page==='cash'&&<CashWorkspace revision={financeRevision} profile={profile} staff={staff} onChanged={refreshCloud} a4={a4} onNavigate={navigate}/>} {page==='profit'&&<ProfitWorkspace key={[profitLaunch,profitRoute.tab,profitRoute.requestId,profile.id,profile.user_type,profile.is_admin,JSON.stringify(profile.permissions||{})].join('|')} initialTab={profitRoute.tab} initialTransferId={profitRoute.requestId} tx={tx} profile={profile} staff={staff} onChanged={refreshCloud} a4={a4}/>} {page==='cashTransfers'&&<CashTransfers profile={profile} onChanged={refreshCloud} selectedTransfer={selectedTransfer}/>} {page==='paymentHistory'&&<PaymentHistory key={accountScopeKey} profile={profile} a4={a4} onChanged={refreshCloud}/>} {page==='salesHistory'&&<SalesHistory onReplace={invoiceId=>openReplacement({invoiceId})} key={accountScopeKey+'|'+(scopedInvoiceReview?.id||'archive')} initialSearch={scopedInvoiceReview?String(scopedInvoiceReview.receiptNo):''} initialKind={scopedInvoiceReview?.kind||''} onPrepareEdit={async()=>{if(!cloudReady)applyCloudData(await loadCloud({scope}));}} profile={profile} customers={customers} products={products} staff={staff} onUpdateInvoice={updateInvoice} onChanged={refreshCloud} a4={a4} openA4={openA4} saveA4={saveA4} shareA4={shareA4} onFollow={followInstallation}/>} {page==='installations'&&<InstallationWorkflow key={accountScopeKey} onBack={navigation.back} profile={profile} onChanged={refreshCloud} selectedJob={notificationJob}/>} {page==='capital'&&<CapitalWorkspace key={profile.id} profile={profile} revision={financeRevision}/>} {page==='userActivity'&&<UserActivity key={profile.id} profile={profile} a4={a4}/>} {page==='users'&&(profile?.is_admin?<UserAdminWorkspace key={accountScopeKey} profile={profile}/>:<div className="empty">هذه الصفحة للأدمن فقط</div>)} {page==='updates'&&<div className="updateBox"><b>عبدالرحمن سولار V4.2.6 – استبدال البطاريات ومتابعة الإرجاع</b><span>النسخة المرجعية الحالية محفوظة في GitHub ويتم نشرها عبر Vercel.</span><em>V4.2.6 • النسخة المحفوظة ✓</em><div className="updateDownloads"><a href="https://github.com/mohammed7abdulkareem-source/solar-abdulrahman/archive/refs/heads/main.zip" download><MenuSymbol name="download" size={17}/> تنزيل نسخة البرمجة كاملة ZIP</a><button onClick={async()=>{const url=window.location.origin+'/?install=1';if(navigator.share)await navigator.share({title:'عبدالرحمن سولار V4.2.6',text:'افتح الرابط في Chrome على Android أو Safari على iPhone، ثم اضغط «تثبيت البرنامج»',url});else{await navigator.clipboard.writeText(url);alert('تم نسخ رابط التثبيت')}}}><MenuSymbol name="share" size={17}/> إرسال البرنامج لشخص</button><button onClick={async()=>{if(installPrompt){installPrompt.prompt();await installPrompt.userChoice;setInstallPrompt(null)}else alert('إذا كان التطبيق مثبتاً مسبقاً فلن يظهر طلب جديد. وإلا افتح قائمة المتصفح ⋮ واختر تثبيت التطبيق / إضافة إلى الشاشة الرئيسية.')}}><MenuSymbol name="download" size={17}/> تثبيت التطبيق على الهاتف</button></div><small className="updateNote">ملف ZIP يحتوي كود البرنامج حتى نقدر نكمل عليه مستقبلاً من نفس المرحلة. البرنامج مجهز كتطبيق PWA؛ بعد التثبيت يفتح من أيقونة مستقلة بدون واجهة المتصفح، والتحديثات تصل من نفس النسخة المنشورة.</small><div className="passwordInfo"><b>حماية البرنامج</b><span>كل مستخدم يدخل بحسابه الخاص. تنزيل البرمجة والتحديثات متاح للأدمن بعد تأكيد باسورد حسابه.</span></div><DataReset onReset={async()=>{setInvoiceItems([]);setSearch('');await refreshCloud()}}/><button className="logoutBtn" onClick={logout}>تسجيل خروج من هذا الجهاز</button></div>} {(page==='payments'||page==='statements')&&<div className="empty">هذا القسم جاهز للمرحلة التالية بعد ربط قاعدة البيانات.</div>}</>}</main></AppFrame>;
 return <AppFrame layoutStart={layoutStart} profile={profile} page={page} onNavigate={navigate} onOpenAccount={searchAccount} toolbar={shellTools} accountTools={accountTools} status={shellStatus} onLogout={logout}><main className="home"><PremiumDashboard key={accountScopeKey} onModeChange={setHomeMode} profile={profile} ready={cloudReady&&(!cloudSnapshotAccess(profile).cashBalances||!!confirmedCash)} tx={isAdmin?tx:visibleTx} products={products} customers={visibleCustomers} cash={cash||{IQD:null,USD:null}} onNavigate={navigate} onGroup={setHomeGroup} onRefresh={refreshCloud} refreshing={refreshing}/>
{homeGroup&&<div className="groupOverlay" onClick={()=>setHomeGroup(null)}><div className="groupSheet" ref={groupDialog} role="dialog" aria-modal="true" aria-label={homeGroup==='add'?'إضافة وتعريف':'التسديدات والحسابات'} onClick={e=>e.stopPropagation()}><div className="groupHead"><h3>{homeGroup==='add'?'إضافة':'التسديدات والحسابات'}</h3><button type="button" aria-label="إغلاق الإجراءات" onClick={()=>setHomeGroup(null)}><MenuSymbol name="close" size={19}/></button></div><div className="groupGrid">{(homeGroup==='add'?[['◇','تعريف المواد','products','gold'],['◆','إضافة البراندات','brands','teal'],['♙','العملاء','customers','blue'],['⌂','الموردون','suppliers','violet']]:[['▤','مدينون العملاء','customerDebts','blue'],['⌂','الموردون','supplierBalances','violet'],['↓','تسديد بيع جملة','customerPayment','teal'],['☀↓','تسديد منظومة','systemPayment','gold'],['↓','تسديد مورد','supplierPayment','violet'],['≡','كشف حساب عميل','customerStatement','blue'],['≡','كشف حساب مورد','supplierStatement','violet']]).filter(x=>canOpenPage(profile,x[2])).map(([i,t,k,color])=><button className={color+(k==='supplierPayment'?' supplierPaymentTile':'')} key={t} onClick={()=>{setHomeGroup(null);setPage(k)}}><span className="menuIcon"><MenuSymbol name={k}/></span><b>{t}</b></button>)}</div></div></div>}<div className="version">V4.2.6 • التصميم العام</div></main></AppFrame>
}
function Master({onSubmit,rows}){return <><form onSubmit={onSubmit} className="card form"><input name="name" placeholder="الاسم" required/><input name="phone" placeholder="رقم الهاتف"/><button>حفظ</button></form><List rows={rows.map(x=>[x.name,x.phone])}/></>}
function TxForm({kind,products,parties,onSubmit}){return <form onSubmit={onSubmit} className="card form"><PartySearch rows={parties} name="party"/><select name="product" required><option value="">اختر المادة</option>{products.map(x=><option value={x.id} key={x.id}>{x.name} — متوفر {x.qty}</option>)}</select><input name="qty" type="number" step=".01" min=".01" placeholder="الكمية" required/><input name="price" type="number" step=".01" placeholder="السعر" required/><select name="currency"><option>USD</option><option>IQD</option></select><select name="mode"><option value="cash">نقدي</option><option value="credit">آجل</option></select><button>حفظ العملية</button></form>}
function List({rows}){return <div className="list">{rows.length?rows.map((r,i)=><div className="row" key={i}><b>{r[0]}</b><span>{r[1]}</span></div>):<div className="empty">لا توجد بيانات بعد</div>}</div>}
function InstallFirst({installPrompt,onInstalled}){
 const [msg,setMsg]=useState('');const [ios,setIos]=useState(false);const [android,setAndroid]=useState(false);
 useEffect(()=>{const ua=navigator.userAgent||'';setIos(/iPhone|iPad|iPod/i.test(ua));setAndroid(/Android/i.test(ua))},[]);
 const install=async()=>{if(installPrompt){await installPrompt.prompt();const choice=await installPrompt.userChoice;if(choice?.outcome==='accepted'){onInstalled();return}setMsg('لم يكتمل التثبيت. افتح الرابط في Chrome ثم اختر تثبيت التطبيق.');return}if(ios)setMsg('في Safari اضغط مشاركة □↑ ثم «إضافة إلى الشاشة الرئيسية» ثم «إضافة».');else if(android)setMsg('افتح هذا الرابط في Google Chrome، ثم اضغط ⋮ واختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية». لا تثبت أي APK يظهر من مصدر خارجي.');else setMsg('من قائمة المتصفح اختر تثبيت التطبيق / إضافة إلى الشاشة الرئيسية.')};
 return <main className="installFirstPage"><div className="installFirstCard"><img className="installInviteIcon azmAppLogo" src="/icon-512.png?v=azm1" alt="" width="100" height="100"/><h1>عبدالرحمن سولار</h1><p className="installLead">تثبيت آمن من المتصفح</p><button className="installMainBtn" onClick={install}>📱 تثبيت البرنامج</button>{android&&<div className="safeInstallNote"><b>Android</b><span>يتم التثبيت كتطبيق ويب PWA من Chrome فقط — بدون APK.</span></div>}{ios&&<div className="iosHint"><b>iPhone / iPad</b><span>Safari ← مشاركة □↑ ← إضافة إلى الشاشة الرئيسية</span></div>}{msg&&<div className="installHelp">{msg}</div>}<small>بعد التثبيت افتح التطبيق من الأيقونة ثم سجل الدخول.</small></div></main>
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
 return <main className="loginPage"><div className="loginCard"><img className="loginLogo azmAppLogo" src="/icon-192.png?v=azm1" alt="" width="76" height="76"/><h1>عبدالرحمن سولار V4.2.6</h1><p>تسجيل الدخول بالاسم أو البريد الإلكتروني</p>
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
function StockReport({products,reconciliation}){const [cost,setCost]=useState(true),[query,setQuery]=useState(''),[brand,setBrand]=useState(''),[category,setCategory]=useState('');const available=products.filter(p=>(+p.qty||0)>0&&(!brand||p.brand===brand)&&(!category||p.category===category)&&[p.name,p.code,p.brand,p.category].join(' ').toLowerCase().includes(query.trim().toLowerCase()));const total=available.reduce((a,p)=>a+p.qty*p.cost,0);const makeText=()=>available.map(p=>p.name+' | '+p.qty+(cost?' | '+p.cost+' د.ع | '+fmt((+(p.bookQty??p.qty)||0)*(+p.cost||0))+' د.ع':'')).join('\n')+(cost?'\nالمجموع الكلي: '+fmt(total)+' د.ع':'');const stockHtml=()=>{const rows=available.map(p=>'<tr><td>'+p.name+'<br><small>'+(p.brand||'')+' '+(p.category||'')+'</small></td><td>'+(p.qty||'')+'</td>'+(cost?'<td>'+Number(p.cost||0).toLocaleString('en-US')+'</td><td>'+((+(p.bookQty??p.qty)||0)*(+p.cost||0)).toLocaleString('en-US')+'</td>':'')+'</tr>').join('');const body='<table><thead><tr><th>المادة</th><th>العدد</th>'+(cost?'<th>الكلفة د.ع</th><th>المجموع د.ع</th>':'')+'</tr></thead><tbody>'+rows+'</tbody></table>';return a4('كشف المخزون',body,cost?total.toLocaleString('en-US')+' د.ع':'',new Date().toLocaleDateString('ar-IQ'))}; const preview=()=>openA4(stockHtml());const share=async()=>{const text='مخزون عبدالرحمن سولار\n'+makeText();await shareA4('كشف-المخزون',text,stockHtml())};return <div><ReportActions enabled html={stockHtml()} filename="كشف-المخزون"/>{reconciliation}<div className="reportFilters"><input aria-label="بحث المخزون" placeholder="ابحث بالاسم أو الكود…" value={query} onChange={e=>setQuery(e.target.value)}/><select aria-label="البراند" value={brand} onChange={e=>setBrand(e.target.value)}><option value="">كل البراندات</option>{[...new Set(products.map(p=>p.brand).filter(Boolean))].map(b=><option key={b}>{b}</option>)}</select><select aria-label="الصنف" value={category} onChange={e=>setCategory(e.target.value)}><option value="">كل الأصناف</option>{[...new Set(products.map(p=>p.category).filter(Boolean))].map(c=><option key={c}>{c}</option>)}</select><small>{available.length} مادة متوفرة ضمن الفلتر</small></div><div className="reportOptions"><label><input type="checkbox" checked={cost} onChange={e=>setCost(e.target.checked)}/> مع الكلفة</label></div><div className={"stockTable"+(cost?"":" unpriced")}><div className="stockRow head"><b>المادة</b><b>العدد</b>{cost&&<><b>السعر</b><b>المجموع</b></>}</div>{available.map(p=><div className="stockRow" key={p.id}><span className="stockMaterial"><b>{p.name}</b><small>{p.brand||"بدون براند"} • {p.category||"بدون صنف"}</small></span><span>{p.qty}</span>{cost&&<><span>{fmt(p.cost)} د.ع</span><span>{fmt((+(p.bookQty??p.qty)||0)*(+p.cost||0))} د.ع</span></>}</div>)}</div>{cost&&<div className="grandTotal"><span>المجموع الكلي</span><b>{fmt(total)} د.ع</b></div>}</div>}
