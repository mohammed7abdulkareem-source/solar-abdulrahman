import {salesRole,hasConflictingSalesRoles} from './sales-roles.mjs';

// Mirror solar_private.stock_price_permissions. The server also projects
// each price separately. A checkbox can narrow that projection, never widen it.
export function stockPricePermissions(profile){
 const base=stockChannels(profile);
 if(!base.wholesale)return base;
 if(profile.is_admin===true&&!['warehouse','installer'].includes(profile.user_type))return {...base,trade:true};
 return profile.permissions?.tradeWholesale===true?{...base,wholesale:false,trade:true}:base;
}

function stockChannels(profile){
 const none={cost:false,wholesale:false,retail:false};
 if(profile?.active!==true)return none;
 const p=profile.permissions||{};
 const configured={cost:false,wholesale:p.stockWholesalePrice===true,retail:p.stockRetailPrice===true};
 if(['installer','warehouse'].includes(profile.user_type)){
  if(profile.user_type==='installer'&&p.stock!==true)return none;
  return p.stockViewConfigured===true?configured:none;
 }
 if(profile.is_admin===true)return {cost:true,wholesale:true,retail:true};
 const role=salesRole(profile);
 if(role){
  if(hasConflictingSalesRoles(profile))return none;
  if(p.stockViewConfigured===true&&['wholesaleRep','retailRep','salesOffice'].includes(role))return configured;
  return {cost:false,
   wholesale:role==='wholesaleRep'||role==='wholesaleViewer'||role==='salesOffice',
   retail:role==='retailRep'||role==='retailViewer'||role==='salesOffice'};
 }
 const personal=p.profitUsesWholesalePrice===true;
 if(['stockCost','stockWholesalePrice','stockRetailPrice'].some(key=>Object.hasOwn(p,key))){
  return {cost:!personal&&p.stockCost===true,wholesale:p.stockWholesalePrice===true,retail:p.stockRetailPrice===true};
 }
 // Existing accounts keep their cost basis. A legacy user without the stock
 // page can still search for materials for the invoice they can issue.
 const stock=p.stock===true,sale=p.sale===true,system=p.system===true;
 const cost=!personal&&(stock||p.purchase===true);
 return {cost,wholesale:stock?personal&&(sale||!system):!cost&&sale,retail:!cost&&system};
}
