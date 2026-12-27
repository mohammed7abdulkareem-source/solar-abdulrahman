// UI-only fixtures. No real API session or real account identifiers.
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import CustomerDirectory from '../app/customer-directory.jsx';
import ProfitWorkspace from '../app/profit-workspace.jsx';
import ReplacementWorkspace from '../app/replacement-workspace.jsx';
import {directoryFailure} from '../app/customer-directory.mjs';
import {dateKey} from '../app/supplier-utils.mjs';
import '../app/display-preference.css';
import '../app/dashboard-home.css';
const admin={id:'test-office',active:true,is_admin:true,user_type:'admin_staff',username:'demo',display_name:'إدارة التجربة',permissions:{}};
const keeper={...admin,id:'test-store',is_admin:false,user_type:'warehouse'};
const staff={...admin,id:'demo-owner',is_admin:false,permissions:{profit:true,sale:true,system:true}};
const user='المستخدم التجريبي للفرع الرئيسي';
const customer='عميل اختبار منظومات الطاقة الشمسية';
const when=new Date().toISOString();
const itemA={id:2,name:'BATTERY 16.0KWH 51.2V',code:'0027',brand:'Solar Cells',qty:4};
const itemB={id:3,name:'BATTERY 20.0KWH',code:'0085',brand:'Storage',qty:4};
const itemC={id:4,name:'INVERTER 12KW/3PHASE',code:'0069',brand:'AC',qty:8};
const warranty={duration:5,unit:'years',through:'2031-12-27'};
const sale={invoiceId:88,receiptNo:201,kind:'sale',date:when,customer,warehouseId:7,canAdjust:true,
 batteries:[{original:itemA,remaining:2,sold:2,coverage:warranty},{original:itemB,remaining:1,sold:1}]};
const record={...sale,id:81,revision:4,qty:3,returned:1,status:'awaiting',reason:'توقّف التشغيل',requestedBy:user,requestedAt:when,
 dispatchedAt:when,dispatchedBy:'مسؤول المخزن',warehouse:'المخزن الرئيسي',handler:'warehouse',canHandle:true,canCancel:false,
 lines:[{id:81,qty:2,returned:1,original:itemA,substitute:itemC,coverage:warranty},{id:82,qty:1,returned:0,original:itemB,substitute:itemC}],
 returns:[{id:2,lineId:81,at:when,by:'مسؤول المخزن',qty:1,product:itemA.name}]};
const warehouse={id:7,name:record.warehouse,active:true,handler:'warehouse'};
const accounts=Array.from({length:27},(_,n)=>({id:n+1,name:n===0?customer:'حساب اختبار '+(n+1),phone:'07700000'+String(n).padStart(3,'0'),
 balance:[123456789.6,-500000,0][n%3],ownerId:admin.id,ownerName:user,customerType:n%2?'system':'wholesale'}));
function Customers(){
 const [filters,setFilters]=useState({}),[error,setError]=useState(true);
 return <CustomerDirectory isAdmin filters={filters} setFilters={setFilters} records={error?[]:accounts} directoryError={error?directoryFailure({code:'57014'}):''}
   refresh={()=>setError(false)} showAccount={id=>{window.testCustomer=id;}}/>;
}
function report(payload){
 const rows=['sale','system'].filter(k=>payload.type==='all'||payload.type===k).map(kind=>{
  const n=kind==='sale'?1:2;
  const items=[{...itemA,id:'2',qty:1,actual:50000000,basis:60000000,sales:n===1?70000000:null},
    {...itemB,id:'3',qty:1,actual:7000000,basis:8000000,sales:n===1?9000000:null}];
  return {key:'tx:'+n,kind,receiptNo:350+n,date:when,ownerId:'demo-owner',ownerName:user,label:customer,
   value:20000000,available:20000000,settled:0,beneficiaryProfit:9000000,deleted:false,
   receipt:{party:customer,partyId:'14',sales:79000000,materials:57000000,expenses:2000000,installation:0,expensesOnCustomer:false,
    ...(payload.includeItems?{items}:{})}};
 });
 const earned=rows.length*20000000;
 if(payload.ownerId===staff.id){
  return {type:payload.type,from:payload.from||null,to:payload.to||dateKey(new Date()),ownerId:staff.id,currency:'IQD',asOf:when,
   rows:rows.map(({beneficiaryProfit,receipt,...r})=>({...r,cycleBucket:'earned',...(payload.includeReceipts?{receipt:{party:receipt.party}}:{})})),
   cycle:{kind:'beginning',at:null,earned,adjustments:0,carried:0,available:earned},
   remaining:earned,period:{earned,adjustments:0,available:earned,settled:0}};
 }
 return {type:payload.type,from:payload.from||null,to:payload.to||dateKey(new Date()),ownerId:payload.ownerId,currency:'IQD',asOf:when,
  receiptIndex:1,rows,remaining:135678987.11,period:{earned,adjustments:0,available:earned,settled:0},
  dashboard:{lifetime:{earned:136678987.11,adjustments:0,employee:300000,supplier:400000,withdrawn:300000},
   events:[{ownerId:'demo-owner',ownerName:user,kind:'settlement',employee:300000,supplier:400000,withdrawn:0,approved:800000,date:when}]}};
}

window.testCalls=[];
window.mockSolarRpc=(name,{action,payload})=>{
 window.testCalls.push({name,action,payload});
 if(name==='solar_profit_workspace'&&action==='balance')return report(payload);
 if(name==='solar_replacements'){
  const common={viewer:window.testViewer,channels:['sale','system'],warehouses:[warehouse]};
  if(action==='list')return {...common,rows:[record],pending:0,pendingQty:0,awaiting:1,waitingQty:2,count:1};
  if(action==='sales')return {...common,rows:[sale],count:1};
  if(action==='stock')return {rows:[itemA,itemB,itemC]};
  if(action==='receive'||action==='create')return {id:record.id,qty:3,status:'awaiting',returned:2,revision:6};
 }
 throw Error('Unexpected fixture request '+name+' '+action);
};
const root=createRoot(document.getElementById('app'));
const a4=(title,body)=>'<h1>'+title+'</h1>'+body;
window.showDemo=key=>{
 const profile=key==='keeper'?keeper:key==='personal'?staff:admin;
 window.testViewer=profile.id;
 root.render(<div key={key} className="appFrame clarityFrame smoothFrame generalDesignTheme">
  <div className="appContent">
   <header className="premiumTopbar"><a className="premiumMobileBrand"><div><b>عبدالرحمن سولار</b><small>التقارير والأرباح</small></div></a>
    <div className="premiumTopTools"><button className="notificationBell">١</button><button className="workspaceAccountButton"><span>م</span></button></div>
   </header>
   <main>
   {key==='customers'?<Customers/>:['personal','profit'].includes(key)?<ProfitWorkspace profile={profile} tx={[]} a4={a4} onChanged={()=>{}}/>:
    <ReplacementWorkspace profile={profile} a4={a4} target={key==='keeper'?{id:81}:undefined}/>}
   </main>
  </div>
 </div>);
};
