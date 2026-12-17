import AppIcon from './app-icons';
import {stockPricePermissions} from './stock-price-permissions.mjs';
import {balancePriceOptions} from './inventory-balance-prices.mjs';
import {materialQuantity} from './material-quantity.mjs';
import {stockUnitPrice} from './inventory-balance-report.mjs';

export const noAvailableMaterials='لا توجد مواد متاحة تطابق بحثك في المخازن المسموحة لك. جرّب اسماً أو كوداً آخر.';

export default function MaterialSearchResult({row,profile}) {
  const warehouses = Array.isArray(row.warehouses) ? row.warehouses : [];
  const rights = stockPricePermissions(profile);
  const prices = balancePriceOptions.filter(({key,field})=>rights[key] && Number.isFinite(row[field]));
  const attributes = [row.model && row.model !== row.name && row.model, row.brand, row.category].filter(Boolean);
  return <details className="quickSearchProduct materialSearchResult">
    <summary>
      <span className="quickSearchProductName"><b dir="auto">{row.name}</b>
        <small>{row.code && <span>كود <bdi>{row.code}</bdi></span>}
          {attributes.map((item,index)=><span key={index} dir="auto">{item}</span>)}</small>
      </span>
      <span className="quickSearchStock"><small>المتوفر</small><strong><bdi>{materialQuantity(row.qty)}</bdi></strong></span>
      <AppIcon name="chevron" size={16}/>
      {prices.length>0 && <span className="quickSearchPrices">
        {prices.map(({key,field,unit})=><span key={key} data-search-price={key}>
          <small>{unit}</small>
          <b><bdi dir="ltr">{stockUnitPrice(row[field],true)}</bdi> د.ع</b>
        </span>)}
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
