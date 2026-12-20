import {formatWholeDinar} from './money-format.mjs';

// The agreed material total is already rounded once by systemMaterialTotal.
// Compare in hundredths so an exact match never displays a rounding loss.
const cents=value=>Math.round(Number(value)*100);

export function systemPricePreview({items,materialsTotal,pricesReady,priceError,inventoryReady,inventoryError,lineError,price,expenses=0}){
 if(!items.length)return {state:'empty'};
 if(inventoryError)return {state:'stockError'};
 if(priceError)return {state:'error'};
 if(!inventoryReady||!pricesReady)return {state:'pending'};
 if(lineError)return {state:'invalid'};
 // A missing quote for even one line conceals the entire reference. Do not
 // substitute cost, wholesale price or a subtotal of the visible lines.
 if(materialsTotal==null||!Number.isFinite(materialsTotal))return {state:'hidden'};

 const total=materialsTotal;
 if(!Number.isFinite(Number(price))||Number(price)<=0)return {state:'ready',total,difference:null};
 const difference=(cents(price)-cents(total))/100;
 const afterExpenses=Number.isFinite(expenses)&&expenses>0
  ?(cents(price)-cents(total)-cents(expenses))/100:null;
 return {state:'ready',total,difference,afterExpenses};
}

export function priceDistance(value){
 if(value==null||!Number.isFinite(value))return '';
 const distance=Math.abs(value);
 return distance>0&&distance<1?'أقل من دينار':formatWholeDinar(distance)+' د.ع';
}
