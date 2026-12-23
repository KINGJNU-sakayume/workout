// WKWebView는 file://에서 모듈 스크립트를 막으므로 한 파일(IIFE)로 묶는다.
import { build } from 'esbuild'
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'

const dev = process.argv.includes('--dev')
const out = dev ? 'dist-dev' : 'dist'
rmSync(out, { recursive: true, force: true })
mkdirSync(out)
await build({
  entryPoints: { app: dev ? 'dev/dev.tsx' : 'src/app.tsx' },
  outdir: out, bundle: true, format: 'iife', target: 'safari18', minify: !dev, jsx: 'automatic', jsxImportSource: 'preact',
  logLevel: 'warning',
})
writeFileSync(`${out}/style.css`, readFileSync('src/style.css', 'utf8').replaceAll('../Fonts', dev ? 'Fonts' : '../Fonts'))
cpSync('index.html', `${out}/index.html`)
// 앱에서는 Xcode가 글꼴을 Fonts 폴더로 넣는다.
if (dev) cpSync('../Fonts', `${out}/Fonts`, { recursive: true })
