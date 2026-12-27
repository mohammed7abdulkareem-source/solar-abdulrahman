// Only loaded with the replacement workspace and passed to the PDF renderer.
export const paperStyle=`
.sheet.replacementSheet{color:#143647;-webkit-print-color-adjust:exact;print-color-adjust:exact;font-variant-numeric:tabular-nums}
.sheet.replacementSheet .head{border-bottom:3px solid #096b60;gap:20px;margin-bottom:16px;padding-bottom:12px}
.sheet.replacementSheet .logo{background:white;width:60px;height:54px}
.sheet.replacementSheet .logo svg{width:100%;height:auto}
.sheet.replacementSheet .brand h1{font-size:23px;line-height:1.45;color:#123847}
.sheet.replacementSheet .doc{max-width:82mm}
.sheet.replacementSheet .doc h2{font-size:21px;color:#123847}
.sheet.replacementSheet .doc small,.sheet.replacementSheet .brand p{color:#3d5f6b;font-size:12px}
.replacementPaper{font-size:14px;line-height:1.62;overflow-wrap:anywhere}
.replacementPaper .paperFacts{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:12px 0}
.replacementPaper .paperFacts>div{padding:8px 14px;min-width:0;background:#f0f6f8;border:1px solid #cfdee4;border-radius:8px;display:grid;align-content:center;gap:2px}
.replacementPaper .paperFacts span{color:#385864;font-size:12px}
.replacementPaper .paperFacts strong{font-weight:700;color:#123847;font-size:16px}
.replacementPaper .paperHighlight,.replacementPaper .paperReason{padding:10px 14px;display:flex;align-items:center;justify-content:space-between;gap:24px;background:#e7f5ef;color:#095947;border-right:4px solid #087360;margin:12px 0;border-radius:6px;font-size:14px}
.replacementPaper .paperHighlight strong{font-size:18px}
.replacementPaper .paperHighlight small{display:block;color:#33584f}
.replacementPaper .paperReason{display:block;color:#163747;background:#f9fbfc;border-right-color:#708b9a}
.replacementPaper .paperReason b{margin-left:10px}
.sheet .replacementPaper table{border:1px solid #cbdae0!important;margin:14px 0;border-collapse:collapse}
.sheet .replacementPaper th,.sheet .replacementPaper td{padding:9px 8px!important;text-align:right;line-height:1.55;font-size:13px;vertical-align:middle}
.sheet .replacementPaper th{color:#143647!important;background:#e3eff3!important;border-color:#bdd2d9!important;font-weight:700!important}
.sheet .replacementPaper td{color:#183b47!important;border-color:#d4dfe5!important}
.sheet .replacementPaper tr:nth-child(even) td{background:#f8fafb!important}
.sheet .replacementPaper .paperItems th:first-child{width:6%}
.sheet .replacementPaper .paperItems th:nth-child(4){width:12%}
.sheet .replacementPaper .paperItems th:nth-child(5){width:30%}
.sheet .replacementPaper .paperItems td:nth-child(4){font-size:16px;font-weight:700}
.sheet .replacementPaper .paperItems td:nth-child(2){color:#174b73!important;background:#f0f6fb!important}
.sheet .replacementPaper .paperItems td:nth-child(3){color:#075e53!important;background:#eaf8f2!important}
.sheet .replacementPaper .paperItems td{overflow-wrap:anywhere}
.sheet .replacementPaper .paperItems tr{break-inside:avoid}
.sheet .replacementPaper td small,.sheet .replacementPaper .paperEventNote{color:#3c5a6a!important;font-size:12px}
.sheet .replacementPaper .paperEventNote{padding:5px 10px!important;border-bottom:2px solid #bfcfd8!important}
.sheet .replacementPaper .paperEvents th:nth-child(4){width:9%}
.sheet .replacementPaper .paperEvents th:nth-child(3){width:26%}
.sheet .replacementPaper .paperEvents td{font-size:12px}
.sheet .replacementPaper caption{font-weight:700;font-size:15px;color:#164757;text-align:right;padding:7px 0}
.sheet .replacementPaper .paperSummary th:first-child{width:60%}
.sheet .replacementPaper .paperSummary td,.sheet .replacementPaper .paperSummary th{padding:6px 9px!important}
.replacementPaper .paperSign{display:flex;justify-content:space-around;gap:48px;margin:24px 0}
.replacementPaper .paperSign>div{width:35%;text-align:center;padding-bottom:32px;border-bottom:1px dotted #60808b;color:#365467}
.sheet.replacementSheet .total{background:#0c4651;color:#fff;padding:12px 15px;font-size:15px}
.sheet.replacementSheet .total b{color:inherit;font-size:17px}
@media print{.sheet .replacementPaper tr,.sheet .replacementPaper .paperHighlight,.sheet .replacementPaper .paperSign,.sheet .replacementPaper .paperFacts>div{break-inside:avoid}}
`;
