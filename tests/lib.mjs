// Общие помощники тестов. В игру не входят.
import {readFileSync, existsSync, readdirSync, statSync, mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const SHOTS = join(ROOT, 'tests', 'output');
mkdirSync(SHOTS, {recursive: true});
export const SIZES = [{width: 1280, height: 720}, {width: 390, height: 844}];
export const original = () => execFileSync('git', ['show', '5f1e44c:index.html'], {cwd: ROOT, encoding: 'utf8'});

// Путь проверяем с точным регистром: на GitHub он важен, в Windows нет.
export function local(ref) {
  if (/^[a-z]+:|^\/|\\|\s|\.\./i.test(ref)) throw Error('Недопустимый путь: ' + ref);
  let dir = ROOT;
  for (const part of ref.split('/')) {
    if (!readdirSync(dir).includes(part)) throw Error('Нет файла (или другой регистр): ' + ref);
    dir = join(dir, part);
  }
  return dir;
}
// Собирает игру в одну HTML-строку, как это делает Arena.
export function bundle() {
  const files = ['index.html'];
  const read = ref => { files.push(ref); return readFileSync(local(ref)); };
  let html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  html = html.replace(/<link rel="stylesheet" href="([^"]+)">/g, (_, ref) => '<style>' + read(ref).toString('utf8')
    .replace(/url\(([^)]+)\)/g, (_, u) => 'url(data:font/woff2;base64,' + read(u).toString('base64') + ')') + '</style>');
  html = html.replace(/<script src="([^"]+)"><\/script>/g, (_, ref) => '<script>' + read(ref).toString('utf8') + '</script>');
  return {html, files, source: files.reduce((n, f) => n + statSync(join(ROOT, f)).size, 0)};
}
