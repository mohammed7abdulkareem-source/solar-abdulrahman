// Fictional book balances for both unit and isolated browser tests.
export function exampleCapital(){
 const asOf='2026-12-26T22:44:00Z';
 return {
  currency:'IQD',scope:'company',asOf,assets:1428650.48,liabilities:1630000.25,net:-201349.77,
  stock:{value:700400.38,rows:[
   {id:1,name:'بطارية تجريبية',brand:'TEST & CO',code:'A123',category:'بطاريات',cost:100000.125,qty:2,reservedQty:1,bookQty:3},
   {id:2,name:'محولة تجريبية',brand:'TEST',code:'X20',category:'محولات',cost:200000,qty:2,bookQty:2},
   {id:3,name:'سلك تجريبي',code:'B60',cost:10000,qty:.04,bookQty:.04},
   {id:4,name:'صنف بلا رصيد',cost:700000,qty:0,bookQty:0}
  ]},
  cash:{iqd:230000.10,usd:125.50,usdBook:188250,allocations:[
   {kind:'owner',ownerId:'a',ownerName:'قاصة الفرع الأول',iqd:200000,usd:0,usdBook:0},
   {kind:'owner',ownerId:'b',ownerName:'قاصة الفرع الثاني',iqd:-20000,usd:125.50,usdBook:188250},
   {kind:'transit',ownerId:null,iqd:50000.10,usd:0,usdBook:0}
  ],pendingHandovers:[
   {id:5,createdAt:asOf,amount:50000.10,currency:'IQD',senderId:'a',recipientId:'b',senderName:'قاصة الفرع الأول',recipientName:'قاصة الفرع الثاني'}
  ]},
  customers:{receivable:200000,advances:30000,rows:[
   {id:1,name:'عميل الشرق',phone:'0700 000 0001',balance:75000},
   {id:2,name:'عميل الأمل',phone:'0700 000 0002',balance:125000},
   {id:3,name:'عميل دائن',phone:'0700 000 0003',balance:-30000}
  ]},
  suppliers:{payable:1600000.25,prepayments:110000,rows:[
   {name:'مورد خارجي',currency:'USD',amount:1000,balance:1500000.25},
   {name:'مورد محلي',currency:'IQD',amount:100000,balance:100000},
   {name:'مورد السلفة',currency:'IQD',amount:-110000,balance:-110000}
  ]}
 };
}
