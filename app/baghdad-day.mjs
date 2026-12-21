const baghdadDay=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Baghdad',year:'numeric',month:'2-digit',day:'2-digit'});
export function baghdadDayKey(value){
 const parts=Object.fromEntries(baghdadDay.formatToParts(value).map(({type,value})=>[type,value]));
 return [parts.year.padStart(4,'0'),parts.month,parts.day].join('-');
}
