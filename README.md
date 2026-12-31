# Kitaplarım

Telefonda ve bilgisayarda çalışan, çevrimdışı açılan e-kitap okuyucu. EPUB, PDF, MOBI, AZW3, FB2 ve TXT.

- `npm run dev` geliştirme, `npm run build` derleme, `npm run preview` derlenmiş sürümü http://localhost:4173 adresinde açar.
- `npm run kontrol` birim testlerini, derlemeyi ve uçtan uca testleri çalıştırır. Yeni özellik eklemeden önce ve sonra çalıştır.

| Yer | Görevi |
|---|---|
| `src/engine/epub.ts` | EPUB, MOBI, AZW3, FB2 (foliate-js) |
| `src/engine/pdf.ts` | PDF görüntüleyici |
| `src/sync.ts`, `src/merge.ts` | GitHub eşitlemesi, birleştirme ve "kaldığın yer" kararı. Cihaz saatine güvenilmez; her kayıt hangi cihazın değişikliklerini gördüğünü taşır |
| `src/tts.ts`, `src/sentences.ts` | Sesli okuma ve cümle ayırma |
| `src/Reader.tsx`, `src/Library.tsx` | Okuma ekranı ve kitaplık |

Kitap içindeki komutlar iki katmanla engellenir: `src/engine/sanitize.ts` sayfayı temizler, `vite.config.ts` içindeki güvenlik kuralı kalanını durdurur. Bu kuralı gevşetme: eşitleme anahtarı aynı yerde durur.

Tüm testleri aynı anda koşmak için: `npm run build && sh tests/kos.sh`
