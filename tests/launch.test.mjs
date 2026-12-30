// Запуск сборки так, как это делает Arena, и правила к файлам.
import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {chromium} from 'playwright';
import {bundle, SIZES, SHOTS} from './lib.mjs';
const browser = await chromium.launch();
after(() => browser.close());
const {html, files, source} = bundle();

test('файлы: пути, размер, нет внешних обращений', () => {
  assert.ok(files.length <= 96 && source < 16 * 2 ** 20 && Buffer.byteLength(html) < 16 * 2 ** 20);
  assert.doesNotMatch(html, /https?:\/\/|@import|\bfetch\(|XMLHttpRequest|WebSocket|\beval\(|new Function|<iframe|<form|Worker|preconnect/);
  assert.equal(html.match(/<!doctype/gi).length, 1);
  console.log('файлы Arena:', files.join(', '), source, 'байт; встроено', Buffer.byteLength(html));
});

// Проверка из справочника IU без изменений.
async function checkLaunch(browser, html, touch) {
  const viewport = touch ? {width:390,height:844} : {width:1280,height:720}
  const ctx = await browser.newContext({viewport, hasTouch:touch, isMobile:touch, offline:true, serviceWorkers:'block'})
  try {
    const page = await ctx.newPage(), issues = []
    page.setDefaultTimeout(5000)
    page.on('pageerror', e => issues.push(e.name))
    page.on('dialog', d => { issues.push('dialog'); d.dismiss().catch(()=>{}) })
    await ctx.route('**/*', route => { issues.push('external'); return route.abort() })
    await page.setContent('<meta name="viewport" content="width=device-width, initial-scale=1"><body style="margin:0"><iframe sandbox="allow-scripts allow-pointer-lock" style="border:0;width:100vw;height:100vh"></iframe>')
    const [f] = await Promise.all([
      page.waitForEvent('framenavigated', {predicate: frame => frame.url()==='about:srcdoc'}),
      page.locator('iframe').evaluate((f, code) => { f.srcdoc = code }, html)
    ])
    await f.waitForLoadState()
    const state = () => f.evaluate(async () => {
      const value = await globalThis.IUArenaTest.state()
      if (!['string','number','boolean'].includes(typeof value)) throw Error('state')
      return String(value).slice(0,512)
    })
    const before = await state()
    const start = f.locator('[data-iu-start]').first()
    const r = await start.count() ? await start.boundingBox() : null
    const x = r ? r.x+r.width/2 : viewport.width/2
    const y = r ? r.y+r.height/2 : viewport.height/2
    if (touch) await page.touchscreen.tap(x,y)
    else { await page.mouse.click(x,y); await page.keyboard.press('ArrowRight') }
    await page.waitForTimeout(700)
    if (before === await state()) issues.push('input')
    if (await f.evaluate(() => document.documentElement.scrollWidth > innerWidth+5)) issues.push('width')
    if (issues.length) throw Error(viewport.width+' '+issues.join(', '))
  } finally { await ctx.close() }
}
for (const touch of [false, true])
  test('checkLaunch ' + (touch ? 'телефон' : 'компьютер'), {timeout: 30000}, () => checkLaunch(browser, html, touch));

for (const viewport of SIZES) test('без сети: шрифт, игра, результат, пауза ' + viewport.width, {timeout: 60000}, async () => {
  const touch = viewport.width < 500, errors = [];
  const ctx = await browser.newContext({locale: 'ru-RU', viewport, hasTouch: touch, isMobile: touch, offline: true});
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => m.type() === 'error' && errors.push(m.text()));
  page.on('request', r => /^https?:/.test(r.url()) && errors.push(r.url()));
  await page.setContent(html);
  await page.evaluate(() => document.fonts.ready);
  // Каждая буква надписей рисуется нашим Nunito, а не запасным шрифтом.
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('DOM.enable'); await cdp.send('CSS.enable');
  const {root} = await cdp.send('DOM.getDocument');
  for (const sel of ['h1 em', '#undo', '#sizes button', '#info', '.panel h4']) {
    const {nodeId} = await cdp.send('DOM.querySelector', {nodeId: root.nodeId, selector: sel});
    const {fonts} = await cdp.send('CSS.getPlatformFontsForNode', {nodeId});
    const text = fonts.filter(f => !/Emoji|Symbol/.test(f.familyName));
    assert.ok(text.length && text.every(f => f.isCustomFont && /Nunito/.test(f.familyName)), sel + JSON.stringify(fonts));
  }
  const playing = () => page.evaluate(() => document.documentElement.dataset.iuPlaying);
  const press = s => touch ? page.locator(s).tap() : page.locator(s).click();
  assert.equal(await playing(), 'false');
  await press('#scenes button:nth-child(5)');
  assert.equal(await playing(), 'true');
  await page.waitForFunction('score > 0', null, {timeout: 25000}); // шарики сами докатились до корзины
  await page.screenshot({path: join(SHOTS, `play-${viewport.width}.png`)});
  await press('#pause'); assert.equal(await playing(), 'false');
  const t = await page.evaluate('T'); await page.waitForTimeout(200); assert.equal(await page.evaluate('T'), t);
  await press('#pause'); assert.equal(await playing(), 'true');
  await press('#scenes button:nth-child(2)'); // повторный старт
  assert.equal(await page.evaluate('score'), 0);
  assert.equal(await page.evaluate('bumps.length'), 22);
  assert.deepEqual(errors, []);
  await ctx.close();
});
