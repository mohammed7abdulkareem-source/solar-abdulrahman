import {normalizeSearch} from './party-search-utils.mjs';

export const noticeGroups=[
 ['office','الإداريون'],['admins','إدارة البرنامج فقط'],['installers','مهندسو التنصيب'],
 ['warehouse','مسؤولو المخازن'],['staff','جميع الموظفين عدا التنصيب والمخازن'],['all','جميع المستخدمين']
];
export const recipientTypes={
 admin:'إدارة البرنامج',office:'إداري',installer:'مهندس تنصيب',warehouse:'مسؤول مخزن',
 retailRep:'مندوب مفرد',wholesaleRep:'مندوب جملة',viewer:'مشاهدة المواد'
};
const validId=id=>typeof id==='string'&&/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(id);

export function announcementTarget(mode,group,selection,users){
 if(mode==='group')return noticeGroups.some(([id])=>id===group)?group:null;
 if(mode!=='names'||!Array.isArray(selection)||!selection.length||!Array.isArray(users))return null;
 const allowed=new Set(users.map(user=>user.id)),ids=[...new Set(selection)].sort();
 if(!ids.every(id=>validId(id)&&allowed.has(id)))return null;
 return 'selected:'+ids.join(',');
}
export function matchRecipients(users,query){
 const terms=normalizeSearch(query).split(/\s+/).filter(Boolean);
 return users.filter(u=>{
  const text=normalizeSearch([u.name,recipientTypes[u.type]].join(' '));
  return terms.every(term=>text.includes(term));
 });
}
