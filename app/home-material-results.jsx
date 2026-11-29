'use client';
import AppIcon from './app-icons';
import MaterialSearchResult from './material-search-result';
import useScopedSearch from './use-scoped-search';

export default function HomeMaterialResults({profile,query}) {
  const {result,ready,loading,error,retry} = useScopedSearch({profile,query,category:'products',enabled:true});
  const rows = result.products;
  return <section className="homeMaterialResults" aria-labelledby="home-material-title" aria-busy={loading}>
    <header>
      <div><h2 id="home-material-title"><AppIcon name="products" size={20}/>نتائج المواد</h2>
        <p>الكميات المتاحة في المخازن المسموحة لك</p></div>
      {ready && !loading && !error && rows.length > 0 && <span>{rows.length}{result.more.products ? '+' : ''} مادة</span>}
    </header>
    {!ready ? <p className="homeMaterialStatus" role="status">اكتب حرفين أو رقمين على الأقل للبحث عن مادة.</p>
      : loading ? <p className="homeMaterialStatus" role="status">جاري البحث عن المواد…</p>
      : error ? <div className="homeMaterialStatus" role="alert"><p>{error}</p><button type="button" onClick={retry}>إعادة المحاولة</button></div>
      : !rows.length ? <p className="homeMaterialStatus" role="status">لا توجد مواد مطابقة. جرّب جزءاً من اسم المادة أو كودها.</p>
      : <><div className="homeMaterialList">{rows.map(row=><MaterialSearchResult key={row.id} row={row} profile={profile}/>)}</div>
        {result.more.products && <small className="homeMaterialNarrow">توجد مواد أخرى مطابقة. أضف اسم البراند أو أكمل الموديل لتضييق النتائج.</small>}</>}
  </section>;
}
