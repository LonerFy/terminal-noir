// Transitions « intrusion » : glitch plein écran + croix + terminal qui simule
// des commandes, entre deux écrans. Plus l'icône animée (fleuron 03) de l'écran titre.

const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const R = (a, b) => a + Math.random() * (b - a);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- Icône : fleuron gothique (variante 03), animée en glitch par salves ----
export function fleuronSVG(size, radius, animated = true) {
  const id = 'f' + Math.random().toString(36).slice(2, 7);
  const cross = `<rect x="93" y="40" width="14" height="124"/><rect x="56" y="76" width="88" height="14"/><circle cx="100" cy="36" r="11"/><circle cx="100" cy="166" r="11"/><circle cx="52" cy="83" r="11"/><circle cx="148" cy="83" r="11"/>`;
  return `<svg class="${animated ? 'tn-ico' : ''}" width="${size}" height="${size}" viewBox="0 0 200 200" style="border-radius:${radius};display:block" role="img" aria-label="Terminal Noir">
<defs>
<radialGradient id="${id}g" cx="50%" cy="38%" r="70%"><stop offset="0%" stop-color="#1c0609"/><stop offset="100%" stop-color="#050506"/></radialGradient>
<filter id="${id}f" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
<clipPath id="${id}a"><rect x="0" y="0" width="200" height="62"/></clipPath><clipPath id="${id}b"><rect x="0" y="62" width="200" height="44"/></clipPath><clipPath id="${id}c"><rect x="0" y="106" width="200" height="94"/></clipPath>
</defs>
<rect width="200" height="200" fill="url(#${id}g)"/>
<g class="tn-ghR" fill="#c4141e" opacity="0">${cross}</g>
<g class="tn-ghW" fill="#d8d2c4" opacity="0">${cross}</g>
<g fill="#d8d2c4"><g clip-path="url(#${id}a)"><g class="tn-slA">${cross}</g></g><g clip-path="url(#${id}b)"><g class="tn-slB">${cross}</g></g><g clip-path="url(#${id}c)"><g class="tn-slC">${cross}</g></g></g>
<path class="tn-gem" d="M100 70 L113 83 L100 96 L87 83 Z" fill="#c4141e" filter="url(#${id}f)"/>
<rect class="tn-ln" x="0" y="0" width="200" height="3" fill="#e4232d" opacity="0"/>
</svg>`;
}

// ---- Scripts de terminal selon l'écran de destination (fiction du jeu) ----
const SCRIPTS = {
  title: [['p', '> ssh nocturne@nokturne'], ['d', 'liaison chiffrée… établie'], ['p', '> cat ~/.veille/adieu.txt'], ['b', '« Si tu lis ceci, c’est que je n’ai pas pu revenir. »'], ['w', '[trace] 12% … 31%'], ['ok', '✓ ouverture : écran titre']],
  map: [['p', '> nmap -sV 10.66.0.0/24'], ['d', '3 hôtes actifs · reliquaire · ossuaire · seuil'], ['p', '> ls /chapitres'], ['b', 'acte_I  acte_II  acte_III  acte_IV  acte_V'], ['w', '[trace] 37% … 44%'], ['ok', '✓ ouverture : Les Chapitres']],
  brief: [['p', '> cat /missions/brief'], ['d', 'déchiffrement ██████████ 100%'], ['p', '> whoami'], ['b', 'nocturne'], ['w', '[!] la Confrérie sonde la liaison'], ['ok', '✓ briefing déchiffré']],
  lesson: [['p', '> man intrusion'], ['d', 'chargement du module de formation…'], ['ok', '✓ leçon prête']],
  term: [['p', '> ./infiltrer --cible'], ['d', 'injection du shell… ok'], ['w', '[trace] armement des sondes'], ['p', '> exec mission'], ['ok', '✓ terminal ouvert']],
  default: [['p', '> connect'], ['d', 'tunnel établi'], ['ok', '✓ ouverture']],
};

let fx, layers, veil, cross, term, tt, cv, cx, built = false, busy = false;

function build() {
  if (built) return;
  fx = document.createElement('div');
  fx.id = 'tn-fx';
  fx.setAttribute('aria-hidden', 'true');
  fx.innerHTML = `
    <div class="tn-fxl red" data-l></div><div class="tn-fxl red" data-l></div><div class="tn-fxl bone" data-l></div>
    <div class="tn-veil"></div>
    <canvas class="tn-noise"></canvas>
    <div class="tn-scan"></div>
    <div class="tn-cross">${fleuronSVG(150, '0', false)}</div>
    <div class="tn-term"><div class="tn-bar"><i></i><i></i><i></i><em>intrusion@cendres-01</em></div><div class="tn-tt"></div></div>`;
  document.body.appendChild(fx);
  layers = [...fx.querySelectorAll('[data-l]')];
  veil = fx.querySelector('.tn-veil');
  cross = fx.querySelector('.tn-cross');
  term = fx.querySelector('.tn-term');
  tt = fx.querySelector('.tn-tt');
  cv = fx.querySelector('.tn-noise');
  cx = cv.getContext('2d');
  // la croix du glitch : fond transparent (on garde seulement la croix)
  const r = cross.querySelector('rect'); if (r) r.setAttribute('fill-opacity', '0');
  built = true;
}

function activeScreen() { return document.querySelector('.screen.active'); }
function cloneInto() {
  const s = activeScreen(); if (!s) return;
  layers.forEach((l) => { l.innerHTML = ''; const k = s.cloneNode(true); k.classList.remove('active'); k.style.display = 'flex'; l.appendChild(k); });
}
function noise(alpha) {
  const w = cv.width = Math.ceil(innerWidth / 3), h = cv.height = Math.ceil(innerHeight / 3);
  const img = cx.createImageData(w, h), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const v = Math.random() < 0.5 ? 0 : Math.random() * 255; d[i] = v; d[i + 1] = v * 0.7; d[i + 2] = v * 0.7; d[i + 3] = Math.random() < 0.35 ? 255 : 0; }
  cx.putImageData(img, 0, 0); cv.style.opacity = alpha;
}
function frame(I, app) {
  layers.forEach((l) => {
    if (Math.random() < 0.25 + I * 0.6) { const t = R(0, 95), h = R(2, 8 + I * 26); l.style.clipPath = `inset(${t}% 0 ${Math.max(0, 100 - t - h)}% 0)`; l.style.transform = `translateX(${R(-1, 1) * (6 + I * 38)}px)`; l.style.opacity = ''; }
    else l.style.opacity = 0;
  });
  app.style.transform = Math.random() < I * 0.7 ? `translate(${R(-1, 1) * I * 10}px,${R(-1, 1) * I * 4}px) skewX(${R(-1, 1) * I * 3}deg)` : 'none';
  app.style.filter = Math.random() < I * 0.4 ? `contrast(${1 + I * 0.6}) brightness(${1 + R(-0.2, 0.4) * I})` : 'none';
  noise(I * 0.22);
}
function crossFx(on, I) {
  cross.style.opacity = on ? (Math.random() < 0.15 * I ? R(0.2, 0.6) : 1) : 0;
  cross.style.transform = `translate(calc(-50% + ${on ? R(-1, 1) * I * 12 : 0}px),-50%) scale(${on ? 1 + R(-0.04, 0.06) * I : 0.6})`;
  cross.style.filter = Math.random() < I * 0.5 ? `drop-shadow(${R(-8, 8)}px 0 0 rgba(228,35,45,.9)) drop-shadow(${R(-6, 6)}px 0 0 rgba(216,210,196,.6))` : 'drop-shadow(0 0 18px rgba(196,20,30,.55))';
}
function typeLines(lines, dur) {
  return new Promise((res) => {
    tt.innerHTML = ''; const total = lines.reduce((a, l) => a + l[1].length, 0); const per = Math.max(4, dur / total);
    let li = 0, ci = 0; const cur = document.createElement('span'); cur.className = 'tn-caret';
    function step() {
      if (li >= lines.length) { tt.appendChild(cur); return res(); }
      const [k, txt] = lines[li]; let span = tt.querySelector(`[data-l="${li}"]`);
      if (!span) { span = document.createElement('span'); span.className = 'tn-' + k; span.dataset.l = li; tt.appendChild(span); }
      const n = k === 'p' ? 1 : Math.ceil(txt.length / 6);
      span.textContent = txt.slice(0, ci + n); ci += n;
      if (cur.parentNode) cur.remove(); tt.appendChild(cur);
      if (ci >= txt.length) { span.textContent = txt + '\n'; li++; ci = 0; setTimeout(step, k === 'p' ? per * 6 : per * 3); }
      else setTimeout(step, per);
    }
    step();
  });
}
function clearFx(app) {
  layers.forEach((l) => { l.innerHTML = ''; l.style.clipPath = ''; l.style.transform = ''; l.style.opacity = 0; });
  app.style.transform = 'none'; app.style.filter = 'none'; cv.style.opacity = 0;
  cross.style.opacity = 0; veil.style.opacity = 0;
  term.style.opacity = 0; term.style.transform = '';
  fx.classList.remove('on');
}

/**
 * Joue la transition puis exécute swapFn (qui change l'écran).
 * opts.short = version courte sans terminal ; opts.dest = clé de script ; opts.term = montrer le terminal.
 */
export function glitchTransition(swapFn, opts = {}) {
  build();
  const app = document.getElementById('app') || document.body;
  if (reduce()) { // accessibilité : simple fondu
    fx.classList.add('on'); veil.style.transition = 'opacity .18s'; veil.style.opacity = 1;
    return wait(180).then(() => { swapFn(); return wait(180); }).then(() => clearFx(app));
  }
  if (busy) { swapFn(); return Promise.resolve(); }
  busy = true;
  const len = opts.len || (opts.short ? 'short' : 'med'); // 'long' | 'med' | 'short'
  const short = len === 'short';
  const showTerm = opts.term !== undefined ? opts.term : !short;
  const D = len === 'long' ? 2500 : len === 'med' ? 1300 : 620;
  fx.classList.add('on'); cloneInto();
  const T0 = performance.now();
  let swapped = false, termOn = false, typing = null;
  return new Promise((done) => {
    function tick(now) {
      const t = (now - T0) / D;
      if (t >= 1) return done();
      const I = short
        ? (t < 0.3 ? t / 0.3 * 0.72 : 0.72 * (1 - (t - 0.3) / 0.7))
        : (t < 0.12 ? t / 0.12 : t < 0.68 ? 0.75 + 0.25 * Math.sin(t * 40) * 0.5 : Math.max(0, 1 - (t - 0.68) / 0.32));
      frame(I, app);
      veil.style.opacity = (!short && t > 0.52 && t < 0.66) ? 0.35 : 0;
      crossFx(t > 0.08 && t < 0.92, I);
      if (showTerm && !termOn && t > 0.16) {
        termOn = true; term.style.transition = 'opacity .12s, transform .18s';
        term.style.opacity = 1; term.style.transform = 'translateX(-50%) translateY(0)';
        typing = typeLines(SCRIPTS[opts.dest] || SCRIPTS.default, D * 0.5);
      }
      if (termOn && t > 0.86) term.style.opacity = Math.random() < 0.5 ? 0 : 0.6;
      if (!swapped && t > (short ? 0.4 : 0.58)) { swapped = true; swapFn(); cloneInto(); }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }).then(() => { if (!swapped) swapFn(); clearFx(app); busy = false; });
}

export function isBusy() { return busy; }
