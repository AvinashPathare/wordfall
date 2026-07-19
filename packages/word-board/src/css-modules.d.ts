// Ambient CSS Modules declaration — mirrors vite/client's own (verified
// against node_modules/vite/client.d.ts). This package ships raw TS/CSS
// consumed directly by each host bundler (Vite for apps/web, Next.js for
// apps/cms — both have native CSS Modules support), so it carries no build
// step of its own; this file exists only so this package's own standalone
// `tsc --noEmit` (and any editor) resolves `*.module.css` imports without
// depending on `vite/client`'s ambient types, which this package has no
// reason to otherwise depend on.
declare module '*.module.css' {
  const classes: { readonly [key: string]: string };
  export default classes;
}
