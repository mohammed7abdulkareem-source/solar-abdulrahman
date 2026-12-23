'use client';

// Start both downloads together when a workspace with printable reports opens.
// The home page and sign-in screen do not need the PDF or invoice renderers.
export async function documentSection(section) {
 const [module,{a4},{openA4,saveA4,shareA4}]=await Promise.all([
  section,import('./document-template.mjs'),import('./invoice-helpers')
 ]);
 const Panel=module.default||module;
 return function PrintableSection(props) {
  return <Panel {...props} a4={a4} openA4={openA4} saveA4={saveA4} shareA4={shareA4}/>;
 };
}
