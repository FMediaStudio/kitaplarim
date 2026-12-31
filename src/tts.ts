import { chunk, type Sentence } from './sentences'

export type SpeakState = 'kapali' | 'hazirlaniyor' | 'okuyor' | 'durdu'

export async function voicesFor(lang: string): Promise<SpeechSynthesisVoice[]> {
  if (!('speechSynthesis' in window)) return []
  let v = speechSynthesis.getVoices()
  if (!v.length) v = await new Promise(ok => {
    const done = () => { clearTimeout(t); speechSynthesis.removeEventListener?.('voiceschanged', done); ok(speechSynthesis.getVoices()) }
    const t = setTimeout(done, 1500)
    speechSynthesis.addEventListener?.('voiceschanged', done)
  })
  return v.filter(x => x.lang.toLowerCase().replace('_', '-').split('-')[0] === lang)
    .sort((a, b) => Number(b.localService) - Number(a.localService))
}

export interface SpeakerOptions {
  onState(s: SpeakState): void
  onSentence(s: Sentence): void
  /** Bölüm bitince çağrılır; sonraki bölümün cümlelerini, kitap bittiyse null verir. */
  more(): Promise<Sentence[] | null>
  onError(message: string): void
}

export class Speaker {
  state: SpeakState = 'kapali'
  rate = 1
  voice: SpeechSynthesisVoice | null = null
  lang = 'tr'
  stopAtChapterEnd = false
  private list: Sentence[] = []
  private i = 0
  private turn = 0
  private loading: Promise<boolean> | null = null
  keep: SpeechSynthesisUtterance | null = null
  private lock: WakeLockSentinel | null = null

  constructor(private o: SpeakerOptions) { document.addEventListener('visibilitychange', this.relock) }

  private set(s: SpeakState) { if (s !== this.state) { this.state = s; this.o.onState(s) } }
  private relock = () => { if (document.visibilityState === 'visible' && this.state === 'okuyor') this.awake() }
  private async awake() {
    try { if (!this.lock || this.lock.released) this.lock = await navigator.wakeLock?.request('screen') ?? null } catch { /* pil tasarrufu izin vermeyebilir */ }
  }
  private sleep() { this.lock?.release().catch(() => {}); this.lock = null }

  /** Sonraki bölüm bir kez istenir; bu sırada duraklatıp sürdürmek bölüm atlatmaz. */
  private load() {
    if (this.loading) return this.loading
    const p: Promise<boolean> = this.o.more().then(next => {
      if (this.loading !== p) return false
      this.loading = null
      if (next) { this.list = next; this.i = 0 }
      return !!next
    })
    return this.loading = p
  }

  play(list: Sentence[], from = 0) {
    this.loading = null
    this.list = list
    this.i = from
    this.set('hazirlaniyor')
    this.speak()
  }

  private async speak() {
    const turn = ++this.turn
    speechSynthesis.cancel()
    while (this.i >= this.list.length) {
      if (this.stopAtChapterEnd) return this.stop()
      const more = await this.load()
      if (turn !== this.turn) return
      if (!more) return this.stop()
    }
    this.awake()
    const s = this.list[this.i]
    this.o.onSentence(s)
    for (const part of chunk(s.text)) {
      const ok = await this.utter(part, turn)
      if (turn !== this.turn) return
      if (!ok) { this.o.onError('Ses çalınamadı. Cihazının ayarlarından Türkçe konuşma sesinin yüklü olduğunu kontrol et.'); return this.stop() }
    }
    this.i++
    this.speak()
  }

  private utter(text: string, turn: number) {
    return new Promise<boolean>(done => {
      const u = new SpeechSynthesisUtterance(text)
      this.keep = u // referans tutulmazsa bazı tarayıcılar bitiş olayını kaybediyor
      u.lang = this.voice?.lang ?? (this.lang === 'tr' ? 'tr-TR' : this.lang)
      if (this.voice) u.voice = this.voice
      u.rate = this.rate
      // Ses motoru hiç yanıt vermezse sonsuza kadar beklenmez.
      const wait = setTimeout(() => done(false), 12_000)
      u.onstart = () => { clearTimeout(wait); if (turn === this.turn) this.set('okuyor') }
      u.onend = () => { clearTimeout(wait); done(true) }
      u.onerror = e => { clearTimeout(wait); done(e.error === 'interrupted' || e.error === 'canceled') }
      speechSynthesis.speak(u)
    })
  }

  // Android'de duraklatma güvenilir değil: durdurup cümlenin başından sürdürülür.
  pause() { this.turn++; speechSynthesis.cancel(); this.sleep(); this.set('durdu') }
  resume() { if (this.state === 'durdu') { this.set('hazirlaniyor'); this.speak() } }
  step(n: 1 | -1) {
    if (this.loading) return
    this.i = Math.max(0, this.i + n)
    if (this.state === 'durdu') { if (this.list[this.i]) this.o.onSentence(this.list[this.i]) } else this.speak()
  }
  restart() { if (this.state === 'okuyor' || this.state === 'hazirlaniyor') this.speak() }
  stop() { this.turn++; this.keep = null; if ('speechSynthesis' in window) speechSynthesis.cancel(); this.sleep(); this.set('kapali') }
  destroy() { this.stop(); document.removeEventListener('visibilitychange', this.relock) }
}
