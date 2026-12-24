// 'wholesale' is the original list. Never infer another list from a
// product price or a warehouse. Assignment belongs to the account.
export const priceListLabels=Object.freeze({
 wholesale:'جملة الجملة',
 trade:'الجملة',
 system:'المفرد للمنظومات'
});
export const wholesaleLists=Object.freeze(['wholesale','trade']);
export const assignedWholesaleList=permissions=>permissions?.tradeWholesale===true?'trade':'wholesale';
export const wholesaleListLabel=tier=>tier==='trade'?priceListLabels.trade:priceListLabels.wholesale;
