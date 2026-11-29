// Keep one pair of local faces for the whole document, including combined receipts.
export function documentFontCss(origin=''){
 return [ ['regular',400], ['bold',700] ].map(([file,weight])=>
  `@font-face{font-family:"Solar Naskh";font-style:normal;font-weight:${weight};src:url("${origin}/fonts/noto-naskh-arabic-${file}.woff") format("woff")}`
 ).join('\n');
}
