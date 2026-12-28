'use client';
import AppIcon from './app-icons';
import {notificationPreview} from './notification-details.mjs';
import {releaseNotice} from './release-notice.mjs';

function noticeIcon(n){
 const event=n.event||'';
 if(event.startsWith('replacement_'))return 'replacements';
 if(event.startsWith('profit_'))return 'chart';
 if(event.startsWith('stock_transfer_')||n.stock_transfer_id)return 'truck';
 if(n.inbound_receipt_id||event.startsWith('warehouse_')||event==='purchase_received')return 'warehouse';
 if(n.transfer_id||event.startsWith('cash_'))return 'wallet';
 if(n.delete_request_id||event==='invoice_deleted')return 'trash';
 if(event==='wholesale_prices_updated'||event==='trade_prices_updated')return 'tag';
 if(event==='system_prices_updated')return 'sun';
 if(n.job_id)return 'tools';
 return event==='admin_message'?'building':'info';
}

export function NoticeIcon({notice,release}){
 const icon=release?'refresh':noticeIcon(notice);
 return <span className={'noticeGlyph '+icon}><AppIcon name={icon} size={19}/></span>;
}

export function NoticeToast({notice,onOpen,onClose}){
 const {title,body}=notificationPreview(notice);
 const release=releaseNotice(notice);
 return <aside className={'notificationToast noticeBanner'+(release?' noticeReleaseToast':'')} role="status" dir="rtl">
  <button type="button" className="noticeBannerBody" onClick={onOpen}>
   <NoticeIcon notice={notice} release={release}/>
   <span><b>{title}</b><span>{release?'عرض تفاصيل التحديث':body}</span></span>
  </button>
  <button type="button" className="noticeIconButton" aria-label="إخفاء التنبيه" onClick={onClose}><AppIcon name="close" size={18}/></button>
 </aside>;
}
