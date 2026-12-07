import './styles.css';
import { Game } from './engine/game.js';
import { MISSIONS, ACTS, missionById, missionIndex, LESSONS, sandbox } from './levels/index.js';
import { glitchTransition, fleuronSVG } from './glitch.js';

const SAVE_KEY = 'terminal-noir-save-v1';
const $ = (s, r = document) => r.querySelector(s);

// ---------------- Sauvegarde ----------------
const save = {
  load() {
    try { return JSON.parse(localStorage.getItem(SAVE_KEY)) || {}; } catch { return {}; }
  },
  data: null,
  get() { if (!this.data) this.data = this.load(); this.data.completed ??= {}; this.data.best ??= {}; return this.data; },
  persist() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(this.get())); } catch {} },
  markDone(id, stats) {
    const d = this.get(); d.completed[id] = true;
    const prev = d.best[id];
    if (!prev || stats.score > prev.score) d.best[id] = stats;
    this.persist();
  },
  isDone(id) { return !!this.get().completed[id]; },
  learnOn() { const d = this.get(); return d.learn ?? true; },
  setLearn(v) { const d = this.get(); d.learn = v; this.persist(); },
  seenLesson(act) { return !!(this.get().lessons || {})[act]; },
  markLesson(act) { const d = this.get(); d.lessons ??= {}; d.lessons[act] = true; this.persist(); },
  unlockedIndex() {
    const d = this.get();
    let i = 0;
    while (i < MISSIONS.length && d.completed[MISSIONS[i].id]) i++;
    return Math.min(i, MISSIONS.length - 1);
  },
  reset() { this.data = { completed: {}, best: {} }; this.persist(); },
};

// ---------------- Rendu de l'app ----------------
const app = $('#app');
app.innerHTML = `
  <div class="scanline"></div>
  <!-- TITRE -->
  <section id="screen-title" class="screen active">
    <div class="title-wrap flicker">
      <div class="sigil">†</div>
      <h1 class="game-title">Terminal<span class="noir">Noir</span></h1>
      <p class="tagline">« Ils ont vendu Mara. Le réseau garde tout. Alors prends-le. »</p>
      <p class="subtag">Thriller d'infiltration · vrai shell Linux</p>
      <div class="title-actions">
        <button class="btn primary" id="btn-start"><span class="k">&gt;_</span> <span id="start-label">Commencer l'infiltration</span></button>
        <button class="btn ghost" id="btn-chapters"><span class="k">¶</span> Choisir un chapitre</button>
        <button class="btn ghost" id="btn-sandbox"><span class="k">⌨</span> Bac à sable (terminal libre)</button>
        <button class="btn ghost" id="btn-learn"><span class="k" id="learn-k">☾</span> <span id="learn-label"></span></button>
        <button class="btn ghost small" id="btn-reset" style="align-self:center;margin-top:6px;color:var(--ink-faint)">Effacer la progression</button>
      </div>
    </div>
  </section>

  <!-- CARTE -->
  <section id="screen-map" class="screen">
    <div class="map-head">
      <button class="tb-back" data-go="title">‹</button>
      <h2>Les Chapitres</h2>
      <span class="prog" id="map-prog"></span>
    </div>
    <div class="map-scroll" id="map-scroll"></div>
  </section>

  <!-- LEÇON -->
  <section id="screen-lesson" class="screen">
    <div class="brief-scroll">
      <div class="brief-kicker" id="lesson-kicker"></div>
      <h2 class="brief-title" id="lesson-title"></h2>
      <div class="brief-text" id="lesson-intro" style="margin-bottom:18px"></div>
      <div id="lesson-cards"></div>
    </div>
    <div class="brief-foot">
      <button class="btn ghost" id="lesson-skip" style="flex:0 0 auto;width:auto;padding:15px 18px">Passer</button>
      <button class="btn primary" id="lesson-go"><span class="k">&gt;_</span> Commencer l'acte</button>
    </div>
  </section>

  <!-- BRIEFING -->
  <section id="screen-brief" class="screen">
    <div class="brief-scroll">
      <div class="brief-kicker" id="brief-kicker"></div>
      <h2 class="brief-title" id="brief-title"></h2>
      <div class="brief-box"><h4>Transmission</h4><div class="brief-text" id="brief-text"></div></div>
      <div class="brief-box"><h4>Objectifs</h4><ul class="obj-list" id="brief-obj"></ul></div>
      <div class="brief-box"><h4>Boîte à outils</h4><div class="brief-text" id="brief-tools" style="font-family:var(--font-mono);font-size:12.5px;font-style:normal;color:var(--ink-dim)"></div></div>
    </div>
    <div class="brief-foot">
      <button class="btn ghost" data-go="map" style="flex:0 0 auto;width:auto;padding:15px 18px">‹</button>
      <button class="btn primary" id="btn-enter"><span class="k">&gt;_</span> Ouvrir le terminal</button>
    </div>
  </section>

  <!-- TERMINAL -->
  <section id="screen-term" class="screen">
    <div class="term-bar">
      <button class="tb-back" id="term-back">‹</button>
      <div class="tb-info"><div class="tb-title" id="term-title"></div><div class="tb-host" id="term-host"></div></div>
      <button class="tb-stat" id="btn-objpanel">Objectifs</button>
    </div>
    <div class="meters">
      <div class="meter trace"><div class="meter-top"><span>Trace ennemie</span><span id="trace-val">0%</span></div><div class="meter-bar"><div class="meter-fill" id="trace-fill"></div></div></div>
      <div class="meter integ"><div class="meter-top"><span>Intégrité</span><span id="integ-val">100%</span></div><div class="meter-bar"><div class="meter-fill" id="integ-fill" style="width:100%"></div></div></div>
    </div>
    <div class="obj-strip" id="obj-strip"></div>
    <div class="term-out" id="term-out"></div>
    <div class="term-in">
      <span class="pr" id="term-prompt">&gt;</span>
      <input id="term-input" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="send" placeholder="tape une commande…" />
      <button class="run" id="term-run">↵</button>
    </div>
    <div class="keybar" id="keybar"></div>
  </section>

  <div class="modal" id="modal"><div class="modal-card" id="modal-card"></div></div>
  <div class="toast" id="toast"><span class="i"></span><span class="t"></span></div>
`;

// ---------------- Navigation ----------------
let current = null; // { mission, game }
function swapScreen(id) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === 'screen-' + id));
}
// show(id) joue la transition « intrusion » ; {instant:true} pour un changement sec,
// {short:true} pour la version courte (retours), dest = clé de script du terminal.
function show(id, opts = {}) {
  if (opts.instant) { swapScreen(id); return; }
  const len = opts.len || (opts.short ? 'short' : 'med');
  glitchTransition(() => swapScreen(id), { len, dest: id });
}

$('#btn-start').onclick = () => {
  const idx = save.unlockedIndex();
  routeToMission(MISSIONS[idx]);
};
$('#btn-chapters').onclick = () => openMap();
$('#btn-sandbox').onclick = () => startMission(sandbox);
$('#btn-learn').onclick = () => { save.setLearn(!save.learnOn()); refreshLearnBtn(); };
function refreshLearnBtn() {
  const on = save.learnOn();
  $('#learn-label').textContent = on ? 'Mode Apprentissage : activé' : 'Mode Apprentissage : désactivé';
  $('#learn-k').textContent = on ? '☾' : '·';
  $('#btn-learn').style.borderColor = on ? '#3a1417' : 'var(--line)';
  $('#btn-learn').style.color = on ? 'var(--ink)' : 'var(--ink-faint)';
}
$('#btn-reset').onclick = () => {
  if (confirm('Effacer toute la progression ?')) { save.reset(); refreshTitle(); toast('Progression effacée', '†'); }
};
document.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => {
  const g = b.dataset.go;
  if (g === 'title') { refreshTitle(); show('title', { short: true }); }
  else if (g === 'map') openMap({ short: true });
}));
$('#term-back').onclick = () => {
  if (current && current.mission.sandbox) { refreshTitle(); show('title', { short: true }); return; }
  if (current && !current.game.state.finished && current.game.state.log.length > 2) {
    if (!confirm('Quitter la mission ? La progression de cette mission sera perdue.')) return;
  }
  openMap({ short: true });
};

function refreshTitle() {
  const done = Object.keys(save.get().completed).length;
  const lbl = $('#start-label');
  if (done === 0) lbl.textContent = "Commencer l'infiltration";
  else if (done >= MISSIONS.length) lbl.textContent = 'Rejouer depuis le début';
  else lbl.textContent = 'Reprendre — ' + MISSIONS[save.unlockedIndex()].title.replace(/^ACTE[^·]*· /, '');
}

// ---------------- Carte ----------------
function openMap(opts = {}) {
  const scroll = $('#map-scroll');
  const unlocked = save.unlockedIndex();
  scroll.innerHTML = '';
  for (const act of ACTS) {
    const el = document.createElement('div');
    el.className = 'act';
    el.innerHTML = `<div class="act-h"><span class="act-n">${toRoman(act.n)}</span><span class="act-t">${act.title}</span><span class="act-theme">${act.theme}</span></div>`;
    for (const m of act.missions) {
      const gi = missionIndex(m.id);
      const done = save.isDone(m.id);
      const locked = gi > unlocked;
      const cur = gi === unlocked && !done;
      const card = document.createElement('div');
      card.className = 'mission-card' + (done ? ' done' : '') + (cur ? ' current' : '') + (locked ? ' locked' : '');
      const badge = done ? '✓' : locked ? '🔒' : cur ? '▸' : '•';
      const best = save.get().best[m.id];
      const sub = done && best ? `terminé · score ${best.score}` : locked ? 'verrouillé' : m.objectives.length + ' objectifs';
      card.innerHTML = `<div class="mc-badge">${badge}</div><div class="mc-body"><div class="mc-title">${cleanTitle(m.title)}</div><div class="mc-sub">${sub}</div></div><div class="mc-arrow">›</div>`;
      if (!locked) card.onclick = () => routeToMission(m);
      el.appendChild(card);
    }
    scroll.appendChild(el);
  }
  $('#map-prog').textContent = Object.keys(save.get().completed).length + ' / ' + MISSIONS.length;
  show('map', opts);
}

// ---------------- Briefing ----------------
const TOOLBOX = {
  1: 'ls · cat · grep · find · exiftool · base64 · chmod · rm · echo >',
  2: 'cat /etc/hosts · nmap -sV · john --wordlist= · ssh -p · sudo -l · find -perm -4000',
  3: 'curl -d · curl "?param=" · injections SQL / ../ / ; cmd',
  4: 'ps aux · ss -l · crontab -l · iptables -A · kill · rm -rf',
  5: 'ssh · cp · sha256sum · iptables · kill · : > fichier · && pour enchaîner',
};
// Décide : leçon d'acte (si mode Apprentissage + 1re mission de l'acte + non vue) puis briefing.
function isFirstOfAct(m) {
  const act = ACTS.find((a) => a.n === m.act);
  return act && act.missions[0].id === m.id;
}
function routeToMission(m) {
  if (save.learnOn() && isFirstOfAct(m) && LESSONS[m.act] && !save.seenLesson(m.act)) {
    openLesson(m);
  } else openBrief(m);
}

function openLesson(m) {
  current = { mission: m, game: null };
  const L = LESSONS[m.act];
  $('#lesson-kicker').textContent = 'Acte ' + toRoman(m.act) + ' · formation';
  $('#lesson-title').textContent = L.title;
  $('#lesson-intro').textContent = L.intro;
  $('#lesson-cards').innerHTML = L.cards.map((c) => `
    <div class="lesson-card">
      <div class="lc-concept">${c.c}</div>
      <div class="lc-body">${escapeHtml(c.b)}</div>
      <pre class="lc-ex">${escapeHtml(c.e)}</pre>
    </div>`).join('');
  $('#lesson-go').onclick = () => { save.markLesson(m.act); openBrief(m); };
  $('#lesson-skip').onclick = () => { save.markLesson(m.act); openBrief(m); };
  show('lesson');
}

function openBrief(m) {
  current = { mission: m, game: null };
  $('#brief-kicker').textContent = 'Acte ' + toRoman(m.act);
  $('#brief-title').textContent = cleanTitle(m.title);
  $('#brief-text').textContent = m.brief || '';
  $('#brief-obj').innerHTML = m.objectives.map((o) => `<li><span class="box">[ ]</span><span>${o.label}</span></li>`).join('');
  $('#brief-tools').textContent = TOOLBOX[m.act] || '';
  show('brief');
}
$('#btn-enter').onclick = () => startMission(current.mission);

// ---------------- Terminal / partie ----------------
let outEl, inputEl, keybarEl;
function startMission(m) {
  const game = new Game(m, { onEvent: handleEvent, learn: save.learnOn() });
  current = { mission: m, game };
  outEl = $('#term-out'); inputEl = $('#term-input'); keybarEl = $('#keybar');
  outEl.innerHTML = '';
  $('#term-title').textContent = cleanTitle(m.title);
  // sandbox : pas de jauges ni d'objectifs
  const sb = !!m.sandbox;
  $('.meters').style.display = sb ? 'none' : 'flex';
  $('#obj-strip').style.display = sb ? 'none' : 'flex';
  $('#btn-objpanel').style.display = sb ? 'none' : 'block';
  updatePrompt();
  buildKeybar(m);
  printBanner(m);
  if (!sb) { renderMeters(); renderObjStrip(); }
  show('term', { len: 'long' });
  setTimeout(() => inputEl.focus(), 150);
}

function printBanner(m) {
  pushLine('╔══════════════════════════════════════╗', 'banner');
  pushLine('║  TERMINAL NOIR · liaison établie      ║', 'banner');
  pushLine('╚══════════════════════════════════════╝', 'banner');
  pushLine(m.motd || '', 'sys');
  pushLine('', 'out');
  (m.brief || '').split('\n').forEach((l) => pushLine(l, 'lore'));
  pushLine('', 'out');
  if (m.sandbox) {
    pushLine("Tape « aide » pour les commandes, « defis » pour des exercices. Rien ne peut mal tourner ici.", 'sys');
  } else {
    pushLine("Tape « objectif » pour la liste, « indice » si tu bloques, « aide » pour les commandes.", 'sys');
    if (current.game.learn) pushLine("Mode Apprentissage actif : des notes « ◆ » expliquent les commandes clés au fil de l’eau.", 'teach');
  }
  pushLine('', 'out');
}

function updatePrompt() {
  const w = current.game.world;
  const sym = w.user === 'root' ? '#' : '$';
  const short = w.cwd === w.home ? '~' : w.cwd.replace(/^.*\//, '/') ;
  $('#term-prompt').textContent = sym;
  $('#term-host').textContent = `${w.user}@${w.host}:${w.cwd === w.home ? '~' : w.cwd}`;
}

function runCommand(raw) {
  const g = current.game;
  if (g.state.finished) return;
  const line = raw;
  if (!line.trim()) return;
  // écho de la commande
  const w = g.world;
  const sym = w.user === 'root' ? '#' : '$';
  pushLine(`<span class="pr">${w.user}@${w.host}:${w.cwd === w.home ? '~' : w.cwd}${sym}</span> ${escapeHtml(line)}`, 'cmd', true);

  // aide locale
  if (/^(aide|help|\?)$/.test(line.trim())) { current.game.shell.run('help').out.split('\n').forEach((l) => pushLine(l, 'sys')); scrollOut(); return; }

  const res = g.exec(line);
  if (res.clear) { outEl.innerHTML = ''; return; }
  (res.lines || []).forEach((l) => pushLine(escapeHtml(l.text), l.kind));
  updatePrompt();
  if (!current.mission.sandbox) { renderMeters(); renderObjStrip(); }
  scrollOut();
}

// ---------------- Événements du jeu ----------------
function handleEvent(e) {
  if (e.type === 'objective') { toast('Objectif validé', '✓', 'ok'); }
  else if (e.type === 'complete') { setTimeout(() => finish(true), 450); }
  else if (e.type === 'fail') { setTimeout(() => finish(false, e.kind), 400); }
  else if (e.type === 'pressure') { pushLine(e.text, 'pressure'); scrollOut(); }
  else if (e.type === 'meter') { renderMeters(); }
}

function renderMeters() {
  const s = current.game.state;
  const tf = $('#trace-fill'), tv = $('#trace-val');
  tf.style.width = s.trace + '%'; tv.textContent = s.trace + '%';
  $('.meter.trace').classList.toggle('danger', s.trace >= 75);
  const inf = $('#integ-fill'), iv = $('#integ-val');
  inf.style.width = s.integrity + '%'; iv.textContent = s.integrity + '%';
}

function renderObjStrip() {
  const m = current.mission, s = current.game.state;
  $('#obj-strip').innerHTML = m.objectives.map((o) => {
    const done = s.done[o.id];
    return `<div class="obj-chip ${done ? 'done' : ''}"><span class="d">${done ? '✓' : '○'}</span>${shortObj(o.label)}</div>`;
  }).join('');
}

// ---------------- Débrief ----------------
function finish(win, failKind) {
  const g = current.game, m = current.mission;
  const modal = $('#modal'), card = $('#modal-card');
  modal.classList.add('active');
  if (win) {
    const elapsed = Math.round((Date.now() - g.state.startedAt) / 1000);
    const score = computeScore(g.state);
    save.markDone(m.id, { score, trace: g.state.trace, hints: g.state.hintsUsed, time: elapsed });
    const rank = rankFor(score);
    const nextIdx = missionIndex(m.id) + 1;
    const hasNext = nextIdx < MISSIONS.length;
    card.className = 'modal-card win';
    card.innerHTML = `
      <div class="modal-sigil" style="color:var(--blood)">†</div>
      <h3>Mission accomplie</h3>
      <p class="verdict">${winVerdict(m)}</p>
      <div class="rank">RANG : ${rank}</div>
      <div class="modal-stats">
        <div class="stat"><div class="v">${score}</div><div class="l">Score</div></div>
        <div class="stat"><div class="v">${g.state.trace}%</div><div class="l">Trace</div></div>
        <div class="stat"><div class="v">${g.state.hintsUsed}</div><div class="l">Indices</div></div>
      </div>
      <div class="modal-actions">
        ${hasNext ? `<button class="btn primary" id="m-next"><span class="k">&gt;_</span> Mission suivante</button>` : `<button class="btn primary" id="m-next"><span class="k">†</span> Épilogue</button>`}
        <button class="btn ghost" id="m-map">Carte des chapitres</button>
      </div>`;
    $('#m-map').onclick = () => { modal.classList.remove('active'); openMap(); };
    $('#m-next').onclick = () => {
      modal.classList.remove('active');
      if (hasNext) routeToMission(MISSIONS[nextIdx]);
      else showEpilogue();
    };
  } else {
    card.className = 'modal-card lose';
    const reason = failKind === 'trace' ? 'Ta trace a atteint 100 %. La Confrérie t’a localisé et coupé l’accès.'
      : failKind === 'integrity' ? 'Ton système a cédé. Déconnexion forcée.'
      : 'Mission interrompue.';
    card.innerHTML = `
      <div class="modal-sigil" style="color:var(--err)">✖</div>
      <h3>Repéré</h3>
      <p class="verdict">${reason}</p>
      <div class="modal-actions">
        <button class="btn primary" id="m-retry"><span class="k">↻</span> Réessayer</button>
        <button class="btn ghost" id="m-map2">Carte des chapitres</button>
      </div>`;
    $('#m-retry').onclick = () => { modal.classList.remove('active'); startMission(m); };
    $('#m-map2').onclick = () => { modal.classList.remove('active'); openMap(); };
  }
}

function showEpilogue() {
  const modal = $('#modal'), card = $('#modal-card');
  modal.classList.add('active');
  card.className = 'modal-card win';
  card.innerHTML = `
    <div class="modal-sigil" style="color:var(--blood)">†</div>
    <h3>Épilogue</h3>
    <p class="verdict" style="text-align:left;white-space:pre-wrap">À l’aube, les serveurs de la Confrérie des Cendres sont muets. La preuve de la trahison du Corbeau circule déjà vers ceux qui comptent. Mara ne reviendra pas — mais le réseau qui l’a vendue est en cendres.

Tu refermes le terminal. Quelque part, une autre lumière rouge clignote. Il y a toujours un autre seuil.</p>
    <div class="rank">— FIN · Tu as terminé Terminal Noir —</div>
    <div class="modal-actions">
      <button class="btn primary" id="e-map">Revoir les chapitres</button>
      <button class="btn ghost" id="e-title">Écran titre</button>
    </div>`;
  $('#e-map').onclick = () => { modal.classList.remove('active'); openMap(); };
  $('#e-title').onclick = () => { modal.classList.remove('active'); refreshTitle(); show('title', { short: true }); };
}

// ---------------- Panneau objectifs (modale rapide) ----------------
$('#btn-objpanel').onclick = () => {
  const g = current.game, m = current.mission;
  const modal = $('#modal'), card = $('#modal-card');
  modal.classList.add('active');
  card.className = 'modal-card';
  card.innerHTML = `
    <h3 style="font-size:22px">${cleanTitle(m.title)}</h3>
    <div style="text-align:left;margin:14px 0">
      ${m.objectives.map((o) => `<div style="display:flex;gap:10px;padding:8px 0;border-bottom:1px solid var(--line)">
        <span style="color:${g.state.done[o.id] ? 'var(--ok-bright)' : 'var(--ink-faint)'}">${g.state.done[o.id] ? '✓' : '○'}</span>
        <span style="font-size:13px;color:${g.state.done[o.id] ? 'var(--ink-dim)' : 'var(--ink)'}">${o.label}</span></div>`).join('')}
    </div>
    <div class="modal-actions">
      <button class="btn ghost" id="op-hint"><span class="k">☾</span> Demander un indice (${g.state.hintsUsed}/${(m.hints || []).length})</button>
      <button class="btn primary" id="op-close">Reprendre</button>
    </div>`;
  $('#op-close').onclick = () => modal.classList.remove('active');
  $('#op-hint').onclick = () => { modal.classList.remove('active'); runCommand('indice'); inputEl.focus(); };
};

// ---------------- Barre de touches ----------------
function buildKeybar(m) {
  const perAct = {
    1: ['grep ', 'find ', 'exiftool ', 'base64 -d', 'valider '],
    2: ['nmap -sV ', 'john ', 'ssh ', 'sudo -l', 'valider '],
    3: ['curl ', '|', ';', '../', 'valider '],
    4: ['ps aux', 'ss -l', 'crontab -l', 'iptables ', 'kill ', 'rm '],
    5: ['cp ', 'sha256sum ', 'iptables ', 'kill ', '&&', 'valider '],
  };
  const keys = m.sandbox
    ? ['ls', 'cat ', 'grep ', 'find ', 'awk ', 'chmod ', '|', '>', 'aide', 'defis']
    : ['ls', 'cat ', 'objectif', 'indice', 'statut', ...(perAct[m.act] || [])];
  keybarEl.innerHTML = '';
  // tabulation / effacer
  const special = [{ t: '⌫', a: () => { inputEl.value = inputEl.value.slice(0, -1); inputEl.focus(); } },
                   { t: 'espace', a: () => { inputEl.value += ' '; inputEl.focus(); } }];
  for (const k of keys) {
    const b = document.createElement('button');
    b.textContent = k.trim();
    if (/valider|indice|objectif/.test(k)) b.className = 'hl';
    b.onclick = () => { insertAtCursor(k); inputEl.focus(); };
    keybarEl.appendChild(b);
  }
  for (const s of special) { const b = document.createElement('button'); b.textContent = s.t; b.onclick = s.a; keybarEl.appendChild(b); }
}
function insertAtCursor(text) {
  const el = inputEl; const s = el.selectionStart ?? el.value.length;
  el.value = el.value.slice(0, s) + text + el.value.slice(el.selectionEnd ?? s);
  const pos = s + text.length; el.setSelectionRange(pos, pos);
}

// ---------------- Entrée clavier ----------------
let histIdx = -1;
$('#term-run').onclick = submit;
$('#term-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); submit(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); navHist(-1); }
  else if (e.key === 'ArrowDown') { e.preventDefault(); navHist(1); }
});
function submit() {
  const v = inputEl.value;
  if (!v.trim()) return;
  runCommand(v);
  inputEl.value = '';
  histIdx = -1;
}
function navHist(dir) {
  const h = current.game.world.history;
  if (!h.length) return;
  if (histIdx === -1) histIdx = h.length;
  histIdx = Math.max(0, Math.min(h.length, histIdx + dir));
  inputEl.value = h[histIdx] || '';
  setTimeout(() => inputEl.setSelectionRange(inputEl.value.length, inputEl.value.length), 0);
}

// ---------------- Utilitaires d'affichage ----------------
function pushLine(html, kind = 'out', isHtml = false) {
  const div = document.createElement('div');
  div.className = 'ln ' + kind;
  if (isHtml) div.innerHTML = html; else div.innerHTML = html === '' ? '&nbsp;' : html;
  outEl.appendChild(div);
}
function scrollOut() { outEl.scrollTop = outEl.scrollHeight; }
function escapeHtml(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

let toastTimer;
function toast(text, icon = '✓', kind = '') {
  const t = $('#toast');
  t.className = 'toast ' + kind;
  t.querySelector('.i').textContent = icon;
  t.querySelector('.t').textContent = text;
  requestAnimationFrame(() => t.classList.add('show'));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 1900);
}

function computeScore(s) {
  let sc = 1000;
  sc -= s.trace * 4;
  sc -= s.hintsUsed * 60;
  sc -= Math.max(0, (100 - s.integrity)) * 3;
  const mins = (Date.now() - s.startedAt) / 60000;
  sc -= Math.max(0, mins - 3) * 15;
  return Math.max(50, Math.round(sc / 10) * 10);
}
function rankFor(score) {
  if (score >= 900) return 'OMBRE ABSOLUE ★★★';
  if (score >= 700) return 'SPECTRE ★★';
  if (score >= 450) return 'ROUACHE ★';
  return 'NOVICE';
}
const WINV = {
  a1m1: 'Le nom du traître est sorti de l’ombre.',
  a2m3: 'Root. Le Reliquaire est à toi.',
  a3m3: 'La clé du Sanctuaire est entre tes mains.',
  a4m2: 'Le parasite est réduit au silence.',
  a5m2: 'La Confrérie des Cendres brûle.',
};
function winVerdict(m) { return WINV[m.id] || 'Un seuil de plus franchi dans la nuit.'; }

const toRoman = (n) => ['', 'I', 'II', 'III', 'IV', 'V'][n] || n;
const cleanTitle = (t) => t.replace(/^ACTE[^·]*· /, '');
const shortObj = (l) => l.replace(/\s*\(.*?\)\s*/g, '').split(/[:—]/)[0].slice(0, 26);

// ---------------- Boot ----------------
refreshTitle();
refreshLearnBtn();
// icône animée (fleuron glitché) à la place du sigle de l'écran titre
const sigilEl = document.querySelector('#screen-title .sigil');
if (sigilEl) { sigilEl.innerHTML = fleuronSVG(76, '17px'); sigilEl.style.cssText = 'display:flex;justify-content:center;margin-bottom:10px;filter:drop-shadow(0 0 26px rgba(184,18,27,.45))'; }
// empêche le zoom double-tap sur mobile
document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
