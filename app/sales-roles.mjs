// Office presets share the staff identity, with exactly one fixed scope.
// Disabled accounts keep their label so an administrator can review them.
export const fixedSalesRoleLabels=Object.freeze({
 wholesaleRep:'مندوب جملة',
 retailRep:'مندوب مفرد',
 salesOffice:'إداري مبيعات · جملة ومنظومات',
 wholesaleViewer:'مشاهدة المواد وأسعار الجملة',
 retailViewer:'مشاهدة المواد وأسعار المفرد'
});
export const fixedSalesRoles=Object.freeze(Object.keys(fixedSalesRoleLabels));

export function salesRole(profile){
 if(!profile||profile.is_admin||['warehouse','installer'].includes(profile.user_type))return null;
 return fixedSalesRoles.find(key=>profile.permissions?.[key]===true)??null;
}

export function isPriceViewer(profile){
 const role=salesRole(profile);
 return role==='wholesaleViewer'||role==='retailViewer';
}

export function hasConflictingSalesRoles(profile){
 return fixedSalesRoles.filter(key=>profile?.permissions?.[key]===true).length>1;
}
