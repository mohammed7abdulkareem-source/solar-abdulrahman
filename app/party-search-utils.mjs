import {splitContactPhones} from './phone-contact-utils.mjs';

export const normalizeSearch=value=>String(value??'').normalize('NFKC').replace(/[\u064B-\u065F\u0670\u0640]/g,'').replace(/[أإآٱ]/g,'ا').replace(/ى/g,'ي').replace(/[٠-٩]/g,d=>String(d.charCodeAt(0)-1632)).replace(/[۰-۹]/g,d=>String(d.charCodeAt(0)-1776)).toLowerCase().trim();
export function filterParties(rows,query){
 const term=normalizeSearch(query);
 if(!term)return rows;
 const words=term.split(/\s+/);
 const phoneQuery=/^[\d\s.()+-]+$/.test(term);
 const digits=term.replace(/\D/g,'');
 return rows.filter(row=>{
  const name=normalizeSearch([row.name,row.customerType].join(' '));
  const phones=splitContactPhones(normalizeSearch(row.phone)).map(phone=>phone.replace(/\D/g,''));
  if(phoneQuery)return name.includes(term)||Boolean(digits)&&phones.some(phone=>phone.includes(digits));
  return words.every(word=>{
   if(name.includes(word))return true;
   const fragment=word.replace(/[.()+-]/g,'');
   return /^\d+$/.test(fragment)&&phones.some(phone=>phone.includes(fragment));
  });
 });
}
