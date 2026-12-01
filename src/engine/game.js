// Contrôleur de jeu : relie les missions au shell, gère Trace / Intégrité,
// les indices, la validation des réponses et les méta-commandes.
import { baseSystem } from './fs.js';
import { Shell } from './shell.js';
import { normalizeAnswer } from './util.js';
import { teachFor } from './teach.js';

export const META = ['objectif', 'objectifs', 'mission', 'indice', 'hint', 'valider', 'rep', 'statut', 'scan', 'carte', 'abandon', 'reprendre'];

export class Game {
  constructor(mission, opts = {}) {
    this.mission = mission;
    this.onEvent = opts.onEvent || (() => {});
    this.learn = opts.learn ?? false;      // mode Apprentissage (explications post-action)
    this.sandbox = !!mission.sandbox;
    this.state = {
      trace: 0,
      integrity: 100,
      hintsUsed: 0,
      answers: {},        // objectifId -> valeur validée
      flags: {},          // drapeaux posés par les objectifs/hooks
      done: {},           // objectifId -> true
      seenTeach: {},      // notions déjà expliquées
      startedAt: Date.now(),
      log: [],
      finished: false,
      failed: false,
      checkpointDone: {},
    };
    this.buildWorld();
  }

  buildWorld() {
    const m = this.mission;
    const host = m.host || 'nokturne';
    const user = m.user || 'nocturne';
    const users = m.users || [{ name: user, uid: 1000, gecos: 'Nocturne' }];
    const root = baseSystem(host, users, { motd: m.motd });
    const home = m.home || (user === 'root' ? '/root' : '/home/' + user);
    const w = {
      root, host, user, uid: users.find((u) => u.name === user)?.uid ?? (user === 'root' ? 0 : 1000),
      cwd: m.cwd || home, home,
      groups: m.groups || [user],
      env: { HOME: home, USER: user, PWD: m.cwd || home, SHELL: '/bin/bash', HOSTNAME: host, PATH: '/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin', LANG: 'fr_FR.UTF-8', ...(m.env || {}) },
      groupsAll: m.groups || [user],
      procTable: m.procTable ? JSON.parse(JSON.stringify(m.procTable)) : [],
      net: m.net || {},
      tools: {},
      sudo: m.sudo || {},
      firewall: [],
      history: [],
      lastCode: 0,
      hooks: {
        read: (d) => this.afterHook('read', d),
        write: (d) => this.afterHook('write', d),
        chmod: (d) => this.afterHook('chmod', d),
        chown: (d) => this.afterHook('chown', d),
        rm: (d) => this.afterHook('rm', d),
        kill: (d) => this.afterHook('kill', d),
        sudo: (d) => this.afterHook('sudo', d),
        crontab: (d) => this.afterHook('crontab', d),
        iptables: (d) => this.afterHook('iptables', d),
      },
      game: this,
    };
    this.world = w;
    this.shell = new Shell(w);
    // outils spécifiques (nmap, ssh, curl…) et systèmes de fichiers de mission
    m.setup?.(w, this);
    if (m.sudoLHint) w.sudo = { ...(w.sudo || {}), lHint: m.sudoLHint };
    // commandes propres à la mission : (args, world, game, shell) -> {out,err,code}
    if (m.commands) {
      for (const [name, fn] of Object.entries(m.commands)) {
        this.shell.commands[name] = (args) => fn(args, w, this, this.shell);
      }
    }
  }

  afterHook(ev, data) {
    this.mission.on?.[ev]?.(data, this.world, this);
  }

  raiseTrace(n, reason) {
    this.state.trace = Math.min(100, this.state.trace + n);
    if (n) this.onEvent({ type: 'meter', meter: 'trace', value: this.state.trace, delta: n, reason });
    if (this.state.trace >= 100 && !this.state.finished) this.fail('trace');
  }
  lowerTrace(n) {
    this.state.trace = Math.max(0, this.state.trace - n);
    this.onEvent({ type: 'meter', meter: 'trace', value: this.state.trace, delta: -n });
  }
  hurt(n, reason) {
    this.state.integrity = Math.max(0, this.state.integrity - n);
    this.onEvent({ type: 'meter', meter: 'integrity', value: this.state.integrity, delta: -n, reason });
    if (this.state.integrity <= 0 && !this.state.finished) this.fail('integrity');
  }

  fail(kind) {
    this.state.failed = true;
    this.state.finished = true;
    this.onEvent({ type: 'fail', kind });
  }

  // ---- Exécution d'une ligne saisie par le joueur ----
  exec(line) {
    line = line.replace(/\s+$/,'');
    if (!line.trim()) return { lines: [] };
    this.world.history.push(line);
    this.state.log.push(line);
    const [cmd, ...rest] = line.trim().split(/\s+/);
    const arg = rest.join(' ');

    if (META.includes(cmd)) return this.meta(cmd, arg, rest);

    // temps réel : certaines missions font monter la pression à chaque tour
    this.state.turn = (this.state.turn || 0) + 1;
    if (this.mission.onTurn && !this.state.finished) {
      const t = this.mission.onTurn(this.world, this, cmd, rest);
      if (t && t.message) this.onEvent({ type: 'pressure', text: t.message });
    }

    // coût de « bruit » éventuel selon la commande
    const noise = this.mission.noise?.(cmd, rest, this.world);
    if (noise) this.raiseTrace(noise.amount, noise.reason);

    const r = this.shell.run(line);
    if (r.clear) return { clear: true };
    const out = [];
    if (r.out) out.push({ kind: 'out', text: r.out.replace(/\n$/, '') });
    if (r.err) out.push({ kind: 'err', text: r.err.replace(/\n$/, '') });

    // explication pédagogique (mode Apprentissage) après une commande réussie
    if (this.learn && r.code === 0 && !META.includes(cmd)) {
      const tip = teachFor(line, this.world, r, this.state.seenTeach);
      if (tip) out.push({ kind: 'teach', text: '◆ ' + tip });
    }

    // le shell a modifié le monde : on réévalue les objectifs
    const prog = this.evaluate();
    return { lines: out, progress: prog, code: r.code };
  }

  meta(cmd, arg, rest) {
    const m = this.mission;
    const out = [];
    const line = (t, kind = 'sys') => out.push({ kind, text: t });
    switch (cmd) {
      case 'mission':
      case 'objectif':
      case 'objectifs': {
        line('▓ ' + m.title, 'title');
        if (m.brief) m.brief.split('\n').forEach((l) => line(l, 'lore'));
        line('');
        line('Objectifs :', 'sys');
        for (const o of m.objectives) {
          const done = this.state.done[o.id];
          line(`  [${done ? '✓' : ' '}] ${o.label}`, done ? 'ok' : 'sys');
        }
        break;
      }
      case 'indice':
      case 'hint': {
        const hints = m.hints || [];
        const i = this.state.hintsUsed;
        if (i >= hints.length) { line('Plus d’indice disponible. À toi de jouer.', 'warn'); break; }
        line('☾ Indice ' + (i + 1) + '/' + hints.length + ' : ' + hints[i], 'hint');
        this.state.hintsUsed++;
        this.raiseTrace(m.hintTrace ?? 0, 'indice');
        break;
      }
      case 'valider':
      case 'rep': {
        if (!arg) { line('Usage : valider <réponse>', 'warn'); break; }
        const res = this.submit(arg);
        res.forEach((l) => line(l.text, l.kind));
        break;
      }
      case 'statut': {
        line(`Trace ennemie : ${this.bar(this.state.trace)} ${this.state.trace}%`, this.state.trace > 66 ? 'err' : 'sys');
        line(`Intégrité     : ${this.bar(this.state.integrity)} ${this.state.integrity}%`, this.state.integrity < 34 ? 'err' : 'sys');
        line(`Indices       : ${this.state.hintsUsed}/${(m.hints || []).length}`, 'sys');
        break;
      }
      case 'scan': {
        if (m.scan) m.scan(this.world, this).forEach((t) => line(t, 'out'));
        else line('Rien à scanner ici. (commande propre à certaines missions)', 'warn');
        break;
      }
      case 'carte': { this.onEvent({ type: 'map' }); break; }
      case 'abandon': { this.onEvent({ type: 'abandon' }); break; }
      case 'reprendre': { line('Tape une commande pour continuer.', 'sys'); break; }
    }
    const prog = this.evaluate();
    return { lines: out, progress: prog };
  }

  submit(raw) {
    const m = this.mission;
    const norm = normalizeAnswer(raw);
    const out = [];
    for (const o of m.objectives) {
      if (!o.answer || this.state.done[o.id]) continue;
      const accepted = (o.answer.accept || []).map(normalizeAnswer);
      const ok = accepted.includes(norm) || (o.answer.test && o.answer.test(raw, norm, this.world));
      if (ok) {
        this.state.answers[o.id] = raw;
        this.state.done[o.id] = true;
        out.push({ kind: 'ok', text: '✓ ' + (o.answer.success || o.label) });
        this.evaluate();
        return out;
      }
    }
    out.push({ kind: 'err', text: '✗ « ' + raw + ' » ne correspond à aucune réponse attendue.' });
    this.raiseTrace(m.wrongTrace ?? 3, 'réponse erronée');
    return out;
  }

  // Réévalue tous les objectifs ; détecte l'achèvement de la mission.
  evaluate() {
    const m = this.mission;
    const newly = [];
    for (const o of m.objectives) {
      if (this.state.done[o.id]) continue;
      let done = false;
      if (o.check) { try { done = !!o.check(this.world, this.shell, this.state); } catch { done = false; } }
      else if (o.answer) done = !!this.state.done[o.id];
      if (done) { this.state.done[o.id] = true; newly.push(o); }
    }
    for (const o of newly) {
      this.onEvent({ type: 'objective', id: o.id, label: o.label });
      if (o.reward) o.reward(this.world, this);
    }
    const total = m.objectives.length;
    const doneCount = m.objectives.filter((o) => this.state.done[o.id]).length;
    if (!this.sandbox && total > 0 && doneCount === total && !this.state.finished) {
      this.state.finished = true;
      this.onEvent({ type: 'complete', mission: m.id });
    }
    return { done: doneCount, total };
  }

  bar(pct, width = 14) {
    const n = Math.round((pct / 100) * width);
    return '[' + '█'.repeat(n) + '·'.repeat(width - n) + ']';
  }
}
