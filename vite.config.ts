import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

// Kitap dosyaları komut içerebilir. Bu kural kitap içindeki her komutu engeller; eşitleme anahtarı böylece korunur.
const CSP = [
  "default-src 'none'", "script-src 'self' 'wasm-unsafe-eval'", "worker-src 'self' blob:", "style-src 'self' 'unsafe-inline' blob:",
  "img-src 'self' blob: data:", "font-src 'self' blob: data:", "media-src 'self' blob: data:", "frame-src blob:",
  "connect-src 'self' blob: data: https://api.github.com", "manifest-src 'self'", "base-uri 'none'", "form-action 'none'", "object-src 'none'",
].join('; ')

const walk = (d: string): string[] => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p] })

let out = 'dist'
const shell = (): Plugin => ({
  name: 'kabuk',
  configResolved(c) { out = c.build.outDir },
  apply: 'build',
  transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' }],
  closeBundle() {
    const files = walk(out).map(f => relative(out, f).replaceAll('\\', '/')).filter(f => f !== 'sw.js' && !/\.map$|LICENSE|^yazi\/|^ses\/|^pdfjs\/(cmaps|standard_fonts|wasm|surum)/.test(f))
    const h = createHash('sha256')
    for (const f of files) h.update(f).update(readFileSync(join(out, f)))
    const sw = readFileSync('src/sw.js', 'utf8').replace('__SURUM__', h.digest('hex').slice(0, 12)).replace('__DOSYALAR__', JSON.stringify(files))
    writeFileSync(join(out, 'sw.js'), sw)
  },
})

export default defineConfig({
  base: './',
  plugins: [react(), shell()],
  build: { target: 'es2022', modulePreload: { polyfill: false } },
  server: { fs: { strict: false } },
})
