// Only this device receives the preview. No inbox row, account data or
// remote test is needed for the OS to play its configured notification tone.
export async function previewDeviceSound(){
 if(typeof Notification==='undefined'||Notification.permission!=='granted')
  throw new Error('اسمح بإشعارات الجهاز من إعدادات المتصفح ثم جرّب مجدداً.');
 const registration=await navigator.serviceWorker?.getRegistration();
 if(!registration?.active||!registration.showNotification)
  throw new Error('تعذّر تشغيل إشعار التجربة. حدّث الصفحة ثم جرّب مجدداً.');
 await registration.showNotification('عبدالرحمن سولار',{
  body:'تجربة نغمة الإشعارات على هذا الجهاز',icon:'/icon-192.png?v=azm1',badge:'/azm-badge.png',
  lang:'ar',dir:'rtl',tag:'solar-tone-preview',renotify:true,silent:false,vibrate:[200,90,200]
 });
}
