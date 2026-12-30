// Сохранения. IUArena здесь — ЛОКАЛЬНАЯ ИМИТАЦИЯ, настоящего стенда IU в тесте нет.
import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {bundle, original} from './lib.mjs';
const browser = await chromium.launch();
after(() => browser.close());
const {html} = bundle();
const URL_ = 'http://game.test/';

async function open(ctx, body = html) {
  const page = await ctx.newPage();
  page.on('pageerror', e => { throw e; });
  await page.route('**/*', r => r.request().url() === URL_ ? r.fulfill({contentType: 'text/html; charset=utf-8', body}) : r.abort());
  await page.goto(URL_);
  return page;
}
// account — память одного игрока на «сервере», общая для его устройств
async function iuContext(account, touch = false) {
  const ctx = await browser.newContext(touch ? {locale: 'ru-RU', viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true} : {locale: 'ru-RU', viewport: {width: 1280, height: 720}});
  await ctx.exposeFunction('mockWrite', (k, v) => { account.data[k] = v; account.writes++; });
  await ctx.exposeFunction('mockRead', () => account.data);
  await ctx.addInitScript(data => {
    const m = new Map(Object.entries(data)), saved = []; let rev = 0;
    globalThis.IUArena = {gameId: 'g', playerId: 'p', on(e, f) { if (e === 'saved') saved.push(f); }, storage: {getItem: k => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); mockWrite(k, v).then(() => saved.forEach(f => f({rev: ++rev}))); }}};
  }, {...account.data});
  return ctx;
}
const progress = p => p.evaluate(() => IUArenaTest.progress());
async function build(page) {
  await page.click('#clrA');
  await page.click('#tools button:nth-child(3)');
  const r = await page.locator('#cv').boundingBox();
  await page.mouse.move(r.x + 100, r.y + 300); await page.mouse.down(); await page.mouse.move(r.x + 333, r.y + 347, {steps: 4}); await page.mouse.up();
  await page.click('#tools button:nth-child(7)'); await page.mouse.click(r.x + 200, r.y + 60);
  await page.click('#sizes button:nth-child(3)');
}

// Порядок проверки Arena: старт, стрелка, save(), новое окно на другом экране, progress() до первого нажатия.
for (const touch of [false, true]) test('IU: восстановление сразу после старта, ' + (touch ? 'телефон → компьютер' : 'компьютер → телефон'), {timeout: 30000}, async () => {
  const acc = {data: {}, writes: 0}, a = await open(await iuContext(acc, touch)), fresh = await progress(a);
  // Точка без единого действия тоже должна записаться
  await a.evaluate(() => IUArenaTest.save()); assert.equal(acc.writes, 1);
  assert.equal(await progress(await open(await iuContext(acc, !touch))), fresh);
  await a.locator('[data-iu-start]').click(); if (!touch) await a.keyboard.press('ArrowRight');
  await a.waitForTimeout(700);
  const before = acc.writes; await a.evaluate(() => IUArenaTest.save());
  assert.ok(acc.writes > before, 'save() ничего не записал'); // запись подтверждена до ответа save()
  const saved = await progress(a); assert.notEqual(saved, fresh);
  const b = await open(await iuContext(acc, !touch));
  assert.equal(await progress(b), saved);
  assert.equal(await b.locator('#tools .on').innerText(), '🔮 Шарик');
  // Кнопка старта отвечает и после восстановления
  const st = await b.evaluate(() => IUArenaTest.state()); await b.locator('[data-iu-start]').click();
  assert.notEqual(await b.evaluate(() => IUArenaTest.state()), st);
});

test('IU: сохранение прошлой версии открывается', async () => {
  const p = await open(await iuContext({data: {'progress.v1': '{"v":1,"segs":[{"x1":1,"y1":2,"x2":300,"y2":4,"k":"ice","d":1}],"bumps":[],"tubes":[],"fans":[],"ports":[],"goals":[],"spins":[],"floor":false,"bsize":0}'}, writes: 0}));
  assert.equal(await p.evaluate('[segs.length,floor,bsize,tool].join()'), '1,false,0,ramp');
});

test('IU: сохранение, новое устройство, второй игрок, старая вкладка', {timeout: 60000}, async () => {
  const one = {data: {}, writes: 0}, two = {data: {}, writes: 0};
  const a = await open(await iuContext(one)), fresh = await progress(a);
  const old = await open(await iuContext(one)); // открыта и забыта
  await build(a);
  await a.evaluate(() => IUArenaTest.save());
  const saved = await progress(a);
  assert.notEqual(saved, fresh);
  await a.waitForTimeout(100);
  assert.deepEqual(Object.keys(one.data), ['progress.v1']);
  const raw = one.data['progress.v1'], writes = one.writes;
  const b = await open(await iuContext(one));
  assert.equal(await progress(b), saved);
  assert.equal(await b.evaluate('score'), 0); // очки за прошлую игру не начисляются снова
  const c = await open(await iuContext(two));
  assert.equal(await progress(c), fresh);
  await old.waitForTimeout(3500); // прошло больше периода автосохранения
  assert.equal(one.writes, writes); assert.equal(one.data['progress.v1'], raw);
  assert.equal(await a.evaluate(() => localStorage.length), 0);
});

test('сайт автора: сохранение оригинала открывается в новой версии', {timeout: 60000}, async () => {
  const ctx = await browser.newContext({locale: 'ru-RU', viewport: {width: 1280, height: 720}});
  const o = await open(ctx, original());
  await build(o); await o.waitForTimeout(3300);
  const was = await o.evaluate(() => JSON.parse(localStorage.marbles_v1));
  await o.close();
  const n = await open(ctx);
  const now = await n.evaluate(() => JSON.parse(snap()));
  assert.equal('tool' in now, false);
  assert.equal(now.segs.length, was.segs.length); assert.equal(now.tubes.length, 1); assert.equal(now.bsize, 2);
  assert.ok(Math.abs(now.segs[0].x1 - was.segs[0].x1) < 1e-3);
  await build(n); await n.evaluate(() => save());
  const p = await progress(n); await n.reload(); assert.equal(await progress(n), p);
  await ctx.close();
});

test('испорченные и чужие данные не ломают игру', {timeout: 60000}, async () => {
  for (const bad of ['{', 'null', '[]', '{"v":1,"segs":[{"x1":"a"}]}', '{"v":1,"segs":5,"bumps":[null,{"x":1e99,"y":0,"r":9}]}', '{"v":2,"future":1}']) {
    const acc = {data: {'progress.v1': bad}, writes: 0}, p = await open(await iuContext(acc));
    assert.equal(await p.evaluate('ports.length'), 1, bad); // обычная стартовая сцена
    if (bad.includes('"v":2')) { await build(p); await p.evaluate(() => save()); assert.equal(acc.data['progress.v1'], bad); }
  }
  const p = await open(await iuContext({data: {'progress.v1': '{"v":1,"segs":[{"x1":1,"y1":2,"x2":300,"y2":4,"k":"ice","d":1},{"x1":1,"y1":2,"x2":3,"y2":4,"k":"constructor","d":1}]}'}, writes: 0}));
  assert.equal(await p.evaluate('segs.length'), 1);
});
