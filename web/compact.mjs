import { build } from 'esbuild'
import { cpSync, writeFileSync, mkdirSync, readdirSync, unlinkSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
mkdirSync('out', { recursive: true })
cpSync('public', 'out', { recursive: true })
await build({
  entryPoints: ['app/motion/trackingWorker.ts'],
  bundle: true,
  platform: 'browser',
  format: 'iife',
  minify: true,
  target: 'es2022',
  outfile: 'out/pose/tracker.js',
})
const output = await build({
  metafile: true,
  entryPoints: ['entry.tsx'],
  bundle: true,
  platform: 'browser',
  splitting: true,
  format: 'esm',
  minify: true,
  target: 'es2022',
  outdir: 'out',
  define: { 'process.env.NODE_ENV': '"production"' },
  loader: { '.woff2': 'file', '.woff': 'file' },
  external: ['/brand.svg', '/media/*', '/grain.svg', '/pattern.svg'],
  legalComments: 'linked',
})
// Clean only stale esbuild chunks emitted in this output folder.
const active = new Set(Object.keys(output.metafile.outputs).map((k) => k.replaceAll('\\', '/')))
for (const name of readdirSync('out')) {
  if (
    /^(account|chunk|common|info|library|model|motionStudio|motionExport|STLExporter|GLTFExporter|three\.module|upscale|modelLab|museum|photo|room|science|studio|workflow)-[A-Z0-9]{8}\.(js|css)(\.LEGAL\.txt)?$/.test(
      name,
    ) &&
    !active.has('out/' + name.replace(/\.LEGAL\.txt$/, ''))
  )
    unlinkSync('out/' + name)
}
const revision = createHash('sha256')
  .update(readFileSync('out/entry.js'))
  .update(readFileSync('out/entry.css'))
  .digest('hex')
  .slice(0, 12)
writeFileSync(
  'out/index.html',
  `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>إرث | ERTH</title><link rel="icon" href="/brand.svg"><script src="/prefs.js"></script><link rel="stylesheet" href="/entry.css?v=${revision}"></head><body><div id="root"></div><script type="module" src="/entry.js?v=${revision}"></script></body></html>`,
)
