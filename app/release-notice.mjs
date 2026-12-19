// Only the versioned administrator announcement uses the release layout.
// All content stays plain text, including punctuation and angle brackets.
export function releaseNotice(notice){
 if(notice?.event!=='admin_message'||typeof notice.title!=='string'||typeof notice.body!=='string')return null;
 const match=/^(تحديث عبدالرحمن سولار) (\d+\.\d+\.\d+)$/.exec(notice.title.trim());
 if(!match)return null;
 const highlights=notice.body.split(/\r\n?|\n/).map(line=>line.trim().replace(/^•\s*/,'')).filter(Boolean);
 return highlights.length?{heading:match[1],version:match[2],highlights}:null;
}
