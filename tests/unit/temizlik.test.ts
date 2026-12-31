import { expect, it } from 'vitest'
import { sanitize } from '../../src/engine/sanitize'

const X = (body: string, head = '') => new DOMParser().parseFromString(`<html xmlns="http://www.w3.org/1999/xhtml" xmlns:h="http://www.w3.org/1999/xhtml" xmlns:xlink="http://www.w3.org/1999/xlink"><head>${head}</head><body onload="x()">${body}</body></html>`, 'application/xhtml+xml')

it('komut çalıştırabilecek ve dışarı çıkabilecek her şeyi söker, metni ve sırayı korur', () => {
  const d = X('<p>bir</p><h:script>x</h:script><iframe src="u" srcdoc="v">i</iframe><form action="u"><p id="f">iki</p></form><a href=" java\nscript:x()" ping="u">üç</a><a href="b2.xhtml#n">dört</a><svg xmlns="http://www.w3.org/2000/svg" onload="x()"><script>y</script><a xlink:href="javascript:x()"><text>beş</text></a></svg><img onerror="x()" src="a.png"/>',
    '<base href="u"/><meta http-equiv="refresh" content="0;u"/><link rel="prerender" href="u"/><link rel="StyleSheet prefetch" href="s.css"/>')
  const once = d.body.children.length
  sanitize(d)
  const out = new XMLSerializer().serializeToString(d)
  expect(out).not.toMatch(/<(\w+:)?(script|iframe|form|base)\b|\son\w+=|javascript|srcdoc|ping=|http-equiv|prerender|prefetch/i)
  expect(d.body.children.length).toBe(once)
  expect(d.body.textContent).toBe('birikiüçdörtbeş')
  expect(d.querySelector('a[href="b2.xhtml#n"]')).not.toBeNull()
  expect(d.querySelector('link')?.getAttribute('rel')).toBe('stylesheet')
  expect(d.querySelector('#f')).not.toBeNull()
})

it('gizli içerik ve dışarı açılan adresler de sökülür', () => {
  const d = new DOMParser().parseFromString('<body><template><script>x</script></template><noscript><!--</noscript><img src=q>--></noscript><svg><a xlink:href="blob:http://x/1">a</a></svg><a href="data:text/html,x">b</a><a href="https://e.com">c</a>', 'text/html')
  sanitize(d)
  expect(d.body.innerHTML).not.toMatch(/template|noscript|<!--|blob:|data:/)
  expect(d.querySelector('a[href="https://e.com"]')).not.toBeNull()
})
