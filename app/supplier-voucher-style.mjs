// Inline artwork stays sharp in the same-origin PDF renderer without fetching
// external images. These are the paths of the AZM Solar app icon.
export const voucherMark='<svg xmlns="http://www.w3.org/2000/svg" viewBox="48 50 452 412" aria-hidden="true">'+
 '<path fill="#0787e6" d="M60 232 146 93Q160 70 189 70H442L356 209Q342 232 313 232Z"/>'+
 '<path stroke="#fff" opacity=".34" stroke-width="4" d="m154 232 101-162m-6 162L350 70M110 151h278"/>'+
 '<path fill="#159551" d="M60 280 146 419Q160 442 189 442H442L356 303Q342 280 313 280Z"/>'+
 '<g transform="translate(409 256)"><circle r="43" fill="#ffb51b"/><path d="M0-61v-15M0 61v15M61 0h15M43-43l11-11M43 43l11 11" fill="none" stroke="#f5aa14" stroke-linecap="round" stroke-width="12"/></g></svg>';

export const supplierVoucherStyle = `
.supplierVoucherSheet{color:#133747;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.supplierVoucherSheet>.head{padding-bottom:15px;margin-bottom:0;border-bottom:3px solid #0d746d;gap:16px}
.supplierVoucherSheet .logo{background:white;width:64px;height:62px}
.supplierVoucherSheet .logo svg{width:100%;height:auto}
.supplierVoucherSheet .brand h1{font-size:25px;color:#133747;line-height:1.4}
.supplierVoucherSheet .brand p{color:#496473;font-size:16px;margin:0}
.supplierVoucherSheet .doc{max-width:none}
.supplierVoucherSheet .doc h2{font-size:30px;line-height:1.5;color:#10394a;border-inline-end:6px solid #dbad50;padding-inline-end:15px;margin:0}
.supplierVoucherSheet>.foot{margin-top:22px;padding-top:10px;border-color:#bdced4;color:#496473;font-size:13px}
.supplierVoucher{--sv-muted:#435e6d;--sv-line:#c7dadd;--sv-accent:#05675e;--sv-panel:#e5f5ef;--sv-band:#103e50;font-size:18px;line-height:1.55;overflow-wrap:anywhere}
.supplierVoucher.isCharge{--sv-accent:#75490e;--sv-panel:#fff5df;--sv-band:#68491c}
.supplierVoucher.isVoid{--sv-accent:#943d32;--sv-panel:#fff1ef;--sv-band:#633f40}
.supplierVoucher h3,.supplierVoucher p{margin:0}
.supplierVoucher :is(.svIdentity,.svPayment,.svBalances,.svContact,.svSignatures){break-inside:avoid}
.supplierVoucher .svIdentity{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:18px;align-items:center;padding:17px 1px}
.supplierVoucher .svParty,.supplierVoucher .svFact{display:grid;align-content:start;gap:3px;min-width:0}
.supplierVoucher .svParty>div{display:flex;align-items:center;gap:14px;color:var(--sv-muted)}
.supplierVoucher .svState{border-radius:7px;background:var(--sv-panel);color:var(--sv-accent);font-weight:700;padding:2px 12px;font-size:16px}
.supplierVoucher.isDraft .svState{color:#824315;background:#fff0d7}
.supplierVoucher .svParty>strong{font-size:32px;line-height:1.35}
.supplierVoucher .svFacts{display:flex;gap:12px 24px;flex-wrap:wrap;max-width:295px}
.supplierVoucher .svFact>span,.supplierVoucher .svTime{font-size:16px;color:var(--sv-muted);line-height:1.5}
.supplierVoucher .svTime{display:block;font-weight:400}
.supplierVoucher .svFact strong{font-size:21px;line-height:1.45}
.supplierVoucher .svNumber{font-size:24px;color:var(--sv-accent)}
.supplierVoucher .svStatus,.supplierVoucher .svMissing{margin:12px 0;padding:10px 16px;border-inline-start:5px solid var(--sv-accent);background:var(--sv-panel);color:var(--sv-accent);font-size:17px}
.supplierVoucher .svPayment{border:1px solid var(--sv-line);border-radius:16px;overflow:hidden}
.supplierVoucher .svPaid,.supplierVoucher .svConversion,.supplierVoucher .svRate,.supplierVoucher .svBalance,.supplierVoucher h3{
 display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:3px 14px;padding:13px 22px}
.supplierVoucher .svPaid{background:var(--sv-band);color:white;min-height:100px;padding-block:18px}
.supplierVoucher .svPaid>span{font-size:23px;font-weight:700}
.supplierVoucher .svPaid>strong{font-size:43px;line-height:1.4}
.supplierVoucher .svConversion{background:#f1f7f9;font-size:20px;font-weight:700}
.supplierVoucher .svConversion>strong{font-size:30px;line-height:1.4;color:var(--sv-accent)}
.supplierVoucher .svRate{font-size:17px;color:var(--sv-muted);padding-block:10px;border-top:1px solid var(--sv-line)}
.supplierVoucher .svMoney{display:inline-flex;gap:.25em;align-items:baseline;flex-wrap:wrap;max-width:100%;font-variant-numeric:tabular-nums}
.supplierVoucher .svMoney bdi{direction:ltr;unicode-bidi:isolate;min-width:0}
.supplierVoucher .svMoney small{font-size:.63em;font-weight:600;white-space:nowrap}
.supplierVoucher .svLong{font-size:.82em}
.supplierVoucher .svBalances{margin-top:21px}
.supplierVoucher h3{padding:0 0 9px;border-bottom:2px solid var(--sv-line);font-size:21px}
.supplierVoucher h3 small{font-size:16px;font-weight:400;color:var(--sv-muted)}
.supplierVoucher .svBalance{font-size:19px;padding-block:12px}
.supplierVoucher .svBalance>strong{font-size:25px;line-height:1.5}
.supplierVoucher .svClosing{background:var(--sv-panel);color:var(--sv-accent);border-radius:12px;border-inline-start:5px solid var(--sv-accent);display:grid;grid-template-columns:1fr auto;font-size:21px;font-weight:700}
.supplierVoucher .svClosing>strong{font-size:32px;grid-row:1/3;grid-column:2}
.supplierVoucher .svClosing small{font-size:17px;font-weight:400}
.supplierVoucher .svNotes{margin-top:15px;line-height:1.6}
.supplierVoucher .svNotes h3{font-size:18px;border:none;padding:0}
.supplierVoucher .svNotes p{white-space:pre-wrap;overflow-wrap:anywhere;font-size:17px}
.supplierVoucher .svExpenses{margin-top:10px}
.supplierVoucher .svExpenses .svFact{display:flex;align-items:baseline;justify-content:space-between;padding-inline:23px}
.supplierVoucher .svContact,.supplierVoucher .svSignatures{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px 46px;margin-top:21px;padding:15px 4px 0;border-top:1px solid var(--sv-line)}
.supplierVoucher .svContact .documentPhoneContact{flex-wrap:wrap;max-width:100%}
.supplierVoucher .svSignatures{margin-top:20px;padding-top:0;border:0}
.supplierVoucher .svSignatures span{border-bottom:1px dashed #90a6ae;padding-bottom:39px;color:var(--sv-muted);font-size:17px}
@media screen and (max-width:600px){
 .supplierVoucherSheet .logo{width:43px;height:43px}
 .supplierVoucherSheet .doc h2,.supplierVoucherSheet .brand h1{font-size:17px}
 .supplierVoucher .svIdentity,.supplierVoucher .svClosing{grid-template-columns:minmax(0,1fr);gap:9px}
 .supplierVoucher .svParty>strong,.supplierVoucher .svConversion>strong,.supplierVoucher .svClosing>strong{font-size:23px}
 .supplierVoucher .svClosing>strong{grid-column:1;grid-row:auto}
 .supplierVoucher .svPaid>strong{font-size:28px}
 .supplierVoucher .svContact{grid-template-columns:minmax(0,1fr)}
}
@media print and (monochrome){
 .supplierVoucher .svPaid{background:white;color:#111;border-bottom:2px solid #333}
 .supplierVoucher .svClosing{border:1px solid #444;color:#111}
}
`;
