import {documentFontCss} from './document-font.mjs';
import {iconSvg} from './ui-icons.mjs';
const warehousePreviewStyles=`
@media screen {
 .warehousePreview {background:#edf3f5;color:#153a48}
 .warehousePreview .pdfToolbar {background:#133f4b;color:white;border-bottom:3px solid #d6ab50}
 .warehousePreview .pdfToolbar h1 {display:flex;align-items:center;gap:10px;font-size:clamp(17px,2.4vw,24px)}
 .warehousePreview .pdfToolbar h1 svg {color:#8bdfcc;width:23px;height:23px;flex:none}
 .warehousePreview .pdfBrand {color:#d2e4e7}
 .warehousePreview .pdfBrand svg {color:#f3cf78}
 .warehousePreview .pdfSide {border-color:#ccdce0;box-shadow:0 2px 12px #173a4810}
 .warehousePreview .pdfSide button {min-height:46px;font-size:13px}
 .warehousePreview #pdfShare {background:#006d60;color:white;border-color:#006d60}
 .warehousePreview #pdfDownload {background:#e4f1fb;color:#175478;border-color:#b9d3e6}
 .warehousePreview #pdfPrint {background:#faf0da;color:#67440b;border-color:#e3d0a7}
 .warehousePreview .pdfPages {background:#dfe9ed;padding:16px}
 .warehousePreview .pdfPage img {box-shadow:0 2px 9px #14374b22}
}
@media screen and (max-width:700px) {
 .warehousePreview .pdfToolbar {padding:10px 14px}
 .warehousePreview .pdfLayout {padding:8px;gap:8px}
 .warehousePreview .pdfSide {padding:9px;background:white;border:1px solid #ccdce0;border-radius:12px}
 .warehousePreview .pdfSideActions {gap:6px}
 .warehousePreview .pdfSideInfo select {min-height:32px}
 .warehousePreview .pdfPages {padding:5px;border-radius:6px}
}
`;
export function previewMarkup(origin,variant){
 const warehouse=variant==='warehouse';
 return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>معاينة PDF</title><style data-document-font>${documentFontCss(origin)}</style><style>
*{box-sizing:border-box}body{margin:0;background:#f3f6f8;color:#193747;font-family:Solar Naskh,Tahoma,serif}.pdfToolbar{display:flex;align-items:center;justify-content:space-between;gap:14px;background:#fff;padding:17px 28px;border-bottom:1px solid #e2eaf0}.pdfToolbar h1{font-size:22px;margin:0}.pdfBrand{display:flex;align-items:center;gap:8px;font-size:12px;color:#365e70}.pdfBrand svg{color:#bf9a4c}.pdfLayout{display:grid;grid-template-columns:minmax(0,1fr) 235px;gap:20px;max-width:1300px;margin:auto;padding:26px}.pdfSide{background:#fff;border:1px solid #e0e8ee;border-radius:13px;padding:21px;height:fit-content}.pdfSide h2{font-size:14px;margin:0 0 16px}.pdfSide button{width:100%;margin-bottom:10px;font:700 11px Solar Naskh,Tahoma,serif;min-height:39px;padding:10px 12px;border:1px solid #dce7ee;border-radius:8px;background:#fff;color:#365e70;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:8px}.pdfSide button:disabled{opacity:.45;cursor:wait}.pdfSide #pdfDownload{background:#078a78;color:white;border-color:#078a78}.pdfSide button:focus-visible{outline:2px solid #58bca9;outline-offset:3px}.pdfSide button svg{width:16px;height:16px}.pdfSideInfo{margin-top:14px;border-top:1px solid #e7eef2;padding-top:15px}.pdfSideInfo>div{display:flex;justify-content:space-between;gap:12px;font-size:10px;color:#8ba4b2;margin:11px 0}.pdfSideInfo select{font:11px Solar Naskh,Tahoma,serif;border:1px solid #dce7ee;border-radius:6px;color:#416d80;background:#f9fbfd;padding:3px 7px}.pdfPages{background:#e9eef2;border-radius:14px;padding:24px;min-width:0;overflow:auto}.pdfPage{width:794px;max-width:100%;margin:0 auto 20px}.pdfPage img{display:block;width:100%;height:auto;background:#fff;border-radius:2px;box-shadow:0 3px 20px #19374705}.pdfPage figcaption{font-size:10px;text-align:center;padding:10px;color:#8da4b3}.pdfStatus{text-align:center;padding:23px;font-size:12px;color:#7895a6}#pdfNotice{background:#eef8f2;color:#4c8c72;border:1px solid #d5e9dd;border-radius:8px;padding:12px;font-size:11px;line-height:1.9}.pdfHint{font-size:9px;color:#8da79c;line-height:1.9;background:#f5faf7;border:1px solid #e0eee5;border-radius:7px;padding:11px;margin-top:16px}
@media(max-width:700px){.pdfToolbar{padding:15px 16px}.pdfToolbar h1{font-size:20px}.pdfBrand{font-size:0}.pdfBrand svg{width:23px;height:23px}.pdfLayout{display:flex;flex-direction:column;padding:15px;gap:14px}.pdfSide{order:-1;border:0;background:transparent;padding:0;border-radius:0}.pdfSide>h2,.pdfHint{display:none}.pdfSideActions{display:grid;grid-template-columns:1fr 1fr;gap:8px}.pdfSide button{font-size:10px;min-height:37px;padding:9px 10px;margin:0}.pdfSideInfo{border:0;margin:7px 0 0;padding:0;display:flex;align-items:center;justify-content:space-between}.pdfSideInfo>div{font-size:9px;margin:4px 0;gap:9px}.pdfPages{padding:12px;border-radius:10px}.pdfPage{margin:0 auto 6px}.pdfPage figcaption{font-size:9px}}
.pdfSide button{min-height:44px;font-size:12px}.pdfSideInfo>div,.pdfSideInfo select{font-size:12px;color:#435b69}.pdfPage figcaption,.pdfStatus,.pdfHint{font-size:12px;color:#435b69}#pdfNotice{font-size:12px;color:#28664b}@media(max-width:700px){.pdfSide button{min-height:44px;font-size:12px}.pdfSideInfo>div{font-size:11px}.pdfPage figcaption{font-size:11px}}
@page{size:A4 portrait;margin:0}@media print{body{background:white}.pdfToolbar,.pdfSide,.pdfStatus,#pdfNotice,.pdfPage figcaption{display:none}.pdfLayout{display:block;max-width:none;margin:0;padding:0}.pdfPages{padding:0;background:#fff;overflow:visible}.pdfPage{margin:0;width:210mm!important;max-width:none!important;height:297mm;break-after:page;page-break-after:always}.pdfPage:last-child{break-after:auto;page-break-after:auto}.pdfPage img{width:210mm;height:297mm;box-shadow:none}}
${warehouse?warehousePreviewStyles:''}
</style></head><body${warehouse?' class="warehousePreview"':''}><header class="pdfToolbar"><h1>${warehouse?iconSvg('warehouse'):''}<span id="pdfTitle">معاينة PDF</span></h1><span class="pdfBrand">${iconSvg('sun')} عبدالرحمن سولار</span></header><div class="pdfLayout"><main class="pdfPages" aria-label="صفحات PDF"><div class="pdfStatus" role="status">جاري تجهيز صفحات PDF…</div></main><aside class="pdfSide"><h2>إجراءات المستند</h2><div class="pdfSideActions"><button id="pdfDownload" disabled>${iconSvg('download')} حفظ PDF</button><button id="pdfShare" disabled>${iconSvg('share')} ${warehouse?'مشاركة وإرسال':'مشاركة'}</button><button id="pdfPrint" disabled>${iconSvg(warehouse?'printer':'document')} طباعة</button><button id="pdfClose">${iconSvg('arrow')} ${warehouse?'رجوع للتجهيز':'رجوع للتطبيق'}</button></div><div class="pdfSideInfo"><div><span>عدد الصفحات</span><span id="pdfCount">—</span></div><div><label for="pdfZoom">التكبير</label><select id="pdfZoom"><option value="1">${warehouse?'ملاءمة العرض':'100%'}</option><option value=".75">75%</option><option value="1.25">125%</option><option value="1.5">150%</option>${warehouse?'<option value="2">200%</option><option value="3">300%</option>':''}</select></div></div><p class="pdfHint">يمكنك حفظ المستند أو مشاركته بعد مراجعة المعاينة.</p><p id="pdfNotice" role="status" hidden></p></aside></div></body></html>`;}
