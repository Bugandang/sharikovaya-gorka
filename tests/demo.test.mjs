// Деморежим: формат, 840 кадров 1280×720, два одинаковых прогона, обычный запуск без флага.
import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {chromium} from 'playwright';
import {bundle, SHOTS} from './lib.mjs';
const browser = await chromium.launch();
after(() => browser.close());
const {html} = bundle();
const CUES = 'engine pass boost switch ring jump hit finish skid lift block bridge blade'.split(' ');
async function open(rec) {
  const ctx = await browser.newContext({viewport: {width: 1280, height: 720}}), page = await ctx.newPage();
  page.on('pageerror', e => { throw e; });
  if (rec) await ctx.addInitScript(() => { globalThis.IUArenaRecording = true; localStorage.marbles_v1 = 'не трогать'; });
  await page.route('http://game.test/', r => r.fulfill({contentType: 'text/html; charset=utf-8', body: html}));
  await page.goto('http://game.test/');
  return page;
}
const film = () => open(true).then(page => page.evaluate(async () => {
  const d = IUArenaDemo, hash = [], sheets = [], results = []; let sum = 0;
  for (let i = 0; i < d.scenes.length; i++) {
    const a = Math.round(sum * 1800 / d.bpm); sum += d.scenes[i].beats; const n = Math.round(sum * 1800 / d.bpm) - a;
    const sheet = document.createElement('canvas'); sheet.width = 1280; sheet.height = 720; const c = sheet.getContext('2d');
    for (let f = 0; f < n; f++) {
      const o = await d.draw(i, f, n);
      if (!(o instanceof HTMLCanvasElement) || o.width !== 1280 || o.height !== 720) throw Error('canvas');
      const px = o.getContext('2d').getImageData(0, 0, 1280, 720).data, w = new Uint32Array(px.buffer);
      let h = 0; for (let k = 0; k < w.length; k++) { if (w[k] >>> 24 !== 255) throw Error('прозрачный кадр'); h = Math.imul(h ^ w[k], 16777619); }
      hash.push(h >>> 0);
      const q = [0, Math.floor(n / 3), Math.floor(2 * n / 3), n - 1].indexOf(f); if (q >= 0) c.drawImage(o, q % 2 * 640, (q >> 1) * 360, 640, 360);
    }
    results.push(d.scenes[i].tag + ': в корзинах ' + score); sheets.push(sheet.toDataURL('image/jpeg', .8));
  }
  return {bpm: d.bpm, scenes: d.scenes, hash, sheets, results, store: localStorage.marbles_v1, keys: localStorage.length, playing: document.documentElement.dataset.iuPlaying};
}));

test('демо для записи', {timeout: 110000}, async () => {
  const [one, two] = await Promise.all([film(), film()]);
  assert.ok(Number.isInteger(one.bpm) && one.bpm >= 96 && one.bpm <= 182);
  assert.ok(one.scenes.length >= 5 && one.scenes.length <= 32);
  assert.deepEqual([...new Set(one.scenes.map(s => s.act))], [0, 1, 2, 3]);
  for (const s of one.scenes) {
    assert.match(s.tag, /^[a-z0-9-]{1,28}$/); assert.ok(s.action && Number.isInteger(s.beats) && s.beats >= 1 && s.beats <= 24);
    assert.ok(s.cues.length <= 15 && s.cues.every(([b, e]) => b >= 0 && b < s.beats && CUES.includes(e)));
  }
  assert.equal(one.hash.length, 840); // 28 секунд
  assert.deepEqual(two.hash, one.hash);
  assert.equal(one.store, 'не трогать'); assert.equal(one.keys, 1); assert.equal(one.playing, 'false');
  one.sheets.forEach((u, i) => writeFileSync(join(SHOTS, `demo-${i + 1}.jpg`), Buffer.from(u.split(',')[1], 'base64')));
  console.log(one.results.join('\n'));
});

test('без флага деморежима нет', async () => {
  const page = await open(false);
  assert.equal(await page.evaluate(() => typeof globalThis.IUArenaDemo), 'undefined');
  const t = await page.evaluate('T'); await page.waitForTimeout(300); assert.ok(await page.evaluate('T') > t);
});
