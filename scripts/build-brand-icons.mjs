// Render the local AZM emblem for each platform. Run with node scripts/build-brand-icons.mjs.
import {readFile,writeFile} from 'node:fs/promises';
import sharp from 'sharp';

const path=name=>new URL('../public/'+name,import.meta.url);
const source=await readFile(path('icon.svg'),'utf8');
const mark='<g id="azm">';
const bg='<rect width="512" height="512" fill="#fff"/>';
if(!source.includes(mark)||!source.includes(bg))throw new Error('The AZM icon needs a mark and a separate background.');
const render=(svg,size,name)=>sharp(Buffer.from(svg),{density:300})
 .resize(size,size).png({compressionLevel:9}).toFile(path(name).pathname);
for(const size of [32,192,512])await render(source,size,'icon-'+size+'.png');
await render(source,180,'apple-touch-icon.png');
// Android may crop everything outside a circle of radius 40% of the icon.
await render(source.replace(mark,'<g id="azm" transform="translate(64 64) scale(.75)">'),512,'icon-maskable.png');
// Android tints notification badges using the alpha channel only.
await render(source.replace(bg,'').replace('opacity=".24"','opacity="0"')
 .replace(/url\(#(?:green|blue|sun)\)|#f5aa14/g,'white'),96,'azm-badge.png');
const symbol=source.slice(source.indexOf('<defs>'),source.indexOf('</svg>'))
 .replace('  '+bg,'').replace('#0473db','#138aef').replace('#058bee','#169fff')
 .replace('#16a5fa','#43bcff').replace('#108748','#19b76a').replace('#17ac5b','#45d482');
const logo=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="46 55 1250 400" role="img" aria-label="AZM Solar">
  ${symbol.trim()}
  <g fill="none" stroke="#fff" stroke-width="41" stroke-linejoin="miter">
    <path d="M555 297 643 90h16l88 207M588 224h124M815 91h170L826 276h175M1080 297V91h12l84 132 84-132h12v206"/>
  </g>
  <g fill="none" stroke="#ffe5a2" stroke-width="15" stroke-linecap="square" stroke-linejoin="round">
    <path d="M654 367c-23-15-65-13-65 7 0 26 68 10 68 39 0 21-46 24-71 6"/>
    <rect x="733" y="359" width="76" height="72" rx="36"/>
    <path d="M891 360v69h60M1016 429l35-70h5l35 70M1030 405h47M1169 429v-68h40c35 0 35 39 1 39h-41m36 0 30 29"/>
  </g>
</svg>
`;
await writeFile(path('azm-solar.svg'),logo);
