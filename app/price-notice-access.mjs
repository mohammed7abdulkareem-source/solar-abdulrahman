import {canOpenPage,isEngineer,isWarehouse} from './access-utils.mjs';
import {assignedWholesaleList,priceListLabels} from './price-lists.mjs';
import {isPriceViewer} from './sales-roles.mjs';
import {stockPricePermissions} from './stock-price-permissions.mjs';

// Mirrors material_notice_recipient_allowed. A fixed stock view overrides
// sale defaults, while a custom account can also have stock-only rights.
export function priceNoticeChannels(profile){
 if(!profile?.active)return [];
 if(canOpenPage(profile,'wholesalePricing'))return Object.keys(priceListLabels);
 const rights=stockPricePermissions(profile),p=profile.permissions||{};
 const scoped=p.stockViewConfigured===true||isPriceViewer(profile)||isEngineer(profile)||isWarehouse(profile);
 const stock=canOpenPage(profile,'stock');
 const wholesale=scoped?rights.wholesale||rights.trade:canOpenPage(profile,'sale')||stock&&p.stockWholesalePrice===true;
 const retail=scoped?rights.retail:canOpenPage(profile,'system')||stock&&p.stockRetailPrice===true;
 return [...(wholesale?[assignedWholesaleList(p)]:[]),...(retail?['system']:[])];
}
