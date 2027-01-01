import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { markColors, type Engine } from './engine/types'
import { Icon } from './icons'
import { abone, adi, dogalMi, durdur, getDurum, indir, yokla } from './ses/dogal'
import { SESLER, type Dogal } from './ses/liste'
import type { Mark, MarkColor, SearchHit, Settings, Theme, TocItem } from './types'
import { Sheet, notify } from './ui'

const colorNames: Record<MarkColor, string> = { altin: 'Altın', mavi: 'Mavi', pembe: 'Pembe' }

export function Toc({ items, current, onGo }: { items: TocItem[]; current?: string; onGo(href: string): void }) {
  const ref = useRef<HTMLUListElement>(null)
  useEffect(() => { ref.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' }) }, [current])
  if (!items.length) return <p className="soluk toc">Bu kitabın içindekiler listesi yok.</p>
  return <ul className="toc" ref={ref}>{items.map((t, i) => <li key={i}><button type="button" aria-current={t.href === current ? 'true' : undefined} style={{ paddingLeft: 8 + t.depth * 16 }} onClick={() => onGo(t.href)}>{t.label}</button></li>)}</ul>
}

export function Notes({ marks, onGo, onDraft, onKeep, onDelete, onExport }: { marks: Mark[]; onGo(m: Mark): void; onDraft(m: Mark, text: string): void; onKeep(): void; onDelete(m: Mark): void; onExport?(): void }) {
  const [edit, setEdit] = useState<string | null>(null)
  const [text, setText] = useState('')
  // Yarım kalan not, panel kapansa da saklanır.
  const keep = useRef(onKeep)
  keep.current = onKeep
  useEffect(() => () => keep.current(), [])
  if (!marks.length) return <p className="soluk">Henüz not yok. Kitapta bir cümleyi seçince altını çizebilir ve not ekleyebilirsin.</p>
  return <><ul className="notlar">{marks.map(m => <li key={m.id}>
    <button type="button" className="alinti" onClick={() => onGo(m)}>{m.kind === 'bookmark' ? <><Icon name="bookmark" size={18} fill /> Yer imi</> : <span style={{ textDecorationColor: markColors[m.color] }}>{m.text}</span>}</button>
    {edit === m.id ? <form onSubmit={e => { e.preventDefault(); onKeep(); setEdit(null) }}><textarea aria-label="Not" autoFocus value={text} onChange={e => { setText(e.target.value); onDraft(m, e.target.value) }} /><button className="dolu" type="submit">Notu kaydet</button></form> : m.note && <p className="notu">{m.note}</p>}
    <div className="satir"><span className="soluk">{[m.label, `%${Math.round(m.fraction * 100)}`].filter(Boolean).join(', ')}</span>
      {edit !== m.id && <button type="button" onClick={() => { onKeep(); setText(m.note); setEdit(m.id) }}>{m.note ? 'Düzenle' : 'Not ekle'}</button>}
      <button type="button" className="icon" aria-label="Sil" onClick={() => onDelete(m)}><Icon name="trash" size={18} /></button></div>
  </li>)}</ul>{onExport && <button type="button" className="cerceve tam" onClick={onExport}><Icon name="share" size={20} />Notları dışa aktar</button>}</>
}

export function MarkSheet({ mark, writing, onColor, onNote, onDraft, onSaveNote, onListen, onCopy, onDelete, onClose }: {
  mark: Mark | null; writing: boolean; onColor(c: MarkColor): void; onNote(): void; onDraft(t: string): void; onSaveNote(): void; onListen(): void; onCopy(): void; onDelete(): void; onClose(): void
}) {
  const [text, setText] = useState(mark?.note ?? '')
  if (mark && writing) return <Sheet title="Notun" onClose={onClose}><p className="alintim" style={{ textDecorationColor: markColors[mark.color] }}>{mark.text}</p>
    <textarea aria-label="Notun" autoFocus value={text} onChange={e => { setText(e.target.value); onDraft(e.target.value) }} placeholder="Bu cümle hakkında ne düşünüyorsun?" /><button type="button" className="dolu tam" onClick={onSaveNote}>Notu kaydet</button></Sheet>
  return <section className="sheet isaret" role="dialog" aria-label={mark ? 'Çizgiyi düzenle' : 'Seçilen metin'}>
    <header><h2>{mark ? 'Çizgi rengi' : 'Altını çiz'}</h2><div className="renkler">{(Object.keys(colorNames) as MarkColor[]).map(c =>
      <button type="button" key={c} className="icon" aria-label={`${colorNames[c]} ile çiz`} aria-pressed={mark?.color === c} onClick={() => onColor(c)}><i style={{ background: markColors[c] }} /></button>)}</div>
      <button type="button" className="icon" aria-label="Kapat" onClick={onClose}><Icon name="close" /></button></header>
    {mark?.note && <p className="notu">{mark.note}</p>}
    <div className="islemler"><button type="button" onClick={onNote}><Icon name="note" />{mark?.note ? 'Notu düzenle' : 'Not ekle'}</button><button type="button" onClick={onListen}><Icon name="listen" />Dinle</button>
      {mark ? <button type="button" onClick={onDelete}><Icon name="trash" />Çizgiyi sil</button> : <button type="button" onClick={onCopy}><Icon name="copy" />Kopyala</button>}</div>
  </section>
}

interface Found { q: string; hits: SearchHit[]; state: 'bos' | 'araniyor' | 'bitti'; at?: number }
export const emptySearch = (): Found => ({ q: '', hits: [], state: 'bos' })

export function Search({ engine, memo, onGo, onClose }: { engine: Engine; memo: { current: Found }; onGo(loc: string): void; onClose(): void }) {
  // Bir sonuca gidince panel kapanır; yeniden açılınca sonuçlar yerinde durur.
  const [q, setQ] = useState(memo.current.q), [hits, setHits] = useState(memo.current.state === 'araniyor' ? [] : memo.current.hits), [state, setState] = useState(memo.current.state), [part, setPart] = useState(0)
  const stop = useRef<AbortController | null>(null)
  useEffect(() => () => stop.current?.abort(), [])
  const run = async () => {
    stop.current?.abort()
    const query = q.trim()
    if (query.length < 2) return
    const c = stop.current = new AbortController(), found: SearchHit[] = []
    setHits([]); setState('araniyor'); setPart(0)
    memo.current = { q: query, hits: found, state: 'araniyor', at: memo.current.at }
    let shown = 0, told = 0
    for await (const h of engine.search(query, c.signal, p => { if (performance.now() - told > 200) { told = performance.now(); setPart(p) } })) {
      if (c.signal.aborted) return
      found.push(h)
      if (performance.now() - shown > 200) { shown = performance.now(); setHits([...found]) }
      if (found.length >= 300) break
    }
    if (c.signal.aborted) return
    memo.current.state = 'bitti'
    setHits(found); setState('bitti')
  }
  const list = useRef<HTMLUListElement>(null)
  useEffect(() => {
    if (memo.current.state === 'araniyor') run() // yarıda kalan arama baştan tamamlanır
  }, [])
  // Son açılan sonuç listede belirince bir kez ona kaydırılır.
  const back = useRef(memo.current.at)
  useEffect(() => {
    const row = back.current !== undefined && list.current?.children[back.current]
    if (row) { back.current = undefined; row.scrollIntoView({ block: 'center' }) }
  }, [hits])
  return <Sheet title="Kitapta ara" className="uzun" onClose={onClose}>
    <form className="araform" onSubmit={e => { e.preventDefault(); memo.current.at = back.current = undefined; run() }}><input type="search" autoFocus aria-label="Aranacak metin" value={q} onChange={e => setQ(e.target.value)} placeholder="En az iki harf yaz" /><button type="submit" className="dolu">Ara</button></form>
    <p className="soluk" role="status">{state === 'araniyor' ? `Aranıyor… %${Math.round(part * 100)}${hits.length ? `, ${hits.length} sonuç` : ''}` : state === 'bitti' ? hits.length ? `${hits.length}${hits.length >= 300 ? '+' : ''} sonuç` : 'Sonuç yok. Kelimenin bir bölümünü yazmayı dene.' : ''}</p>
    <ul className="sonuclar" ref={list}>{hits.map((h, i) => <li key={i}><button type="button" aria-current={memo.current.at === i ? 'true' : undefined} onClick={() => { memo.current.at = i; onGo(h.loc) }}>{h.pre}<b>{h.match}</b>{h.post}{h.label && <span className="soluk">{h.label}</span>}</button></li>)}</ul>
  </Sheet>
}

function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange(v: T): void }) {
  return <fieldset><legend>{label}</legend><div className="bolmeli">{options.map(([v, t]) => <button type="button" key={v} aria-pressed={v === value} onClick={() => onChange(v)}>{t}</button>)}</div></fieldset>
}

export function StyleSheet({ pdf, settings: s, update, onClose }: { pdf: boolean; settings: Settings; update(p: Partial<Settings>): void; onClose(): void }) {
  return <Sheet title="Yazı ayarları" onClose={onClose}>
    {pdf && <Choice label="PDF görünümü" value={s.pdfView} options={[['sayfa', 'Özgün sayfa'], ['metin', 'Metin']]} onChange={pdfView => update({ pdfView })} />}
    {pdf && s.pdfView === 'metin' && <p className="soluk">Yazı ekranına göre dizilir. Resimler ve tablolar özgün sayfada görünür.</p>}
    {pdf && s.pdfView === 'sayfa' ? <label className="kaydir"><span aria-hidden="true">−</span><input type="range" aria-label="Yakınlaştırma" min={.5} max={3} step={.1} value={s.zoom} onChange={e => update({ zoom: +e.target.value })} /><span>%{Math.round(s.zoom * 100)}</span></label>
      : <><label className="kaydir"><span aria-hidden="true">A</span><input type="range" aria-label="Yazı boyutu" min={14} max={36} value={s.size} onChange={e => update({ size: +e.target.value })} /><span className="buyuk" aria-hidden="true">A</span></label>
        <Choice label="Yazı tipi" value={pdf && s.font === 'kitap' ? 'atkinson' : s.font} options={pdf ? [['atkinson', 'Atkinson'], ['literata', 'Literata']] : [['atkinson', 'Atkinson'], ['literata', 'Literata'], ['kitap', 'Kitabınki']]} onChange={font => update({ font })} />
        <Choice label="Satır aralığı" value={s.line} options={[['dar', 'Dar'], ['orta', 'Orta'], ['genis', 'Geniş']]} onChange={line => update({ line })} />
        {!pdf && <Choice label="Okuma şekli" value={s.flow} options={[['sayfa', 'Sayfa çevir'], ['kaydir', 'Kaydır']]} onChange={flow => update({ flow })} />}</>}
    <fieldset><legend>Tema</legend><div className="bolmeli temalar">{([['beyaz', 'Beyaz'], ['sepya', 'Sepya'], ['gri', 'Gri'], ['gece', 'Gece']] as [Theme, string][]).map(([v, t]) => <button type="button" key={v} data-ornek={v} aria-pressed={s.theme === v} onClick={() => update({ theme: v })}>{t}</button>)}</div></fieldset>
  </Sheet>
}

export function VoiceSheet({ settings: s, update, voices, turkce, timer, setTimer, onClose }: { settings: Settings; update(p: Partial<Settings>): void; voices: SpeechSynthesisVoice[]; turkce: boolean; timer: number | 'bolum'; setTimer(t: number | 'bolum'): void; onClose(): void }) {
  const d = useSyncExternalStore(abone, getDurum)
  useEffect(() => { yokla().catch(() => {}) }, [])
  const dogal = turkce && dogalMi(s.voice) && d.hazir[adi(s.voice)] ? s.voice : ''
  const al = async (k: Dogal) => {
    try { if (await indir(k)) update({ voice: `ses:${k}` }) }
    catch (e) { console.warn(e); notify('Ses indirilemedi. İnternetini ve cihazdaki boş yeri kontrol edip yeniden dene.', undefined, undefined, 12000) }
  }
  return <Sheet title="Ses ayarları" onClose={onClose}>
    <label className="kaydir"><span>Hız</span><input type="range" aria-label="Okuma hızı" min={.6} max={2} step={.1} value={s.rate} onChange={e => update({ rate: +e.target.value })} /><span>{s.rate.toLocaleString('tr-TR')}×</span></label>
    <fieldset className="sesler"><legend>Ses</legend>
      {turkce && (Object.keys(SESLER) as Dogal[]).map(k => <div key={k}>
        <label><input type="radio" name="ses" disabled={!d.hazir[k]} checked={dogal === `ses:${k}`} onChange={() => update({ voice: `ses:${k}` })} /><span>{SESLER[k].ad}<small>{SESLER[k].not}</small></span></label>
        {d.inen === k ? <><button type="button" onClick={durdur}>Durdur</button><progress max={1} value={d.oran} aria-label={`${SESLER[k].ad} indiriliyor`} /></>
          : d.hazir[k] === false && <button type="button" disabled={!!d.inen} onClick={() => al(k)} aria-label={`${SESLER[k].ad} sesini indir`}>İndir ({Math.round((d.eksik[k] ?? 0) / 1e6)} MB)</button>}
      </div>)}
      {voices.length > 0 && <div><label><input type="radio" name="ses" checked={!dogal} onChange={() => update({ voice: voices[0].voiceURI })} /><span>Cihazın sesi<small>{voices.length > 1 ? 'Aşağıdan seçebilirsin' : voices[0].name}</small></span></label></div>}
      {!dogal && voices.length > 1 && <label className="secici">Cihazdaki sesler<select value={voices.find(v => v.voiceURI === s.voice)?.voiceURI ?? voices[0].voiceURI} onChange={e => update({ voice: e.target.value })}>{voices.map(v => <option key={v.voiceURI} value={v.voiceURI}>{v.name}</option>)}</select></label>}
    </fieldset>
    <Choice label="Uyku zamanlayıcısı" value={String(timer)} options={[['0', 'Kapalı'], ['15', '15 dk'], ['30', '30 dk'], ['60', '60 dk'], ['bolum', 'Bölüm sonu']]} onChange={v => setTimer(v === 'bolum' ? v : +v)} />
  </Sheet>
}
