import {salesRole,hasConflictingSalesRoles} from './sales-roles.mjs';

// Mirror solar_private.stock_price_permissions. The server also projects
// each price separately. A checkbox can narrow that projection, never widen it.
export function stockPricePermissions(profile){
 const none={cost:false,wholesale:false,retail:false};
 if(profile?.active!==true||['installer','warehouse'].includes(profile.user_type))return none;
 if(profile.is_admin===true)return {cost:true,wholesale:true,retail:true};
 const p=profile.permissions||{};
 const role=salesRole(profile);
 if(role){
  if(hasConflictingSalesRoles(profile))return none;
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
