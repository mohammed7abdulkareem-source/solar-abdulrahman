'use client';
import {sharePdf} from './pdf-share.mjs';
import {previewPdf,savePdf} from './pdf-preview.mjs';

export const fmt=n=>n===''?'':Number(n||0).toLocaleString('en-US',{maximumFractionDigits:2});
export const rawMoney=value=>String(value??'').replace(/,/g,'').trim();
export const moneyValue=value=>rawMoney(value)===''?'':fmt(rawMoney(value));
export const openA4=html=>previewPdf(html);
export const saveA4=(html,name)=>savePdf(html,name);
export const shareA4=async(title,text,html)=>{if(!html)return alert('تعذر تجهيز المستند');try{const result=await sharePdf(title,html);if(result==='downloaded')alert('تم تنزيل المستند PDF. افتح الملف واختر مشاركة ثم واتساب.')}catch(e){console.error('PDF share',e);alert('تعذر تجهيز PDF. جرّب زر «حفظ PDF» ثم شارك الملف المحفوظ.')}};
