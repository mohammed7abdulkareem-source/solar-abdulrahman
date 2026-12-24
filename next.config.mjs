// Keep same-origin invoice previews, printing and the warranty scanner usable.
const headers=[
 {key:'Content-Security-Policy',value:"frame-ancestors 'self'; base-uri 'self'; object-src 'none'; form-action 'self'"},
 {key:'X-Frame-Options',value:'SAMEORIGIN'},
 {key:'X-Content-Type-Options',value:'nosniff'},
 {key:'Referrer-Policy',value:'no-referrer'},
 {key:'Permissions-Policy',value:'camera=(self), microphone=(), geolocation=(), payment=()'}
];

export default {
 poweredByHeader:false,
 async headers(){return [{source:'/:path*',headers}];}
};
