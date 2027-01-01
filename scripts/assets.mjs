// pdf.js ve yazı tiplerini node_modules içinden public/ altına kopyalar.
import { createHash } from 'node:crypto'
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
// Doğal sesler: çalıştırıcı paketten, modeller yapımcılarının sayfasından sabit sürümle gelir. Parmak izi tutmayan dosya kullanılmaz.
mkdirSync('public/ses/ort-1.30.0', { recursive: true })
for (const f of ['ort.wasm.min.mjs', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) cpSync(`node_modules/onnxruntime-web/dist/${f}`, `public/ses/ort-1.30.0/${f}`)
const EMA = 'ozcancelik/ema-lightning-onnx/resolve/13c431db0356b2f7fafb1247cd823ec0d777c820', OKUR = 'ahakan/okur-tts/resolve/0c1ae1a9c5e7bcaa46bdff732bc7182c9ae7bd70/onnx'
await Promise.all([
  ['normalizer-1/normalizer.wasm', `${EMA}/normalizer.wasm`, '2614bcf15b4546249d49474c029420a4a611daf9e9a0c596cc852bd16cdecc89'],
  ['ema-1/text.onnx', `${EMA}/text.onnx`, 'ad5d4885b5d218f63d976a6e562334ea0194aec54847a6c6482d328e784089f0'],
  ['ema-1/sound.onnx', `${EMA}/sound.onnx`, '958364217360cecaa92dc5ff2170d19f3c9f6995fd5e61241ea4068971a46a59'],
  ['ema-1/decoder.onnx', `${EMA}/decoder.onnx`, '396c06a8e5711fd40bfd2c3f4f33851feb2ad07a86485833844e0ae8ff637b17'],
  ['okur-1/text.onnx', `${OKUR}/text.6a21984ac693.onnx`, '6a21984ac693d07ec0096fcfbc0bffebe23255891523090eaf24f232782a94c2'],
  ['okur-1/sample.onnx', `${OKUR}/sample.3c2a91ee5faa.onnx`, '3c2a91ee5faa5601ae53193c203fa558a28f7e031b82103af28ee3cf366a6c63'],
  ['okur-1/decoder.onnx', `${OKUR}/decoder.8f42fa31155e.onnx`, '8f42fa31155e459e62f3cb2830d53c7c014e5c614b583b17440120d7fa7120c4'],
].map(async ([yol, kaynak, iz]) => {
  const p = `public/ses/${yol}`, tut = b => createHash('sha256').update(b).digest('hex') === iz
  if (existsSync(p) && tut(readFileSync(p))) return
  for (let d = 1; ; d++) try {
    const r = await fetch(`https://huggingface.co/${kaynak}`)
    if (!r.ok) throw new Error(`${yol}: ${r.status}`)
    const b = Buffer.from(await r.arrayBuffer())
    if (!tut(b)) throw new Error(`${yol}: parmak izi tutmuyor`)
    mkdirSync(`public/ses/${yol.split('/')[0]}`, { recursive: true })
    return writeFileSync(p, b)
  } catch (e) { if (d === 4) throw e; await new Promise(t => setTimeout(t, d * 3000)) }
}))
