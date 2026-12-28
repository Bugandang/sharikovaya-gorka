// Деморежим для трейлера IU Arena. Работает только при globalThis.IUArenaRecording === true.
// Сцены играет настоящий движок игры: те же физика, рисование и обработчики указателя.
// Описание кадров — в IU-VIDEO.md. Меняешь сцену здесь — поправь и там.
if (REC) (() => {
  const FPB = 15; // кадров в доле: 120 BPM, 30 кадров/с
  const out = document.createElement('canvas');
  out.width = 1280; out.height = 720;
  const ctx = out.getContext('2d', {alpha: false});
  g = ctx;

  // Действия игрока: [доля, функция]
  const tap = (b, t, x, y) => [[b, () => { tool = t; ptr = [x, y]; down(x, y, now); endDrag(); }]];
  const pull = (b0, b1, t, x0, y0, x1, y1) => {
    const a = Math.round(b0 * FPB), n = Math.round(b1 * FPB) - a, list = [[b0, () => { tool = t; ptr = [x0, y0]; down(x0, y0, now); }]];
    for (let i = 1; i <= n; i++) { const k = i / n, x = x0 + (x1 - x0) * k, y = y0 + (y1 - y0) * k; list.push([(a + i) / FPB, () => { ptr = [x, y]; move(x, y, now); }]); }
    list.push([b1, endDrag], [b1 + .5, () => { ptr = null; }]);
    return list;
  };
  const tube = (x, y, dx, dy, sp, every, sz = 1) => tubes.push({x, y, dx, dy, sp, every, t: 0, sz});
  const goal = (x, y) => goals.push({x, y, n: 0, fl: 0});

  // cam: [x, y, ширина] в начале и в конце сцены, кадр 16:9
  const SHOTS = [
    {tag: 'pinball-burst', act: 0, beats: 4, action: 'Шарики скачут между отбойниками пинбола', cues: [[0, 'hit'], [1, 'hit'], [2, 'jump'], [3, 'hit']],
      cam: [[170, 90, 660], [120, 100, 760]], warm: 4,
      setup() { SCENES['Пинбол 🔴'](); rain(); }, play: [[1, rain]]},
    {tag: 'first-ramp', act: 0, beats: 8, action: 'Игрок проводит деревянную горку, и шарики катятся в корзину', cues: [[1, 'engine'], [3, 'bridge'], [6, 'ring']],
      cam: [[0, 57, 1000], [90, 90, 910]], warm: 1.5,
      setup() { tube(120, 90, 1, 0, 120, .35); goal(800, 548); }, play: pull(1, 3, 'ramp', 150, 260, 690, 500)},
    {tag: 'trampoline', act: 1, beats: 8, action: 'Игрок ставит батут, и шарики допрыгивают до высокой корзины', cues: [[1, 'engine'], [3, 'boost'], [4, 'jump'], [6, 'ring']],
      cam: [[0, 57, 1000], [0, 57, 1000]], warm: 1.2,
      setup() { tube(170, 60, 0, 1, 60, .3); goal(665, 300); }, play: pull(1, 2.5, 'bouncy', 90, 470, 260, 505)},
    {tag: 'portal-factory', act: 1, beats: 8, action: 'Игрок ставит два портала, и шарики с конвейера телепортируются', cues: [[1, 'switch'], [2, 'switch'], [4, 'pass'], [6, 'ring']],
      cam: [[60, 57, 900], [0, 57, 1000]], warm: 2.2,
      setup() { SCENES['Портальная фабрика 🌀'](); ports = []; }, play: [...tap(1, 'port', 428, 305), ...tap(2, 'port', 850, 80), [2.7, () => { ptr = null; }]]},
    {tag: 'wind-and-mill', act: 2, beats: 8, action: 'Игрок включает вентилятор и ставит мельницу на пути шариков', cues: [[1, 'engine'], [2.5, 'boost'], [4, 'blade'], [6, 'hit']],
      cam: [[0, 57, 1000], [0, 170, 800]], warm: 1.2,
      setup() { tube(230, 60, 0, 1, 60, .2); goal(340, 548); }, play: [...pull(1, 2.5, 'fan', 130, 250, 260, 250), ...tap(4, 'spin', 420, 490), [4.6, () => { ptr = null; }]]},
    {tag: 'moon-jump', act: 2, beats: 8, action: 'Включается лунное притяжение, и шарики взлетают высоко', cues: [[0, 'jump'], [2, 'lift'], [4, 'jump'], [6, 'lift']],
      cam: [[100, 100, 800], [0, 20, 1000]], warm: 1.5,
      setup() { SCENES['Батут-шоу 🟣'](); rain(); }, play: [[2, () => $('moon').onclick()], [3, rain]]},
    {tag: 'wadi-flood', act: 3, beats: 8, action: 'Дождь шариков бежит по руслу вади к корзине', cues: [[0, 'skid'], [2, 'pass'], [4, 'boost'], [6, 'ring']],
      cam: [[0, 0, 1000], [120, 125, 880]], warm: 1,
      setup() { SCENES['Вади после дождя 🏜'](); }, play: [[0, rain], [1, rain], [2, rain], [3, rain]]},
    {tag: 'basket-finale', act: 3, beats: 4, action: 'Поток шариков наполняет корзину, летят звёзды', cues: [[0, 'ring'], [1, 'ring'], [2, 'ring'], [3, 'finish']],
      cam: [[560, 372, 440], [480, 327, 520]], warm: 16,
      setup() { SCENES['Зигзаг 〰️'](); tubes[0].every = .12; }, play: []}
  ];

  let cur = -1, at = -1, now = 0, ptr = null;
  function seed(a) { rnd = () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function reset(i) {
    seed(1000 + i);
    clearAll(); T = 0; floor = true; moon = false; paused = false; bsize = 1; tool = 'ramp'; drag = grab = mouse = ptr = null; lastBallT = 0; now = 0;
    SHOTS[i].setup();
    for (let k = 0; k < SHOTS[i].warm * 60; k++) upd(1 / 60);
    cur = i; at = -1;
  }
  function advance() {
    at++; now = at * 1000 / 30;
    for (const [b, fn] of SHOTS[cur].play) if (Math.round(b * FPB) === at) fn();
    upd(1 / 60); upd(1 / 60);
  }
  function paint(count) {
    const [a, b] = SHOTS[cur].cam, u = count > 1 ? at / (count - 1) : 0, k = u * u * (3 - 2 * u);
    const [x, y, w] = a.map((v, i) => v + (b[i] - v) * k), s = 1280 / w;
    ctx.setTransform(s, 0, 0, s, -x * s, -y * s);
    render(false);
    if (ptr) { ctx.lineWidth = 4; ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.strokeStyle = '#2a1a40'; ctx.beginPath(); ctx.arc(ptr[0], ptr[1], 11, 0, 7); ctx.fill(); ctx.stroke(); }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }
  const font = document.fonts.load('900 18px Nunito', '0★').catch(() => {});

  globalThis.IUArenaDemo = {
    bpm: 120,
    music: 'Весёлый игрушечный фанк: маримба, пиццикато, хлопки и упругий бас; в третьей части воздушный лунный проигрыш, в конце яркий финал',
    scenes: SHOTS.map(({tag, act, beats, action, cues}) => ({tag, act, beats, action, cues})),
    async draw(sceneIndex, frameIndex, frameCount) {
      await font;
      if (sceneIndex !== cur || frameIndex !== at + 1) reset(sceneIndex);
      while (at < frameIndex) advance();
      paint(frameCount);
      return out;
    }
  };
})();
