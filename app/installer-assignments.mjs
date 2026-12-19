// The server supplies a scoped directory. Reapply the current profile to it
// while an old request is being replaced after a change of permissions.
export function selectableInstallers(profile,staff){
 if(!profile?.active||['warehouse','installer'].includes(profile.user_type))return [];
 const ids=profile.permissions?.installerIds;
 const selected=profile.is_admin||ids==null?null:new Set(Array.isArray(ids)?ids.map(String):[]);
 return staff.filter(person=>person.user_type==='installer'&&person.active!==false&&person.id&&
  (!selected||selected.has(String(person.id))));
}

export function originalAppointmentUnchanged(original,installerId,day,time){
 return !!installerId&&String(original.installerId)===String(installerId)&&
  (original.installDate||'')===(day||'')&&
  (original.installTime||'').slice(0,5)===(time||'').slice(0,5);
}
