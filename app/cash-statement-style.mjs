export const cashStatementStyle=`
.cashStatementHeading{background:#edf7f5;border:1px solid #b1d4d0;border-inline-start:5px solid #0b786d;border-radius:7px;text-align:center;padding:11px;color:#103c43}
.cashStatementHeading h2{margin:0 0 5px;font-size:19px}.cashStatementHeading p{margin:4px 0;font-weight:700;font-size:13px}.cashStatementHeading small{font-size:11px;color:#335664}
.cashStatementTable{margin:13px 0 16px!important;width:100%;border-collapse:collapse;table-layout:fixed;font-size:11px}
.cashStatementTable th,.cashStatementTable td{border:1px solid #b9cfd4!important;padding:6px 5px!important;line-height:1.55;overflow-wrap:anywhere;vertical-align:top}
.cashStatementTable th{background:#e6f1f2!important;color:#17364b!important;font-weight:700!important}
.cashStatementTable .cashStatementGroup{background:#124658!important;color:#fff!important;font-size:14px;text-align:right;padding:7px 11px!important}
.cashStatementTable td,.cashStatementTable td div,.cashStatementTable td strong,.cashStatementTable td bdi{color:#17364b!important}
.cashStatementTable tr:nth-child(even) td{background:#f7fafa}
.cashStatementTable .cashStatementIn,.cashStatementTable .cashStatementIn bdi{color:#08785a!important;font-weight:700!important}
.cashStatementTable .cashStatementOut,.cashStatementTable .cashStatementOut bdi{color:#b42326!important;font-weight:700!important}
.cashStatementTable .cashStatementBalance{font-weight:700;background:#edf5f3}
.cashStatementTable .cashStatementOpening td{background:#eaf3fc!important;font-weight:700!important}
.cashStatementTable .cashStatementClosing td{background:#e2f4ec!important;font-weight:700!important}
.cashStatementTable .cashStatementReset td{background:#fff1c7!important;border-block:2px solid #c98b0b!important;color:#744705!important;font-weight:700!important}
.cashStatementSummaries{display:grid;gap:10px;margin-top:14px}.cashStatementSummary{border:1px solid #9eb5c4;border-radius:7px;overflow:hidden;break-inside:avoid}.cashStatementSummary h3{margin:0;padding:6px 10px;background:#e7f4f2;color:#0a6059;font-size:13px;font-weight:800}.cashStatementSummary>div{display:grid;grid-template-columns:repeat(4,minmax(0,1fr))}.cashStatementSummary>div>div{display:grid;gap:5px;padding:9px 8px;border-inline-start:1px solid #dae4eb;min-width:0}.cashStatementSummary>div>div:first-child{border-inline-start:0}.cashStatementSummary span{font-size:11px;color:#3b5364}.cashStatementSummary strong{font-size:14px;line-height:1.7;color:#163c50;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}.cashStatementSummary .closing{background:#e9f6ef}.cashStatementSummary .closing strong{color:#08634f}.cashStatementSummary .negative{color:#ac282e!important}.cashStatementSummary small{font-size:10px;white-space:nowrap}.cashStatementEquation{font-size:11px;color:#3e5a6b;line-height:1.8;background:#f3f7fa;border:1px solid #dbe5eb;border-radius:6px;padding:8px 10px}.cashStatementTable bdi{direction:ltr;unicode-bidi:isolate;font-variant-numeric:tabular-nums;white-space:nowrap}.cashStatementTable .cashStatementLongNumber{font-size:9px}.cashStatementTable td:nth-child(2){text-align:start}.cashStatementTable td>strong{display:block;margin-bottom:4px}.cashStatementTable .cashStatementClosing td{border-top:2px solid #15826b!important}.cashStatementTable .cashStatementClosing td:last-child{font-size:13px}.cashStatementNotes{white-space:pre-wrap}.cashStatementFootnote{color:#365469;line-height:1.7;font-size:11px}
.cashStatementSummary[data-currency="USD"] h3{background:#e7f0fb;color:#154c89}
.cashStatementSummary[data-currency="USD"] .closing{background:#eef4fe}
.cashStatementSummary[data-currency="USD"] .closing strong{color:#194976}
.cashStatementSummary .csPrintLine{padding:7px 10px;margin:0;font-size:11px;border-top:1px solid #d3e5e9;background:#f6fafb;color:#194e5a}
.csPrintLine bdi{font-weight:700;direction:ltr}
.cashStatementTable .csPrintedTime{font-size:10px!important;direction:ltr}
.cashStatementTable td.cashStatementNotes{font-size:10px;overflow-wrap:anywhere}
.cashStatementTable td .cashStatementLongNumber{font-size:9px!important;white-space:normal;overflow-wrap:anywhere}
.cashStatementTable .cashStatementClosing td:last-child{font-size:11px}
.cashStatementTable tr{break-inside:avoid}
`;
