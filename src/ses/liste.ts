/** Doğal seslerin dosyaları: sitenin kendi klasöründen iner, bir kez. Boyutlar indirmenin tam bittiğini de doğrular. */
export type Dogal = 'ema' | 'okur'
type Dosya = [yol: string, boy: number]
export const ORTAK: Dosya[] = [
  ['ses/ort-1.30.0/ort.wasm.min.mjs', 50126], ['ses/ort-1.30.0/ort-wasm-simd-threaded.mjs', 24381], ['ses/ort-1.30.0/ort-wasm-simd-threaded.wasm', 14239897],
  ['ses/normalizer-1/normalizer.wasm', 1211738],
]
export const SESLER: Record<Dogal, { ad: string; not: string; dosya: Dosya[] }> = {
  ema: { ad: 'EMA', not: 'Doğal ses, ince', dosya: [['ses/ema-1/text.onnx', 4806400], ['ses/ema-1/sound.onnx', 18120655], ['ses/ema-1/decoder.onnx', 12031945]] },
  okur: { ad: 'Okur', not: 'Doğal ses, telaffuzu özenli', dosya: [['ses/okur-1/text.onnx', 5114579], ['ses/okur-1/sample.onnx', 10987695], ['ses/okur-1/decoder.onnx', 7102508]] },
}
export const DEPO = 'kitaplarim-ek'
