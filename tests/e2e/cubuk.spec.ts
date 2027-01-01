import { expect, test } from '@playwright/test'
import { add, epub } from './araclar'

for (const [width, height] of [[360, 640], [394, 806], [820, 1180]]) test(`çubuklar açılınca ilk satır kesilmez, sayfa oynamaz (${width})`, async ({ browser }) => {
  const c = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block' }), p = await c.newPage()
  await p.goto('/'); await add(p, 'a.epub', epub(), /Issız Ağaç/)
  await p.getByRole('link', { name: /Issız Ağaç/ }).click()
  await p.waitForTimeout(1500)
  for (let i = 0; i < 3; i++) { await p.keyboard.press('ArrowRight'); await p.waitForTimeout(400) }
  // Ekranda görünen satırların üst kenarları, en üstteki önce.
  const ust = async () => {
    const t: number[] = []
    for (const f of p.frames().slice(1)) {
      const o = await (await f.frameElement()).boundingBox()
      if (o) t.push(...await f.evaluate(([ox, oy, w]) => [...document.querySelectorAll('p')].flatMap(e => {
        const g = document.createRange(); g.selectNodeContents(e)
        return [...g.getClientRects()].filter(r => r.width > 5 && r.left + ox >= 0 && r.left + ox < w).map(r => r.top + oy)
      }), [o.x, o.y, width]))
    }
    expect(t.length).toBeGreaterThan(5)
    return Math.min(...t)
  }
  const once = await ust()
  await p.mouse.click(width / 2, height / 2)
  await expect(p.locator('.okuma')).toHaveClass(/acik/)
  await p.waitForTimeout(400)
  const cubuk = (await p.locator('.ust').boundingBox())!
  expect(cubuk.y).toBe(0)
  expect(once).toBeGreaterThanOrEqual(cubuk.height)
  expect(await ust()).toBe(once)
  await p.screenshot({ path: `test-results/cubuk-${width}.png` })
})
