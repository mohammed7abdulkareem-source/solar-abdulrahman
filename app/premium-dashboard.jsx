'use client';
import {userDisplayName} from './user-name-utils.mjs';

import {useEffect,useRef,useState} from 'react';
import PremiumCommandDirectory from './premium-command-directory';
import SolarHorizonDirectory from './solar-horizon-directory';
import AlternativeSectionDirectory from './alternative-section-directory';
import GroupedSectionDirectory from './grouped-section-directory';
import GeneralSectionDirectory from './general-section-directory';
import SectionLayoutEditor,{useSectionLayout} from './section-layout';
import {orderedSections} from './section-layout-utils.mjs';
import {sectionGroups,sections} from './section-directory.mjs';
import {matchesSectionQuery,searchCategories} from './quick-search-utils.mjs';
import {normalizeSearch} from './party-search-utils.mjs';
import HomeMaterialResults from './home-material-results';
import AppIcon from './app-icons';
import SalesTrend from './sales-trend';
import {canOpenPage,canSeeCash,isAdministrator} from './access-utils.mjs';
import {capitalAccounts} from './capital-reports.mjs';
import {formatMoney as money} from './money-format.mjs';
import {dateKey} from './supplier-utils.mjs';
import {stockPricePermissions} from './stock-price-permissions.mjs';
import {isPriceViewer} from './sales-roles.mjs';
function DashboardHeading({profile,query,onQuery,onRefresh,refreshing,canFindMaterials,materials,onMode}) {
  const input = useRef(null);
  function clear() {
    onQuery('');
    input.current?.focus();
  }
  return <header className="dashboardSectionFinder">
    <div className="dashboardDirectoryWelcome">
      <div><p>أهلًا {userDisplayName(profile)}</p><h1>{materials ? 'بحث المواد' : 'أقسام البرنامج'}</h1></div>
      <button type="button" className="dashboardRefresh" onClick={onRefresh} disabled={refreshing} aria-busy={refreshing}>
        <AppIcon name="refresh" size={18}/><span>{refreshing ? 'جاري التحديث…' : 'تحديث'}</span>
      </button>
    </div>
    <div className="dashboardFinderControls">
      {canFindMaterials && <div className="dashboardSearchMode" role="group" aria-label="نوع البحث في الرئيسية">
        <button type="button" aria-pressed={!materials} onClick={()=>onMode('sections')}><AppIcon name="grid" size={16}/>الأقسام</button>
        <button type="button" aria-pressed={materials} onClick={()=>onMode('products')}><AppIcon name="products" size={16}/>المواد</button>
      </div>}
      <div className="dashboardSectionSearch" role="search" aria-label={materials ? 'بحث المواد' : 'بحث الأقسام'}>
      <AppIcon name="search" size={20}/>
      <input ref={input} aria-label={materials ? 'البحث في المواد' : 'البحث في الأقسام'} placeholder={materials ? 'اسم المادة أو الموديل أو الكود أو البراند…' : 'ابحث عن قسم…'} maxLength={100} autoComplete="off" value={query} onChange={event => onQuery(event.target.value)}/>
      {query && <button type="button" aria-label={materials ? 'مسح البحث في المواد' : 'مسح البحث في الأقسام'} onClick={clear}><AppIcon name="close" size={17}/></button>}
      </div>
    </div>
  </header>;
}

function ColumnSummary({profile,ready,tx,products,customers,cash,onNavigate}) {
  const can = id => canOpenPage(profile,id);
  const admin = isAdministrator(profile), field = ['installer','warehouse'].includes(profile.user_type);
  const metrics = [];
  const salesRows = can('salesHistory') ? tx.filter(row => ['sale','system'].includes(row.kind) && row.date && Number.isFinite(new Date(row.date).getTime())) : [];
  if (can('salesHistory')) {
    const today = dateKey(new Date());
    const daily = salesRows.filter(row => dateKey(row.date) === today);
    const value = daily.reduce((total,row) => total + Number(row.total || 0), 0);
    metrics.push({id:'salesHistory',title:'إجمالي مبيعات اليوم',value,detail:daily.length + ' فاتورة',icon:'receipt',color:'teal'});
  }
  if (!field && can('stock')) {
    const catalogOnly = !stockPricePermissions(profile).cost || products.some(product => Number(product.qty) > 0 && product.cost == null);
    if (catalogOnly) {
      metrics.push({id:'stock',title:'مواد الكتالوج',value:products.length,unit:'مادة',detail:'عرض أرصدة المخازن',icon:'package',color:'blue'});
    } else {
      const stock = products.reduce((total,p) => total + Math.max(0,Number(p.qty || 0)) * Number(p.cost || 0), 0);
      metrics.push({id:'stock',title:'المخزون بالكلفة',value:stock,detail:'رصيد المواد الحالي',icon:'package',color:'blue'});
    }
  }
  if (canSeeCash(profile)) metrics.push({id:'cash',title:admin?'الصندوق بالدينار':'قاصتي بالدينار',value:cash.IQD,detail:admin?'كل القاصات':'قاصة المستخدم',icon:'wallet',color:'gold'});
  if (!field && can('customerDebts')) metrics.push({id:'customerDebts',title:'ديون العملاء لنا',value:capitalAccounts(tx,customers).total,detail:'أرصدة الحسابات',icon:'users',color:'violet'});
  return <> {!!metrics.length&&<div className="premiumMetrics">{metrics.map(m=><button type="button" key={m.id} onClick={()=>can(m.id)&&onNavigate(m.id)} disabled={!can(m.id)} aria-label={'فتح '+m.title}><div><span>{m.title}</span><i className={m.color}><AppIcon name={m.icon}/></i></div><strong>{ready?money(m.value):'—'} <small>{m.unit || 'د.ع'}</small></strong><small>{ready?m.detail:'جاري التحديث…'}{ready&&m.id==='cash'&&Number(cash.USD)!==0&&<bdi> · {money(cash.USD,'USD')} $</bdi>}</small></button>)}</div>}
 {ready&&!field&&can('salesHistory')&&<SalesTrend rows={salesRows}/>}
  </>;
}
export default function PremiumDashboard({onModeChange,profile,ready,tx,products,customers,cash,onNavigate,onRefresh,refreshing=false}){
 const can=id=>canOpenPage(profile,id);
 const [searchMode,setSearchMode]=useState(()=>isPriceViewer(profile)?'products':'sections');
 const canFindMaterials=searchCategories(profile).includes('products'),materials=canFindMaterials && searchMode==='products';
 const [sectionQuery,setSectionQuery]=useState(''),[editingLayout,setEditingLayout]=useState(false),[layoutMessage,setLayoutMessage]=useState('');
 const {layout,setLayout,error:layoutError,loading:layoutLoading,refresh:reloadLayout}=useSectionLayout(profile.id);
 const [materialRefresh,refreshMaterials]=useState(0);
 useEffect(()=>{setEditingLayout(false);onModeChange(layout.mode);},[layout.mode,onModeChange]);
 function refreshDirectory(){
  reloadLayout();
  if(materials)refreshMaterials(value=>value+1);
  window.dispatchEvent(new Event('solar-profile-changed'));
  if(layout.mode==='columns')void onRefresh();
 }
 const editable=can('layoutCustomize'),allowed=sections.flatMap(([,rows])=>rows).filter(([id])=>id!=='home'&&can(id));
 const colors={sale:'blue',system:'teal',purchase:'purple',stock:'teal',customerPayment:'green',systemPayment:'green',supplierPayment:'red',customers:'pink',suppliers:'purple',products:'orange',customerDebts:'orange',profit:'blue',cash:'green'};
 const labelById=new Map(allowed),matches=([id,label])=>matchesSectionQuery(id,label,sectionQuery);
 const grouped=sectionGroups.map(group=>[group.title,group.ids.filter(id=>labelById.has(id)).map(id=>[id,labelById.get(id)]).filter(matches)]).filter(([,rows])=>rows.length);
 const visible=layout.order?.length?[['أقسامي',orderedSections(allowed,layout.order).filter(matches)]].filter(([,rows])=>rows.length):grouped;
 const needle=normalizeSearch(sectionQuery);
 const crossSearch=canFindMaterials && needle.length>=2 && !allowed.some(matches) &&
   !sectionGroups.some(group=>normalizeSearch(group.title).includes(needle) && group.ids.some(id=>labelById.has(id)));
 return <section className={'premiumDashboard clarityDashboard'+(layout.mode==='general'?' generalDashboard':'')}>
 <DashboardHeading profile={profile} query={sectionQuery} onQuery={setSectionQuery} onRefresh={refreshDirectory} refreshing={layoutLoading||refreshing}
   canFindMaterials={canFindMaterials} materials={materials} onMode={setSearchMode}/>
 {materials ? <HomeMaterialResults key={materialRefresh} profile={profile} query={sectionQuery}/> : <>
 {layout.mode==='columns'&&<div className="sectionDesignToolbar">{editable&&<button type="button" className="sectionCustomizeOpen" disabled={layoutLoading} onClick={()=>{setEditingLayout(v=>!v);setLayoutMessage('');}}><AppIcon name="grid" size={17}/>ترتيب الأقسام وعدد الأعمدة</button>}</div>}{layoutMessage&&<p className="workflowSuccess" role="status">{layoutMessage}</p>}{layoutError&&<p role="alert">{layoutError}</p>}{layout.mode==='columns'&&editingLayout&&editable&&<SectionLayoutEditor key={layout.revision} layout={layout} rows={allowed} onCancel={()=>setEditingLayout(false)} onSaved={next=>{setLayout(next);setEditingLayout(false);setLayoutMessage('تم حفظ ترتيب أقسامك.');}}/>}
 {layout.mode==='general'?<GeneralSectionDirectory profile={profile} order={layout.order} query={sectionQuery} onNavigate={onNavigate}/>:layout.mode==='premium'?<PremiumCommandDirectory profile={profile} query={sectionQuery} onNavigate={onNavigate}/>:layout.mode==='solar'?<SolarHorizonDirectory profile={profile} query={sectionQuery} onNavigate={onNavigate}/>:layout.mode==='groups'?<GroupedSectionDirectory profile={profile} query={sectionQuery} onNavigate={onNavigate}/>:layout.mode==='desk'?<AlternativeSectionDirectory mode={layout.mode} profile={profile} query={sectionQuery} onNavigate={onNavigate}/>:<nav className="sectionDirectory customLayout" data-mobile-columns={layout.mobileColumns} style={{'--section-mobile-columns':layout.mobileColumns,'--section-desktop-columns':layout.desktopColumns}} aria-label="كل أقسام البرنامج">{visible.map(([title,rows],groupIndex)=><section key={title}><h2>{title}</h2><div className="sectionTileGrid">{rows.map(([id,label],index)=><a key={id} className={'sectionTile '+(colors[id]||['blue','purple','teal','orange','green','pink'][(index+groupIndex)%6])} href={'/?section='+id} onClick={e=>{if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;e.preventDefault();onNavigate(id);}}><span><AppIcon name={id} size={25}/></span><b>{label}</b></a>)}</div></section>)}{!visible.length&&<p className="uiEmpty">لا يوجد قسم بهذا الاسم.</p>}</nav>}
 {crossSearch && <button type="button" className="dashboardFindMaterial" onClick={()=>setSearchMode('products')}><AppIcon name="search" size={17}/>بحث في المواد</button>}
 {layout.mode==='columns'&&<ColumnSummary {...{profile,ready,tx,products,customers,cash,onNavigate}}/>}
 </>}
 </section>;
}
