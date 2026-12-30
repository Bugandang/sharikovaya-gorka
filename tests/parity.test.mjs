// Сравнение с оригиналом (коммит 5f1e44c): кнопки, рисунок canvas, физика, все инструменты и сцены.
import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {chromium} from 'playwright';
import {bundle, original, SIZES, SHOTS} from './lib.mjs';
const browser = await chromium.launch();
after(() => browser.close());

// Проверка из задания IU без изменений.
async function checkParity(original, arena) {
  async function inspect(page) {
    const controls = await page.evaluate(() => Array.from(
      document.querySelectorAll('button,select,[role="button"]')
    ).filter(e => e.checkVisibility({visibilityProperty:true,opacityProperty:true}))
      .map(e => (e.id || e.getAttribute('aria-label') || e.innerText.trim()) +
        (e.options ? '/' + e.options.length : '') + (e.disabled ? '/disabled' : '')));
    const cdp = await page.context().newCDPSession(page);
    const gl = [];
    try {
      for (const type of ['WebGLRenderingContext','WebGL2RenderingContext']) {
        const {result} = await cdp.send('Runtime.evaluate',{expression:'window.'+type+'?.prototype'});
        if (!result.objectId) continue;
        const {objects} = await cdp.send('Runtime.queryObjects',{prototypeObjectId:result.objectId});
        const list = await cdp.send('Runtime.callFunctionOn',{
          objectId:objects.objectId,returnByValue:true,
          functionDeclaration:'function(){return this.filter(g => !g.isContextLost() && g.canvas?.isConnected && g.canvas.checkVisibility({visibilityProperty:true,opacityProperty:true})).map(g => g.canvas.id || "canvas")}'
        });
        if (list.exceptionDetails) throw Error('Cannot inspect WebGL');
        gl.push(...list.result.value.map(id => type + '/' + id));
      }
    } finally { await cdp.detach(); }
    return [...gl,...controls];
  }
  const expected = await inspect(original), actual = await inspect(arena);
  if (!expected.length) throw Error('Add checks for this scene');
  const missing = expected.filter(key => {
    const i = actual.indexOf(key);
    if (i < 0) return true;
    actual.splice(i,1);
    return false;
  });
  if (missing.length) throw Error('Compare with original: ' + missing.join(', '));
}

for (const viewport of SIZES) test('оригинал и сборка ' + viewport.width, {timeout: 110000}, async () => {
  const touch = viewport.width < 500;
  const open = async (url, body) => {
    const ctx = await browser.newContext({locale: 'ru-RU', viewport, hasTouch: touch, isMobile: touch}), page = await ctx.newPage();
    page.on('pageerror', e => { throw e; });
    await page.route(url, r => r.fulfill({contentType: 'text/html; charset=utf-8', body}));
    await page.goto(url); // оригиналу разрешён его внешний шрифт
    await page.evaluate(() => document.fonts.ready);
    assert.ok(await page.evaluate(() => [...document.fonts].some(f => f.status === 'loaded')), 'шрифт не загрузился: ' + url);
    return page;
  };
  const pages = [await open('http://original.test/', original()), await open('http://arena.test/', bundle().html)];
  const both = fn => Promise.all(pages.map(fn));
  const same = async (what, fn, arg) => { const [a, b] = await both(p => p.evaluate(fn, arg)); assert.ok(JSON.stringify(a) === JSON.stringify(b), 'Отличие от оригинала: ' + what); return a; };
  const layout = () => [document.documentElement.scrollHeight, ...[...document.querySelectorAll('button,h1,h4,#info,#cv')].map(e => { const r = e.getBoundingClientRect(); return [e.innerText, e.className, r.x, r.y, r.width, r.height].join('|'); })];
  // Одинаковое состояние в обеих версиях: ставим игру на паузу и убираем случайные шарики.
  const freeze = () => { setPause(true); balls = []; parts = []; T = 1; mouse = null; score = 0;
    g.lineDashOffset = 0; // остаётся от конвейера и зависит от момента смены сцены, в оригинале тоже
    spins.forEach(s => s.a = .3); tubes.forEach(t => t.t = 0);
    [...goals, ...bumps].forEach(o => { o.fl = 0; if ('n' in o) o.n = 0; });
    for (let i = 0; i < 24; i++) balls.push({x: 60 + i * 38, y: 40 + i % 5 * 30, vx: 40 - i * 3, vy: 0, r: SIZES[i % 3], c: COLS[i % 8], pc: 0, gin: 0, age: 1}); };
  const picture = pause => { paused = pause; render(); const url = cv.toDataURL(); paused = true; return url; }; // без await: живой кадр не вклинится
  // Chromium иногда по-разному сглаживает строку подсказки на паузе: две копии самого оригинала расходились в 8 случаях из 36.
  // Поэтому слабое отличие (до 48 из 255) допустимо только внутри этой строки, всё остальное — точно.
  const samePause = async what => {
    const [x, y] = await both(p => p.evaluate(picture, true));
    if (x === y) return;
    const d = await pages[1].evaluate(async ([x, y]) => {
      const px = async u => { const i = new Image(); i.src = u; await i.decode(); const c = new OffscreenCanvas(W, H).getContext('2d'); c.drawImage(i, 0, 0); return c.getImageData(0, 0, W, H).data; };
      const X = await px(x), Y = await px(y); let max = 0, out = 0;
      for (let i = 0; i < X.length; i++) { const e = Math.abs(X[i] - Y[i]); if (!e) continue; max = Math.max(max, e); const a = (i >> 2) % W, b = (i >> 2) / W | 0; if (a < 275 || a > 725 || b < 326 || b > 346) out++; }
      return {max, out};
    }, [x, y]);
    assert.ok(d.out === 0 && d.max <= 48, 'Отличие от оригинала: ' + what + JSON.stringify(d));
  };
  const parts_ = () => JSON.stringify([segs, bumps, tubes, fans, ports, goals, spins, floor, moon, bsize]);
  // 4 секунды физики без случайных чисел: трубы выключены, частицы на шарики не влияют.
  const simulate = () => { const t = tubes; tubes = []; for (let i = 0; i < 240; i++) upd(1 / 60); tubes = t; const r = balls.map(b => [b.x, b.y, b.vx, b.vy]); return JSON.stringify([r, score, goals.map(q => q.n)]); };
  const compare = async (name, shot) => {
    await checkParity(...pages);
    await both(p => p.evaluate(freeze));
    if (shot) await both((p, i) => p.screenshot({path: join(SHOTS, `${name}-${viewport.width}-${i ? 'arena' : 'original'}.png`), fullPage: true}));
    await same(name + ': детали', parts_); await samePause(name + ': пауза');
    await same(name + ': раскладка', layout);
    await same(name + ': рисунок', picture, false);
    const end = await same(name + ': физика', simulate);
    await both(p => p.evaluate(() => { parts = []; T = 5; })); await same(name + ': рисунок после физики', picture, false);
    await both(p => p.evaluate(() => { setPause(false); }));
    return end;
  };
  const press = s => both(p => touch ? p.locator(s).tap() : p.locator(s).click());

  await compare('start', true);
  for (let i = 1; i <= 5; i++) { await press(`#scenes button:nth-child(${i})`); await compare('scene' + i, true); }

  // Все 14 инструментов настоящим указателем
  await press('#clrA'); await both(p => p.evaluate(() => scrollTo(0, 0)));
  const drag = (x0, y0, x1, y1) => both(async p => {
    await p.evaluate(() => scrollTo(0, 0));
    const r = await p.locator('#cv').boundingBox(), X = x => r.x + x / 1000 * r.width, Y = y => r.y + y / 620 * r.height;
    await p.mouse.move(X(x0), Y(y0)); await p.mouse.down(); await p.mouse.move(X(x1), Y(y1), {steps: 6}); await p.mouse.up();
  });
  const pick = n => press(`#tools button:nth-child(${n})`);
  const moves = {1: [100, 200, 400, 260], 2: [450, 100, 700, 180], 3: [100, 400, 300, 440], 4: [350, 400, 550, 440], 5: [600, 400, 800, 440], 6: [850, 150, 850, 150],
    7: [60, 60, 160, 80], 8: [60, 330, 200, 330], 9: [500, 300, 500, 300], 11: [800, 540, 800, 540]};
  for (const [n, m] of Object.entries(moves)) { await pick(n); await drag(...m); }
  await pick(10); await drag(650, 280, 650, 280); await drag(930, 300, 930, 300);
  await press('#sizes button:nth-child(3)'); await press('#floorB'); await press('#moon');
  await compare('tools', true);
  assert.equal(await pages[1].evaluate(() => [segs.length > 6, bumps.length, tubes.length, fans.length, spins.length, ports.length, goals.length, floor, moon, bsize].join()), 'true,1,1,1,1,1,1,false,true,2');
  await press('#undo'); await pick(14); await drag(100, 400, 300, 440); await compare('undo-erase', false);
  await press('#floorB'); await press('#moon');

  // Рука: бросок; шарик: струйка; дождь; клавиши
  await both(p => p.evaluate(() => { clearAll(); floor = false; tubes = []; balls = [{x: 200, y: 300, vx: 0, vy: 0, r: 16, c: '#ff4f6a', pc: 0, gin: 0, age: 1}]; setPause(true); }));
  await pick(13); await drag(200, 300, 500, 200);
  for (const v of await both(p => p.evaluate('[balls[0].x,balls[0].vx,balls[0].vy]'))) assert.ok(Math.abs(v[0] - 500) < 3 && v[1] > 100 && v[2] < 0, 'бросок ' + v);
  await pick(12); await drag(300, 100, 300, 100); // зажатый указатель сыплет шарики по времени, поэтому точное число зависит от скорости нажатия
  const poured = await both(p => p.evaluate('balls.length')); assert.ok(poured.every(n => n >= 2), 'шарик не появился');
  await press('#rain'); assert.deepEqual(await both(p => p.evaluate('balls.length')), poured.map(n => n + 30));
  await press('#clrB'); assert.deepEqual(await both(p => p.evaluate('balls.length')), [0, 0]);
  await both(p => p.evaluate(() => document.activeElement.blur()));
  await both(p => p.keyboard.press('Space')); assert.deepEqual(await both(p => p.evaluate('balls.length')), [30, 30]);
  await both(p => p.keyboard.press('KeyP')); assert.deepEqual(await both(p => p.evaluate('paused')), [false, false]);
  await both(async p => { await p.keyboard.press('KeyP'); await p.keyboard.press('KeyP'); }); assert.deepEqual(await both(p => p.evaluate('[paused,balls.length]')), [[false, 0], [false, 0]]);
  await pick(6); await drag(300, 300, 300, 300); await both(p => p.keyboard.press('Control+KeyZ')); assert.deepEqual(await both(p => p.evaluate('bumps.length')), [0, 0]);
  await checkParity(...pages);
});
