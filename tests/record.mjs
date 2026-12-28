// Записывает кадры деморежима в tests/output/frames. Дальше их склеивает ffmpeg, см. IU-VIDEO.md.
import {writeFileSync, mkdirSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {chromium} from 'playwright';
import {bundle, SHOTS} from './lib.mjs';
const dir = join(SHOTS, 'frames');
rmSync(dir, {recursive: true, force: true}); mkdirSync(dir, {recursive: true});
const browser = await chromium.launch(), page = await browser.newPage();
await page.addInitScript(() => { globalThis.IUArenaRecording = true; });
await page.route('http://game.test/', r => r.fulfill({contentType: 'text/html; charset=utf-8', body: bundle().html}));
await page.goto('http://game.test/');
const {bpm, scenes} = await page.evaluate(() => ({bpm: IUArenaDemo.bpm, scenes: IUArenaDemo.scenes}));
let sum = 0, total = 0;
for (let i = 0; i < scenes.length; i++) {
  const a = Math.round(sum * 1800 / bpm); sum += scenes[i].beats; const n = Math.round(sum * 1800 / bpm) - a;
  for (let f = 0; f < n; f++) {
    const url = await page.evaluate(async ([i, f, n]) => (await IUArenaDemo.draw(i, f, n)).toDataURL('image/png'), [i, f, n]);
    writeFileSync(join(dir, String(total++).padStart(4, '0') + '.png'), Buffer.from(url.split(',')[1], 'base64'));
  }
  console.log(scenes[i].tag, n);
}
await browser.close();
console.log('Кадров:', total, dir);
