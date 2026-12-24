// Apply only when creating a credential. Never alter the exact value sent to
// Auth, and keep existing passwords usable until their owners change them.
export const minimumPasswordLength=12;
export const passwordHint='اختر عبارة يصعب تخمينها من ١٢ خانة على الأقل. لا تُحتسب المسافات في البداية والنهاية ضمن الحد الأدنى.';
export const passwordTooLong='كلمة المرور طويلة جداً. الحد الأقصى ٧٢ بايت، وقد يشغل الحرف العربي بايتين.';
export function passwordIssue(value){
 if(typeof value!=='string'||value.length>72)return typeof value==='string'?passwordTooLong:passwordHint;
 if(new TextEncoder().encode(value).length>72)return passwordTooLong;
 if(Array.from(value.trim()).length<minimumPasswordLength)return passwordHint;
 const simple=value.trim().toLowerCase().normalize('NFKC')
  .replace(/[٠-٩۰-۹]/g,digit=>String(digit.codePointAt(0)&15));
 if(/^(.{1,5})\1+$/su.test(simple)
    ||/^(?:password|letmein|qwerty|admin|solar|كلمة ?المرور|الرقم ?السري)[^\p{L}]*$/u.test(simple)
    ||'012345678901234567890123456789'.includes(simple)||'987654321098765432109876543210'.includes(simple)
    ||'abcdefghijklmnopqrstuvwxyz'.includes(simple)||'qwertyuiopasdfghjklzxcvbnm'.includes(simple))
  return 'هذه الكلمة سهلة التخمين. اختر عبارة أطول وتجنّب التكرار والأرقام المتسلسلة.';
 return '';
}
