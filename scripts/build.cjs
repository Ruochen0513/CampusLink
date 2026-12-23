const fs = require('node:fs')
fs.mkdirSync('dist', { recursive: true })
fs.copyFileSync('ui/index.html', 'dist/index.html')
fs.copyFileSync('assets/CampusLink.png', 'dist/CampusLink.png')
require('esbuild').buildSync({
  entryPoints: ['ui/main.jsx'],
  bundle: true,
  minify: true,
  outdir: 'dist',
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
})
