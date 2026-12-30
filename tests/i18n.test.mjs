// Языки: словари, смена на ходу, арабский, выбор и повторный вход. IUArena — локальная имитация.
import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import vm from 'node:vm';
import {chromium} from 'playwright';
import {bundle, ROOT, SIZES, SHOTS} from './lib.mjs';
const browser = await chromium.launch();
after(() => browser.close());
const {html} = bundle(), ORDER = ['en', 'es', 'ru', 'ar'];
const TEXT = JSON.parse(vm.runInNewContext(readFileSync(join(ROOT, 'lang.js'), 'utf8') + ';JSON.stringify(TEXT)'));

test('словари: ключи, подстановки, значки, буквы своего языка', () => {
  const keys = Object.keys(TEXT.ru).sort();
  const marks = s => (s.match(/\{\w+\}/g) || []).sort().join(), icons = s => (s.match(/\p{Extended_Pictographic}/gu) || []).sort().join();
  assert.deepEqual(Object.keys(TEXT).sort(), [...ORDER].sort());
  for (const l of ORDER) {
    assert.deepEqual(Object.keys(TEXT[l]).sort(), keys, l);
    for (const k of keys) {
      const s = TEXT[l][k], where = l + ' ' + k;
      assert.ok(s.trim(), where);
      assert.equal(marks(s), marks(TEXT.ru[k]), where);
      assert.equal(icons(s), icons(TEXT.ru[k]), where);
      assert.equal(/[А-Яа-яЁё]/.test(s), l === 'ru', where);
      assert.equal(/[\u0600-\u06ff]/.test(s), l === 'ar', where);
      if (l !== 'en' && /^(about|hint)\./.test(k)) assert.notEqual(s, TEXT.en[k], 'не переведено: ' + where);
    }
  }
  // Каждый ключ из кода есть в словаре
  const src = readFileSync(join(ROOT, 'index.html'), 'utf8');
  for (const m of src.matchAll(/(?:data-t="|\bt\(')([\w.]+)["']/g)) if (!m[1].endsWith('.')) assert.ok(keys.includes(m[1]), m[1]);
  // Названия для витрины
  const head = src.slice(0, src.indexOf('<title>'));
  for (const l of ['ru', 'en', 'ar']) {
    const name = head.match(new RegExp(`<meta name="iu:title:${l}" content="([^"]+)">`))[1];
    assert.equal(name, TEXT[l].title1 + ' ' + TEXT[l].title2);
    assert.ok([...name].length >= 2 && [...name].length <= 54);
  }
});

async function open({viewport = SIZES[0], locale = 'en-US', iu = null, data = {}} = {}) {
  const touch = viewport.width < 500;
  const ctx = await browser.newContext({viewport, locale, hasTouch: touch, isMobile: touch});
  if (iu) await ctx.addInitScript(([language, data]) => {
    const m = new Map(Object.entries(data)), saved = [];
    globalThis.IUArena = {language, on: (e, f) => e === 'saved' && saved.push(f), storage: {getItem: k => m.get(k) ?? null, setItem: (k, v) => { m.set(k, String(v)); setTimeout(() => saved.forEach(f => f({rev: 1})), 20); }}};
    globalThis.mockData = () => Object.fromEntries(m);
  }, [iu, data]);
  const page = await ctx.newPage(); page.errors = [];
  page.on('pageerror', e => page.errors.push(e.message));
  page.on('console', m => m.type() === 'error' && page.errors.push(m.text()));
  await page.route('http://game.test/', r => r.fulfill({contentType: 'text/html; charset=utf-8', body: html}));
  await page.goto('http://game.test/');
  return page;
}
const lang = p => p.evaluate(() => document.documentElement.lang + '/' + document.documentElement.dir);

// Ничего не обрезано, не вылезает и не наложилось
const layoutProblems = () => {
  const bad = [], box = e => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect(); };
  if (document.documentElement.scrollWidth > innerWidth) bad.push('ширина страницы');
  for (const e of document.querySelectorAll('button,h1,h4,#info')) {
    const a = box(e), b = e.getBoundingClientRect();
    if (a.left < b.left - .5 || a.right > b.right + .5 || a.top < b.top - 3 || a.bottom > b.bottom + 3) bad.push(e.innerText);
  }
  const h = box(document.querySelector('h1')), l = $('langBox').getBoundingClientRect();
  if (h.right > l.left && h.bottom > l.top) bad.push('название под кнопкой языка');
  const c = document.createElement('canvas').getContext('2d');
  for (const [f, s] of [['800 17px ', t('pauseHint')], ['900 42px ', t('paused')], ['900 17px ', t('hud', {score: 9999, balls: 450})]]) {
    c.font = f + FONT; if (c.measureText(s).width > W - 40) bad.push(s);
  }
  return bad;
};

for (const viewport of SIZES) test('en → es → ru → ar на экране ' + viewport.width, {timeout: 110000}, async () => {
  const page = await open({viewport, iu: 'en'});
  const cdp = await page.context().newCDPSession(page); await cdp.send('DOM.enable'); await cdp.send('CSS.enable');
  await page.locator('[data-iu-start]').click();
  const seen = new Set();
  for (const l of ORDER) {
    await page.evaluate(l => { scrollTo(0, 0); return IUArenaTest.setLanguage(l); }, l);
    assert.equal(await lang(page), l + (l === 'ar' ? '/rtl' : '/ltr'));
    assert.equal(await page.evaluate('paused'), true);
    const marked = await page.evaluate(() => [...document.querySelectorAll('[data-iu-i18n]')].map(e => {
      const r = e.getBoundingClientRect(); return {on: r.top >= 0 && r.bottom <= innerHeight && r.width > 0, text: e.getAttribute('aria-label') || e.innerText};
    }));
    assert.equal(marked.length, 3);
    for (const m of marked) {
      assert.ok(m.on, 'не видно: ' + m.text);
      assert.ok(new Set(m.text.match(/[\p{L}\p{M}]+/gu)).size >= 2, m.text);
      assert.ok(!seen.has(m.text), 'не изменилось: ' + m.text); seen.add(m.text);
    }
    assert.ok(marked.some(m => m.text.includes(TEXT[l].paused) && m.text.includes(TEXT[l].pauseHint)));
    assert.deepEqual(await page.evaluate(layoutProblems), [], l + ' пауза');
    await page.screenshot({path: join(SHOTS, `lang-pause-${l}-${viewport.width}.png`), fullPage: true});
    // Все подсказки инструментов и готовых горок
    for (const [sel, ids] of [['#tools button', await page.evaluate('TOOLS')], ['#scenes button', await page.evaluate('Object.keys(SCENES)')]]) for (let i = 0; i < ids.length; i++) {
      await page.evaluate(([s, i]) => document.querySelectorAll(s)[i].click(), [sel, i]);
      const d = TEXT[l], want = sel[1] === 't' ? d['tool.' + ids[i]] + ' — ' + d['hint.' + ids[i]] : d['about.' + ids[i]];
      assert.equal(await page.locator('#info').innerText(), want);
      assert.deepEqual(await page.evaluate(layoutProblems), [], l + ' ' + ids[i]);
      const text = await page.evaluate(() => { const c = document.body.cloneNode(true); c.querySelectorAll('script,select').forEach(e => e.remove()); return c.textContent; });
      if (l !== 'ru') assert.doesNotMatch(text, /[А-Яа-яЁё]/);
      if (l === 'ar') assert.doesNotMatch(text, /[A-Za-z]{2}/);
    }
    // Буквы рисует шрифт из проекта
    const {root} = await cdp.send('DOM.getDocument'), {nodeId} = await cdp.send('DOM.querySelector', {nodeId: root.nodeId, selector: '#undo'});
    const {fonts} = await cdp.send('CSS.getPlatformFontsForNode', {nodeId});
    assert.ok(fonts.some(f => f.isCustomFont && (l === 'ar' ? /Bhaijaan/ : /Nunito/).test(f.familyName)), JSON.stringify(fonts));
    // Фабрика (конвейер и портал) в игре до результата
    await page.evaluate(() => { document.querySelectorAll('#scenes button')[3].click(); setPause(false); });
    await page.waitForFunction('score > 0', null, {timeout: 20000});
    await page.screenshot({path: join(SHOTS, `lang-factory-${l}-${viewport.width}.png`), fullPage: true});
  }
  assert.equal(await page.evaluate(() => mockData()['language.v1']), undefined); // setLanguage выбор не записывает
  assert.deepEqual(page.errors, []);
});

test('setLanguage не меняет сохранения и саму игру', async () => {
  const page = await open({iu: 'ru'});
  await page.click('[data-iu-start]'); await page.evaluate(() => IUArenaTest.save());
  const get = () => page.evaluate(() => JSON.stringify([mockData(), IUArenaTest.progress(), T, score, balls.length]));
  await page.evaluate(() => IUArenaTest.setLanguage('en')); const was = await get();
  for (const l of ['es', 'ru', 'ar']) await page.evaluate(l => IUArenaTest.setLanguage(l), l);
  await page.waitForTimeout(3300); assert.equal(await get(), was);
});

test('авто, выбор игрока и повторный вход', {timeout: 60000}, async () => {
  for (const [opt, want] of [[{iu: 'ar', locale: 'en-US'}, 'ar/rtl'], [{iu: 'ru', locale: 'es-ES'}, 'ru/ltr'], [{locale: 'es-MX'}, 'es/ltr'], [{locale: 'ar-OM'}, 'ar/rtl'], [{locale: 'ru-RU'}, 'ru/ltr'], [{locale: 'fr-FR'}, 'en/ltr']]) {
    const p = await open(opt); assert.equal(await lang(p), want, JSON.stringify(opt)); await p.context().close();
  }
  // Arena: выбор хранится отдельно от прогресса и сильнее языка Arena
  const a = await open({iu: 'ru'}); await a.click('#scenes button:nth-child(2)'); await a.waitForTimeout(200);
  const state = () => a.evaluate(() => [IUArenaTest.progress(), mockData()['progress.v1'], paused, bumps.length]);
  const before = await state();
  await a.selectOption('#lang', 'es');
  assert.equal(await lang(a), 'es/ltr'); assert.equal(await a.locator('#info').innerText(), TEXT.es['about.pinball']);
  assert.deepEqual(await state(), before);
  const data = await a.evaluate(() => mockData()); assert.equal(data['language.v1'], 'es');
  const b = await open({iu: 'ru', data}); assert.equal(await lang(b), 'es/ltr');
  assert.equal(await b.evaluate(() => IUArenaTest.progress()), before[0]);
  assert.equal(await b.locator('#info').innerText(), TEXT.es.restored);
  await b.selectOption('#lang', 'auto'); assert.equal(await lang(b), 'ru/ltr');
  const c = await open({iu: 'ar', data: await b.evaluate(() => mockData())}); assert.equal(await lang(c), 'ar/rtl');
  // Сайт автора: то же через localStorage, прогресс не тронут
  const s = await open({locale: 'en-US'}); await s.selectOption('#lang', 'ar'); await s.reload(); assert.equal(await lang(s), 'ar/rtl');
  assert.deepEqual(await s.evaluate(() => [localStorage.marbles_lang, localStorage.getItem('marbles_v1')]), ['ar', null]);
  // Язык меняется и на паузе, клавиши после выбора работают
  await s.click('#pause'); await s.selectOption('#lang', 'en'); assert.equal(await s.evaluate('paused'), true);
  await s.keyboard.press('KeyP'); assert.equal(await s.evaluate('paused'), false);
});

test('арабский не отражает поле и кнопки', async () => {
  for (const viewport of SIZES) {
    const place = p => p.evaluate(() => [...document.querySelectorAll('#cv,#tools button,#sizes button,#undo,#pause,#floorB,#moon,#langBox')].map(e => Math.round(e.getBoundingClientRect().x)));
    const a = await open({viewport, iu: 'ar'}), b = await open({viewport, iu: 'en'});
    assert.deepEqual(await place(a), await place(b));
  }
});
