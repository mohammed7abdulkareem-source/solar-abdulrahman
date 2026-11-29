import AppIcon from './app-icons';
import {isAdministrator,isWarehouse} from './access-utils.mjs';
import {usesPersonalSalePrices} from './inventory-valuation.mjs';
import {materialQuantity} from './material-quantity.mjs';
import {stockUnitPrice} from './inventory-balance-report.mjs';

export const noAvailableMaterials='لا توجد مواد متاحة تطابق بحثك في المخازن المسموحة لك. جرّب اسماً أو كوداً آخر.';

function Price({label,value,precise=true}) {
  return <span><small>{label}</small><b><bdi>{stockUnitPrice(value,precise)}</bdi> د.ع</b></span>;
}

export default function MaterialSearchResult({row,profile}) {
  const warehouses = Array.isArray(row.warehouses) ? row.warehouses : [];
  const personal = usesPersonalSalePrices(profile) || row.personalPriceBasis === true;
  const cost = !personal && Object.hasOwn(row,'cost') && row.cost != null;
  const salePrice = isAdministrator(profile) && Object.hasOwn(row,'salePrice') && row.salePrice != null;
  const materialPrice = Object.hasOwn(row,'materialPrice') && row.materialPrice != null;
  const showPrices = !isWarehouse(profile) && (cost || materialPrice || salePrice);
  const attributes = [row.model && row.model !== row.name && row.model, row.brand, row.category].filter(Boolean);
  return <details className="quickSearchProduct materialSearchResult">
    <summary>
      <span className="quickSearchProductName"><b dir="auto">{row.name}</b>
        <small>{row.code && <span>كود <bdi>{row.code}</bdi></span>}
          {attributes.map((item,index)=><span key={index} dir="auto">{item}</span>)}</small>
      </span>
      <span className="quickSearchStock"><small>المتوفر</small><strong><bdi>{materialQuantity(row.qty)}</bdi></strong></span>
      <AppIcon name="chevron" size={16}/>
      {showPrices && <span className="quickSearchPrices">
        {cost && <Price label="كلفة الوحدة" value={row.cost} precise={salePrice}/>}
        {salePrice && <Price label="سعر البيع" value={row.salePrice}/>}
        {materialPrice && <Price label="سعر المادة المعتمد" value={row.materialPrice}/>}
      </span>}
    </summary>
    <div className="quickSearchProductDetail">
      {row.reserved != null && row.bookQty != null && <p className="materialSearchBooked">الرصيد مع المحجوز <bdi>{materialQuantity(row.bookQty)}</bdi> · محجوز للنقل <bdi>{materialQuantity(row.reserved)}</bdi></p>}
      {warehouses.length ? warehouses.map(warehouse=><div key={warehouse.id}>
        <span>{warehouse.name}{warehouse.active===false && <small> · متوقف</small>}</span>
        <b><bdi>{materialQuantity(warehouse.qty)}</bdi> متاح
          {Number(warehouse.reserved)>0 && <small> · <bdi>{materialQuantity(warehouse.reserved)}</bdi> محجوز للنقل</small>}</b>
      </div>) : <p>لا تتوفر تفاصيل المخازن ذات الرصيد المتاح لهذه المادة.</p>}
    </div>
  </details>;
}
