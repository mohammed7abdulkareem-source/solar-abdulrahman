'use client';
import {useId} from 'react';
import AppIcon from './app-icons';
import {formatMoney} from './money-format.mjs';
import {notificationQuantity} from './notification-details.mjs';

function PriceAmount({value}){
 const amount=formatMoney(value);
 return <bdi dir="ltr" className={amount.length>13?'structuredNoticeLargeAmount':undefined}>{amount}</bdi>;
}

function PriceInfo({item}){
 const previous=item.oldEnabled!==undefined&&
  (item.oldEnabled!==item.enabled||item.oldMinPrice!==item.minPrice);
 return <>
  {item.enabled===true?<strong className="structuredNoticePrice">
   <PriceAmount value={item.minPrice}/><small>د.ع</small>
  </strong>:item.enabled===false?<strong className="structuredNoticePrice automatic">تلقائي</strong>:
   <span className="structuredNoticePrice unknown">غير متاح</span>}
  {item.oldEnabled===false&&item.enabled===false&&<span className="structuredNoticePrevious">السعر اليدوي غير مفعّل</span>}
  {previous&&<span className="structuredNoticePrevious">
   <span>السعر السابق</span>
   {item.oldEnabled?<bdi dir="rtl"><PriceAmount value={item.oldMinPrice}/> د.ع</bdi>:<span>تلقائي</span>}
  </span>}
 </>;
}

export default function StructuredNotification({notice,data,expanded,onToggle}){
 const id=useId();
 const trade=data.type==='trade_prices_updated';
 const label=data.purchase?'المواد المستلمة':data.system?'أسعار المفرد للمنظومات':trade?'أسعار الجملة':'أسعار جملة الجملة';
 const channel=data.purchase?'purchase':data.system?'pricing system':trade?'pricing trade':'pricing wholesale';
 const icon=data.purchase?'package':data.system?'sun':'tag';
 return <article className={'structuredNotice '+channel+(notice.read_at?' read':'')} data-notification-id={notice.id}>
  <button type="button" className="structuredNoticeToggle" aria-expanded={expanded} aria-controls={id}
   aria-describedby={id+'-heading'} aria-label={(expanded?'إخفاء تفاصيل ':'عرض تفاصيل ')+label} onClick={onToggle}>
   <span className="structuredNoticeIcon"><AppIcon name={icon} size={20}/></span>
   <span className="structuredNoticeHeading" id={id+'-heading'}>
    <strong>{data.title}</strong>
    {data.warehouseName&&<span id={id+'-warehouse'} className="structuredNoticeWarehouse">
     <AppIcon name="warehouse" size={14}/><span>المخزن: <bdi>{data.warehouseName}</bdi></span>
    </span>}
    {data.purchase&&<span className="structuredNoticeBuyer">
     <AppIcon name="user" size={14}/><span>{data.buyerName?<>سجّل الشراء <bdi>{data.buyerName}</bdi></>:'اسم المشتري غير متاح'}</span>
    </span>}
    <span>{data.itemSummary}</span>
    {data.updatedByName&&<span className="structuredNoticeAuthor">أجرى التحديث <bdi>{data.updatedByName}</bdi></span>}
    <time dateTime={notice.created_at}>{new Date(notice.created_at).toLocaleString('ar-IQ',{timeZone:'Asia/Baghdad'})}</time>
   </span>
   <AppIcon className="structuredNoticeArrow" name="chevron" size={17}/>
  </button>
  {expanded&&<div id={id} className="structuredNoticeDetails" role="region" aria-label={'تفاصيل '+label}>
   {data.items===null?<p className="structuredNoticeUnavailable">تعذّر تحميل تفاصيل المواد. حدّث قائمة الإشعارات وأعد فتح الإشعار.</p>:
    !data.items.length?<p className="structuredNoticeUnavailable">لا توجد مواد في هذا الإشعار.</p>:<>
     <table className="structuredNoticeTable">
      <caption>{data.purchase?label+' · '+data.items.length+' فقرة':'الأسعار المعتمدة عند التحديث بالدينار العراقي'}</caption>
      <colgroup><col/><col className="structuredNoticeValueColumn"/></colgroup>
      <thead><tr><th scope="col">وصف المادة</th><th scope="col">{data.purchase?'العدد':data.system?'سعر المفرد':trade?'سعر الجملة':'سعر جملة الجملة'}</th></tr></thead>
      <tbody>{data.items.map((item,index)=><tr key={index} data-notification-item={index}>
       <td>
        <strong className="structuredNoticeMaterial" dir="auto">{item.name}</strong>
        <dl className="structuredNoticeIdentity">
         <div><dt>النوع</dt><dd dir="auto">{item.category||'غير محدد'}</dd></div>
         <div><dt>العلامة التجارية</dt><dd dir="auto">{item.brand||'غير محددة'}</dd></div>
        </dl>
       </td>
       <td className="structuredNoticeValue">
        {data.purchase?<bdi className="structuredNoticeQuantity">{item.qty===null?'—':notificationQuantity(item.qty)}</bdi>:<PriceInfo item={item}/>}
       </td>
      </tr>)}</tbody>
     </table>
     {!data.purchase&&<p className="structuredNoticeFootnote">
      {data.system?'يسري سعر المفرد على المنظومات الجديدة فقط.':'يسري سعر الجملة على مبيعات الجملة الجديدة فقط.'}
      {data.items.some(item=>item.enabled===false||item.oldEnabled===false)&&' عند التسعير التلقائي تُعتمد كلفة المادة وفق سعر الصرف وقت البيع.'}
     </p>}
    </>}
  </div>}
 </article>;
}
