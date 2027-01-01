// pdf.js ve yazı tiplerini node_modules içinden public/ altına kopyalar.
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
const pdf = 'node_modules/pdfjs-dist', damga = 'public/pdfjs/surum.txt'
const surum = JSON.parse(readFileSync(`${pdf}/package.json`, 'utf8')).version
if (!existsSync(damga) || readFileSync(damga, 'utf8') !== surum) {
  mkdirSync('public/pdfjs', { recursive: true })
  for (const f of ['pdf.min.mjs', 'pdf.worker.min.mjs']) cpSync(`${pdf}/legacy/build/${f}`, `public/pdfjs/${f}`)
  for (const d of ['cmaps', 'standard_fonts', 'wasm']) cpSync(`${pdf}/${d}`, `public/pdfjs/${d}`, { recursive: true })
  writeFileSync(damga, surum)
}
mkdirSync('public/fonts', { recursive: true })
for (const [paket, eksen] of [['atkinson-hyperlegible-next', 'wght'], ['literata', 'wght']])
  for (const alt of ['latin', 'latin-ext']) for (const stil of ['normal', 'italic'])
    cpSync(`node_modules/@fontsource-variable/${paket}/files/${paket}-${alt}-${eksen}-${stil}.woff2`, `public/fonts/${paket}-${alt}-${stil}.woff2`)
// Yazı tanıma: yalnızca küçültme sırasında indirilir.
mkdirSync('public/yazi', { recursive: true })
cpSync('node_modules/tesseract.js/dist/worker.min.js', 'public/yazi/worker.min.js')
for (const t of ['', '-simd', '-relaxedsimd']) cpSync(`node_modules/tesseract.js-core/tesseract-core${t}-lstm.wasm.js`, `public/yazi/tesseract-core${t}-lstm.wasm.js`)
cpSync('node_modules/@tesseract.js-data/tur/4.0.0_best_int/tur.traineddata.gz', 'public/yazi/tur.traineddata.gz')
