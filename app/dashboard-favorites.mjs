import {canOpenPage} from './access-utils.mjs';
import {sections} from './section-directory.mjs';

export const favoriteLimit=6;
export const favoriteKey=userId=>'solar:favorite-sections:'+userId;
const directory=new Set(sections.flatMap(([,rows])=>rows.map(([id])=>id)));

// The stored list contains only section IDs. Always apply the current role,
// including when another tab writes the list or a permission is revoked.
export function allowedFavorites(profile,ids){
 if(!profile?.active||!profile.id||!Array.isArray(ids))return [];
 const items=[];
 for(const id of ids){
  if(id!=='home'&&directory.has(id)&&!items.includes(id)&&canOpenPage(profile,id))items.push(id);
  if(items.length===favoriteLimit)break;
 }
 return items;
}

export function readFavorites(profile,storage){
 if(!profile?.active||!profile.id)return [];
 try{
  const value=(storage??window.localStorage).getItem(favoriteKey(profile.id));
  return allowedFavorites(profile,JSON.parse(value));
 }catch{return [];}
}

export function writeFavorites(profile,ids,storage){
 if(!profile?.active||!profile.id||!Array.isArray(ids))return false;
 try{
  (storage??window.localStorage).setItem(favoriteKey(profile.id),JSON.stringify(allowedFavorites(profile,ids)));
  return true;
 }catch{return false;}
}
