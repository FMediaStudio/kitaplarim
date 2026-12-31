import { useEffect, useState, useSyncExternalStore } from 'react'
import { Icon } from './icons'
import { me } from './db'
import { homeLink } from './nav'
import { canScan, type Pair } from './pair'
import { PairCode, PairScan } from './Pairing'
import * as sync from './sync'
import type { SyncConfig } from './types'
import { ago, notify } from './ui'

const guess = () => /iPhone/.test(navigator.userAgent) ? 'iPhone' : /iPad/.test(navigator.userAgent) ? 'iPad' : /Android/.test(navigator.userAgent) ? 'Telefon' : 'Bilgisayar'

export function SyncPage() {
  const state = useSyncExternalStore(sync.subscribe, sync.getState)
  const [cfg, setCfg] = useState<SyncConfig | null | undefined>(null)
  const [repo, setRepo] = useState('')
  const [token, setToken] = useState('')
  const [name, setName] = useState(guess)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [scanner, setScanner] = useState(false), [pairing, setPairing] = useState<'kod' | 'okut' | null>(null), [offer, setOffer] = useState<Pair | null>(null)
  useEffect(() => { canScan().then(setScanner) }, [])
  useEffect(() => { sync.loadConfig().then(c => { setCfg(c); if (c) { setRepo(c.repo); setName(c.deviceName) } }) }, [])

  const save = async () => {
    const r = sync.parseRepo(repo)
    if (!r) return setError('Depo adını "kullanıcıadı/depoadı" biçiminde yaz.')
    const t = token.trim() || cfg?.token
    if (!t) return setError('Erişim anahtarını gir.')
    await join(r, t)
  }
  const join = async (r: string, t: string) => {
    setBusy(true); setError('')
    try {
      const next = { repo: r, token: t, deviceName: name.trim() || guess(), deviceId: me }
      await sync.connect(next)
      setCfg(next); setToken(''); setRepo(r); setOffer(null); setPairing(null)
      if (sync.getState().kind === 'tamam') notify('Eşitleme açıldı')
    } catch (e) { setError(e instanceof sync.SyncError ? e.message : 'GitHub’a ulaşılamadı. Bağlantını kontrol et.') }
    setBusy(false)
  }

  return <div className="sayfa"><header><a className="icon" href="#/" onClick={homeLink} aria-label="Kitaplarıma dön"><Icon name="back" /></a><h1>Eşitleme</h1></header>
    {cfg && <section className="kutu"><p><strong>{cfg.repo}</strong></p>
      <p role="status">{state.kind === 'hata' ? state.message : state.kind === 'tamam' ? `Son eşitleme ${ago(state.at)}.` : state.kind === 'calisiyor' ? 'Eşitleniyor…' : 'Çevrimdışısın. Bağlanınca kendiliğinden eşitlenecek.'}</p>
      <div className="ikili"><button type="button" className="cerceve" onClick={async () => { await sync.disconnect(); setCfg(undefined); setPairing(null); notify('Eşitleme bu cihazda kapatıldı') }}>Eşitlemeyi kapat</button><button type="button" className="dolu" disabled={state.kind === 'calisiyor'} onClick={() => sync.sync()}>Şimdi eşitle</button></div>
      {pairing !== 'kod' && <button type="button" className="cerceve" onClick={() => setPairing('kod')}>Telefonu bağla</button>}</section>}
    {cfg && pairing === 'kod' && <PairCode pair={cfg} onClose={() => setPairing(null)} />}
    {!cfg && <><p>Kitapların, notların ve kaldığın yer kendi GitHub hesabındaki gizli bir depoda durur. Bu ayarı her cihazda bir kez yaparsın.</p>
      {scanner && !pairing && !offer && <><button type="button" className="dolu" onClick={() => { setError(''); setPairing('okut') }}>Kare kodu okut</button><p className="soluk">Eşitleme bilgisayarında açıksa orada <b>Telefonu bağla</b>’ya bas ve kodu okut. İlk cihazınsa şu adımları izle:</p></>}
      {pairing === 'okut' && <PairScan onClose={() => setPairing(null)} onFound={p => { setPairing(null); setOffer(p) }} />}
      {offer && <section className="kutu"><p>Bu cihaz <strong>{offer.repo}</strong> deposuna bağlanacak. Buradaki kitapların ve notların da oraya gönderilir.</p>
        {error && <p className="hata" role="alert">{error}</p>}
        <div className="ikili"><button type="button" className="cerceve" onClick={() => { setOffer(null); setError('') }}>Vazgeç</button><button type="button" className="dolu" disabled={busy} onClick={() => join(offer.repo, offer.token)}>{busy ? 'Bağlanıyor…' : 'Bağlan'}</button></div></section>}
      <ol>
        <li><a href="https://github.com/new" target="_blank" rel="noreferrer">GitHub’da yeni bir depo aç</a>. Adı örneğin <b>kitaplarim-veri</b> olsun ve <b>Private</b> seçili olsun.</li>
        <li><a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">Erişim anahtarı oluştur</a>. <b>Only select repositories</b> ile yalnızca bu depoyu seç, <b>Contents</b> iznini <b>Read and write</b> yap.</li>
        <li>Depo adını ve anahtarı aşağıya gir. Diğer cihazında da aynısını yap.</li>
      </ol></>}
    <div className="form">
      <label htmlFor="depo">Depo</label><input id="depo" value={repo} onChange={e => setRepo(e.target.value)} placeholder="kullaniciadi/kitaplarim-veri" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
      <label htmlFor="anahtar">Erişim anahtarı</label><input id="anahtar" type="password" value={token} onChange={e => setToken(e.target.value)} placeholder={cfg ? 'Değiştirmeyeceksen boş bırak' : 'github_pat_…'} autoComplete="off" />
      <label htmlFor="cihaz">Bu cihazın adı</label><input id="cihaz" value={name} onChange={e => setName(e.target.value)} maxLength={30} />
      {error && !offer && <p className="hata" role="alert">{error}</p>}
      <button type="button" className="dolu" disabled={busy} onClick={save}>{busy ? 'Bağlanıyor…' : cfg ? 'Kaydet' : 'Eşitlemeyi aç'}</button>
      <p className="soluk">Anahtar yalnızca bu cihazda saklanır ve sadece GitHub’a gönderilir.</p>
    </div></div>
}
