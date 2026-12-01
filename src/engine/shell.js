// Shell simulé : parsing (pipes, redirections, &&/||/;, substitution), puis commandes.
import {
  normPath, getNode, splitPath, put, contentOf, can, modeString, sizeOf, walk, D, F,
} from './fs.js';
import {
  globToRegex, breToJs, safeRegex, pad, padL, b64enc, b64dec, fakeHash,
} from './util.js';

const RESET = '';

export class Shell {
  constructor(world) {
    this.w = world; // { root, host, user, cwd, home, groups, env, usersById, procTable, net, hooks }
  }

  get root() { return this.w.root; }
  get user() { return this.w.user; }
  get groups() { return this.w.groups || []; }

  resolve(p) { return normPath(this.w.cwd, p, this.w.home); }

  node(p) { return getNode(this.root, this.resolve(p)); }

  // ---- Lexer : découpe en respectant quotes, et repère les opérateurs ----
  // Chaque mot devient { t:'word', parts:[{text, q:null|'single'|'double'}] }.
  tokenize(line) {
    const toks = [];
    let i = 0, parts = [], cur = '', curq = null, had = false;
    const flush = () => { if (cur !== '' || curq !== null) { parts.push({ text: cur, q: curq }); cur = ''; curq = null; } };
    const push = () => { flush(); if (had || parts.length) { toks.push({ t: 'word', parts }); parts = []; had = false; } };
    let q = null;
    while (i < line.length) {
      const c = line[i];
      if (q) {
        if (c === q) { flush(); q = null; i++; continue; }
        if (q === '"' && c === '\\' && '"\\$`'.includes(line[i + 1])) { cur += line[++i]; i++; continue; }
        cur += c; i++; continue;
      }
      if (c === '"' || c === "'") { flush(); q = c; curq = c === "'" ? 'single' : 'double'; had = true; i++; continue; }
      if (c === '\\') { cur += line[i + 1] ?? ''; i += 2; continue; }
      if (c === ' ' || c === '\t') { push(); i++; continue; }
      if (c === '|' && line[i + 1] === '|') { push(); toks.push({ t: 'op', v: '||' }); i += 2; continue; }
      if (c === '&' && line[i + 1] === '&') { push(); toks.push({ t: 'op', v: '&&' }); i += 2; continue; }
      if (c === '|') { push(); toks.push({ t: 'op', v: '|' }); i++; continue; }
      if (c === ';') { push(); toks.push({ t: 'op', v: ';' }); i++; continue; }
      if (c === '>' && line[i + 1] === '>') { push(); toks.push({ t: 'op', v: '>>' }); i += 2; continue; }
      if (c === '>') { push(); toks.push({ t: 'op', v: '>' }); i++; continue; }
      if (c === '<') { push(); toks.push({ t: 'op', v: '<' }); i++; continue; }
      cur += c; i++;
    }
    if (q) throw new Error('guillemet non fermé');
    push();
    // valeur « brute » pour les opérateurs de redirection (nom de fichier)
    for (const t of toks) if (t.t === 'word') t.v = t.parts.map((p) => this.expandPart(p).join('')).join('');
    return toks;
  }

  expandVar(s) {
    s = s.replace(/\$\{(\w+)\}|\$(\w+)/g, (m, a, b) => {
      const k = a || b;
      if (k === '?') return String(this.w.lastCode ?? 0);
      return this.w.env[k] ?? '';
    });
    return s.replace(/\$\?/g, String(this.w.lastCode ?? 0));
  }

  expandPart(part) {
    if (part.q === 'single') return [part.text];           // littéral : ni $ ni glob
    let s = this.expandVar(part.text);
    if (part.q === 'double') return [s];                    // $ oui, glob non
    return [s];
  }

  // Développe un token-mot complet en argv (gère ~, $VAR, globs selon le quoting).
  expand(tok) {
    const parts = typeof tok === 'string' ? [{ text: tok, q: null }] : tok.parts;
    let s = '';
    let globbable = false;
    for (const p of parts) {
      if (p.q === 'single') { s += p.text; continue; }
      const v = this.expandVar(p.text);
      s += v;
      if (p.q !== 'double' && /[*?]/.test(p.text)) globbable = true; // seul le non-quoté peut globber
    }
    if (s === '~' || s.startsWith('~/')) s = this.w.home + s.slice(1);
    if (globbable && /[*?]/.test(s)) {
      const matches = this.globExpand(s);
      if (matches.length) return matches;
    }
    return [s];
  }

  globExpand(pattern) {
    const abs = pattern.startsWith('/') ? pattern : this.w.cwd + '/' + pattern;
    const parts = abs.split('/').filter(Boolean);
    let dirs = ['/'];
    for (let k = 0; k < parts.length; k++) {
      const seg = parts[k];
      const next = [];
      for (const d of dirs) {
        const node = getNode(this.root, d);
        if (!node || node.type !== 'dir') continue;
        if (/[*?]/.test(seg)) {
          const re = globToRegex(seg);
          for (const name of Object.keys(node.children).sort()) {
            if (name.startsWith('.') && !seg.startsWith('.')) continue;
            if (re.test(name)) next.push(d === '/' ? '/' + name : d + '/' + name);
          }
        } else {
          next.push(d === '/' ? '/' + seg : d + '/' + seg);
        }
      }
      dirs = next;
    }
    return dirs
      .filter((p) => getNode(this.root, p))
      .map((p) => (pattern.startsWith('/') ? p : this.relTo(p)));
  }

  relTo(abs) {
    if (abs === this.w.cwd) return '.';
    const base = this.w.cwd === '/' ? '/' : this.w.cwd + '/';
    return abs.startsWith(base) ? abs.slice(base.length) : abs;
  }

  // ---- Exécution d'une ligne complète ----
  run(line) {
    line = line.replace(/\r/g, '');
    // substitution de commande $(...) et `...`
    line = this.subst(line);
    let toks;
    try { toks = this.tokenize(line); } catch (e) { return { out: '', err: e.message, code: 2 }; }
    // découpe par ; && ||
    const segs = [];
    let cur = [], joiner = null;
    for (const t of toks) {
      if (t.t === 'op' && (t.v === ';' || t.v === '&&' || t.v === '||')) {
        segs.push({ toks: cur, joiner }); cur = []; joiner = t.v;
      } else cur.push(t);
    }
    segs.push({ toks: cur, joiner });
    let out = '', err = '', code = 0, prev = null;
    for (const s of segs) {
      if (prev === '&&' && code !== 0) { prev = s.joinerNext; continue; }
      if (prev === '||' && code === 0) { prev = s.joinerNext; continue; }
      if (!s.toks.length) { prev = this.peekJoiner(segs, s); continue; }
      const r = this.runPipeline(s.toks);
      out += r.out;
      if (r.err) err += r.err;
      code = r.code;
      this.w.lastCode = code;
      prev = this.nextJoiner(segs, s);
    }
    return { out, err, code };
  }

  nextJoiner(segs, s) {
    const i = segs.indexOf(s);
    return segs[i + 1] ? segs[i + 1].joiner : null;
  }
  peekJoiner(segs, s) { return this.nextJoiner(segs, s); }

  subst(line) {
    const re = /\$\(([^()]*)\)|`([^`]*)`/;
    let m, guard = 0;
    while ((m = re.exec(line)) && guard++ < 20) {
      const inner = m[1] ?? m[2];
      const r = this.run(inner);
      line = line.slice(0, m.index) + r.out.replace(/\n+$/,'').replace(/\n/g, ' ') + line.slice(m.index + m[0].length);
    }
    return line;
  }

  runPipeline(toks) {
    // sépare par |
    const stages = [];
    let cur = [];
    for (const t of toks) {
      if (t.t === 'op' && t.v === '|') { stages.push(cur); cur = []; }
      else cur.push(t);
    }
    stages.push(cur);
    let input = '';
    let out = '', err = '', code = 0;
    for (let si = 0; si < stages.length; si++) {
      const r = this.runSimple(stages[si], input, si > 0);
      input = r.out;
      err += r.err || '';
      code = r.code;
      if (si === stages.length - 1) out = r.out;
    }
    return { out, err, code };
  }

  runSimple(toks, stdin, piped) {
    // extraire redirections
    let redir = null, redirAppend = false, infile = null;
    const words = [];
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i];
      if (t.t === 'op' && (t.v === '>' || t.v === '>>')) {
        redir = toks[++i]?.v; redirAppend = t.v === '>>';
      } else if (t.t === 'op' && t.v === '<') {
        infile = toks[++i]?.v;
      } else if (t.t === 'word') words.push(t);
    }
    // expansion
    let argv = [];
    for (const wd of words) argv.push(...this.expand(wd));
    if (!argv.length) return { out: '', err: '', code: 0 };

    if (infile) {
      const n = this.node(infile);
      if (!n || n.type !== 'file') return { out: '', err: `${infile}: fichier introuvable`, code: 1 };
      if (!can(n, this.user, 'r', this.groups)) return { out: '', err: `${infile}: Permission non accordée`, code: 1 };
      stdin = contentOf(n, this.w);
    }

    const cmd = argv[0];
    const args = argv.slice(1);
    let res;
    const fn = this.commands[cmd];
    if (fn) {
      try { res = fn.call(this, args, stdin ?? '', { piped }); }
      catch (e) { res = { out: '', err: `${cmd}: ${e.message}`, code: 1 }; }
    } else if (this.resolveBin(cmd)) {
      res = { out: '', err: `${cmd}: commande reconnue mais non implémentée dans ce terminal`, code: 127 };
    } else {
      res = { out: '', err: `${cmd}: commande introuvable`, code: 127 };
    }
    res.out ??= ''; res.err ??= ''; res.code ??= 0;

    if (redir) {
      const abs = this.resolve(redir);
      const [dir, name] = splitPath(abs);
      const dnode = getNode(this.root, dir);
      if (!dnode || dnode.type !== 'dir') return { out: '', err: `${redir}: dossier introuvable`, code: 1 };
      if (!can(dnode, this.user, 'w', this.groups)) return { out: '', err: `${redir}: Permission non accordée`, code: 1 };
      const existing = dnode.children[name];
      if (existing && existing.type === 'file' && !can(existing, this.user, 'w', this.groups))
        return { out: '', err: `${redir}: Permission non accordée`, code: 1 };
      const prevC = existing ? contentOf(existing, this.w) : '';
      const data = (redirAppend ? prevC : '') + res.out;
      dnode.children[name] = F(data, { owner: this.user, group: this.user, mode: existing?.mode ?? 0o644 });
      this.fire('write', { path: abs, data });
      return { out: '', err: res.err, code: res.code };
    }
    return res;
  }

  resolveBin(cmd) {
    for (const p of ['/bin/', '/usr/bin/', '/usr/local/bin/', '/sbin/', '/usr/sbin/']) {
      const n = getNode(this.root, p + cmd);
      if (n) return p + cmd;
    }
    return null;
  }

  fire(ev, data) { this.w.hooks?.[ev]?.(data, this); }

  // ====================== COMMANDES ======================
  get commands() {
    if (this._cmds) return this._cmds;
    const S = this;
    const ok = (out = '') => ({ out, err: '', code: 0 });
    const errc = (err, code = 1) => ({ out: '', err, code });

    const lines = (s) => (s === '' ? [] : s.replace(/\n$/, '').split('\n'));

    this._cmds = {
      help() {
        return ok(
          [
            'Terminal — commandes utiles disponibles :',
            '  ls cat cd pwd find grep head tail wc sort uniq cut tr sed awk',
            '  chmod chown mv cp rm mkdir touch echo tee strings file xxd base64',
            '  sha256sum nmap ssh curl whois dig nslookup netstat ss ps kill',
            '  john crontab sudo exiftool tar nc iptables whoami id uname env',
            '',
            "Spécifiques à la mission : « objectif », « indice », « scan », « valider <réponse> ».",
            'Tape « man <cmd> » pour un rappel court.',
          ].join('\n')
        );
      },
      man(a) {
        const M = {
          grep: 'grep MOTIF FICHIER — filtre les lignes. -i insensible casse, -r récursif, -n n° de ligne, -v inverse, -o montre la correspondance, -E regex étendue, -c compte.',
          find: "find CHEMIN -name MOTIF -type f|d -perm MODE -user NOM — recherche. Ex : find / -perm -4000 -type f (binaires SUID).",
          chmod: 'chmod MODE FICHIER — change les droits. Ex : chmod 600 clef, chmod u+x script, chmod -R 750 dossier.',
          nmap: 'nmap [-sV] [-p PORTS] CIBLE — scan de ports. -sV détecte les services/versions, -p liste les ports.',
          ssh: 'ssh user@hote — connexion distante. Nécessite parfois une clef : ssh -i clef user@hote.',
          john: 'john --wordlist=LISTE FICHIER — casse des empreintes de mots de passe à partir d’un dictionnaire.',
          base64: 'base64 [-d] — encode, ou décode avec -d.',
          exiftool: 'exiftool IMAGE — lit les métadonnées (EXIF) : GPS, appareil, auteur, date.',
          sed: "sed 's/A/B/g' — substitution. sed -n '2,5p' affiche les lignes 2 à 5.",
          awk: "awk -F: '{print $1}' — découpe par séparateur (-F) et affiche des champs.",
          iptables: 'iptables -A INPUT -s IP -j DROP — ajoute une règle de pare-feu (ici, bloque une IP).',
          crontab: 'crontab -l liste les tâches planifiées de l’utilisateur ; -r les supprime.',
        };
        return ok(M[a[0]] ?? `Pas de page pour « ${a[0] ?? ''} ». Tape « help ».`);
      },

      pwd() { return ok(S.w.cwd + '\n'); },
      whoami() { return ok(S.user + '\n'); },
      hostname() { return ok(S.w.host + '\n'); },
      uname(a) {
        if (a.includes('-a')) return ok(`Nyx ${S.w.host} 6.9.0-nyx #1 SMP x86_64 GNU/Linux\n`);
        return ok('Nyx\n');
      },
      id() {
        const uid = S.w.uid ?? 1000;
        const gs = [S.user, ...S.groups].filter((v, i, a) => a.indexOf(v) === i);
        return ok(`uid=${uid}(${S.user}) gid=${uid}(${S.user}) groups=${gs.map((g, i) => `${uid + i}(${g})`).join(',')}\n`);
      },
      echo(a) {
        let arr = a, nl = true;
        if (arr[0] === '-n') { nl = false; arr = arr.slice(1); }
        return ok(arr.join(' ') + (nl ? '\n' : ''));
      },
      env() {
        return ok(Object.entries(S.w.env).map(([k, v]) => `${k}=${v}`).join('\n') + '\n');
      },
      date() { return ok('Sam 21 nov 2026 23:13:07 GMT\n'); },
      clear() { return { out: '', err: '', code: 0, clear: true }; },
      history() { return ok((S.w.history || []).map((h, i) => padL(i + 1, 5) + '  ' + h).join('\n') + '\n'); },
      which(a) {
        const p = S.resolveBin(a[0]);
        return p ? ok(p + '\n') : errc('', 1);
      },
      exit() {
        const st = S.w.sshStack;
        if (st && st.length) {
          const prev = st.pop();
          Object.assign(S.w, prev);
          S.fire('ssh-exit', { host: S.w.host });
          return ok('déconnexion.\n');
        }
        return ok('');
      },
      logout(a, s, c) { return this.exit(a, s, c); },

      cd(a) {
        const target = a[0] || S.w.home;
        const abs = S.resolve(target);
        const n = getNode(S.root, abs);
        if (!n) return errc(`cd: ${target}: Aucun fichier ou dossier de ce type`, 1);
        if (n.type !== 'dir') return errc(`cd: ${target}: N’est pas un dossier`, 1);
        if (!can(n, S.user, 'x', S.groups)) return errc(`cd: ${target}: Permission non accordée`, 1);
        S.w.cwd = abs;
        S.w.env.PWD = abs;
        return ok('');
      },

      ls(a) {
        const flags = a.filter((x) => x.startsWith('-')).join('');
        let paths = a.filter((x) => !x.startsWith('-'));
        if (!paths.length) paths = ['.'];
        const long = flags.includes('l');
        const all = flags.includes('a');
        const recur = flags.includes('R');
        const out = [];
        const listDir = (abs, node, header) => {
          if (header) out.push(abs + ':');
          const names = Object.keys(node.children);
          if (all) names.unshift('.', '..');
          names.sort((x, y) => x.replace(/^\./, '').localeCompare(y.replace(/^\./, '')));
          const visible = names.filter((n) => all || !n.startsWith('.'));
          if (long) {
            out.push('total ' + visible.length);
            for (const name of visible) {
              const cn = name === '.' ? node : name === '..' ? getNode(S.root, splitPath(abs)[0]) || node : node.children[name];
              out.push(
                [
                  modeString(cn),
                  padL(cn.type === 'dir' ? Object.keys(cn.children).length + 2 : 1, 2),
                  pad(cn.owner, 8),
                  pad(cn.group, 8),
                  padL(sizeOf(cn, S.w), 7),
                  cn.mtime,
                  cn.type === 'dir' ? name + '/' : name,
                ].join(' ')
              );
            }
          } else {
            out.push(visible.map((n) => (node.children[n]?.type === 'dir' ? n + '/' : n)).join('  '));
          }
          if (recur) {
            for (const name of visible) {
              const cn = node.children[name];
              if (cn && cn.type === 'dir' && can(cn, S.user, 'r', S.groups))
                listDir(abs === '/' ? '/' + name : abs + '/' + name, cn, true);
            }
          }
        };
        for (const p of paths) {
          const abs = S.resolve(p);
          const node = getNode(S.root, abs);
          if (!node) { out.push(`ls: ${p}: Aucun fichier ou dossier de ce type`); continue; }
          if (node.type === 'file') { out.push(long ? [modeString(node), pad(node.owner, 8), padL(sizeOf(node, S.w), 7), node.mtime, p].join(' ') : p); continue; }
          if (!can(node, S.user, 'r', S.groups)) { out.push(`ls: ${p}: Permission non accordée`); continue; }
          listDir(abs, node, paths.length > 1 || recur);
        }
        return ok(out.join('\n') + '\n');
      },

      cat(a, stdin) {
        if (!a.length) return ok(stdin);
        const out = [];
        let code = 0;
        for (const p of a) {
          const n = S.node(p);
          if (!n) { out.push(`cat: ${p}: Aucun fichier ou dossier de ce type`); code = 1; continue; }
          if (n.type === 'dir') { out.push(`cat: ${p}: est un dossier`); code = 1; continue; }
          if (!can(n, S.user, 'r', S.groups)) { out.push(`cat: ${p}: Permission non accordée`); code = 1; continue; }
          S.fire('read', { path: S.resolve(p), node: n });
          out.push(contentOf(n, S.w));
        }
        let s = out.join('\n');
        if (!s.endsWith('\n')) s += '\n';
        return { out: s, err: '', code };
      },
      less(a, stdin, c) { return this.cat(a, stdin, c); },
      more(a, stdin, c) { return this.cat(a, stdin, c); },

      head(a, stdin) {
        let n = 10, files = [];
        for (let i = 0; i < a.length; i++) {
          if (a[i] === '-n') n = +a[++i];
          else if (/^-\d+$/.test(a[i])) n = +a[i].slice(1);
          else files.push(a[i]);
        }
        const src = files.length ? contentOf(S.node(files[0]) || {}, S.w) : stdin;
        return ok(lines(src).slice(0, n).join('\n') + '\n');
      },
      tail(a, stdin) {
        let n = 10, files = [];
        for (let i = 0; i < a.length; i++) {
          if (a[i] === '-n') n = +a[++i];
          else if (/^-\d+$/.test(a[i])) n = +a[i].slice(1);
          else if (a[i] === '-f') {} else files.push(a[i]);
        }
        const src = files.length ? contentOf(S.node(files[0]) || {}, S.w) : stdin;
        const L = lines(src);
        return ok(L.slice(Math.max(0, L.length - n)).join('\n') + '\n');
      },
      wc(a, stdin) {
        const flags = a.filter((x) => x.startsWith('-')).join('');
        const files = a.filter((x) => !x.startsWith('-'));
        const src = files.length ? contentOf(S.node(files[0]) || {}, S.w) : stdin;
        const l = src === '' ? 0 : src.replace(/\n$/, '').split('\n').length;
        const wds = src.trim() ? src.trim().split(/\s+/).length : 0;
        const ch = src.length;
        if (flags.includes('l')) return ok(`${l}${files[0] ? ' ' + files[0] : ''}\n`);
        if (flags.includes('w')) return ok(`${wds}\n`);
        if (flags.includes('c')) return ok(`${ch}\n`);
        return ok(`${padL(l, 7)} ${padL(wds, 7)} ${padL(ch, 7)}${files[0] ? ' ' + files[0] : ''}\n`);
      },

      grep(a, stdin) {
        let i = 0, flags = { i: false, r: false, n: false, v: false, o: false, E: false, c: false, l: false, w: false };
        while (a[i] && a[i].startsWith('-') && a[i] !== '-') {
          for (const ch of a[i].slice(1)) if (ch in flags) flags[ch] = true;
          i++;
        }
        const pattern = a[i++];
        if (pattern === undefined) return errc('grep: motif manquant', 2);
        const files = a.slice(i);
        let src = breToJs(pattern);
        if (flags.w) src = `\\b(?:${src})\\b`;
        const re = safeRegex(src, flags.i ? 'gi' : 'g');
        const out = [];
        let matched = false, count = 0;
        const scanText = (text, label) => {
          const L = lines(text);
          L.forEach((line, idx) => {
            re.lastIndex = 0;
            const hit = re.test(line);
            if (hit !== flags.v) {
              matched = true; count++;
              if (flags.l) { if (!out.includes(label)) out.push(label); return; }
              let prefix = label ? label + ':' : '';
              if (flags.n) prefix += idx + 1 + ':';
              if (flags.o && !flags.v) {
                re.lastIndex = 0; let m;
                while ((m = re.exec(line))) { out.push(prefix + m[0]); if (!m[0]) re.lastIndex++; }
              } else out.push(prefix + line);
            }
          });
        };
        const scanTree = (abs, label) => {
          const node = getNode(S.root, abs);
          if (!node) { out.push(`grep: ${label}: Aucun fichier ou dossier de ce type`); return; }
          if (node.type === 'dir') {
            if (!flags.r) { out.push(`grep: ${label}: est un dossier`); return; }
            for (const name of Object.keys(node.children).sort())
              scanTree(abs + '/' + name, (label ? label + '/' : '') + name);
          } else {
            if (!can(node, S.user, 'r', S.groups)) return;
            scanText(contentOf(node, S.w), files.length > 1 || flags.r ? label : '');
          }
        };
        if (!files.length) scanText(stdin, '');
        else for (const f of files) {
          if (flags.r) scanTree(S.resolve(f), f);
          else {
            const n = S.node(f);
            if (!n) { out.push(`grep: ${f}: Aucun fichier ou dossier de ce type`); continue; }
            if (n.type === 'dir') { out.push(`grep: ${f}: est un dossier`); continue; }
            scanText(contentOf(n, S.w), files.length > 1 ? f : '');
          }
        }
        if (flags.c) return ok(String(count) + '\n');
        return { out: out.length ? out.join('\n') + '\n' : '', err: '', code: matched ? 0 : 1 };
      },

      find(a) {
        const start = a[0] && !a[0].startsWith('-') ? a[0] : '.';
        const opts = {};
        for (let i = 0; i < a.length; i++) {
          if (a[i] === '-name') opts.name = a[++i];
          else if (a[i] === '-iname') { opts.name = a[++i]; opts.iname = true; }
          else if (a[i] === '-type') opts.type = a[++i];
          else if (a[i] === '-perm') opts.perm = a[++i];
          else if (a[i] === '-user') opts.user = a[++i];
          else if (a[i] === '-maxdepth') opts.maxdepth = +a[++i];
          else if (a[i] === '-size') opts.size = a[++i];
        }
        const base = S.resolve(start);
        const out = [];
        const nameRe = opts.name ? globToRegex(opts.iname ? opts.name.toLowerCase() : opts.name) : null;
        const matchPerm = (node) => {
          if (!opts.perm) return true;
          let p = opts.perm, want = 0;
          const neg = p.startsWith('-'); if (neg) p = p.slice(1);
          want = parseInt(p, 8);
          return neg ? (node.mode & want) === want : (node.mode & 0o7777) === want;
        };
        walk(S.root, base, (abs, node) => {
          const name = abs.split('/').pop() || '/';
          if (nameRe && !nameRe.test(opts.iname ? name.toLowerCase() : name)) return;
          if (opts.type === 'f' && node.type !== 'file') return;
          if (opts.type === 'd' && node.type !== 'dir') return;
          if (opts.user && node.owner !== opts.user) return;
          if (!matchPerm(node)) return;
          if (opts.maxdepth !== undefined) {
            const depth = abs === base ? 0 : abs.slice(base.length).split('/').filter(Boolean).length;
            if (depth > opts.maxdepth) return;
          }
          out.push(abs);
        }, S.user, S.groups);
        return ok(out.join('\n') + (out.length ? '\n' : ''));
      },

      sort(a, stdin) {
        const flags = a.filter((x) => x.startsWith('-')).join('');
        const files = a.filter((x) => !x.startsWith('-'));
        const src = files.length ? contentOf(S.node(files[0]) || {}, S.w) : stdin;
        let L = lines(src);
        if (flags.includes('n')) L.sort((x, y) => parseFloat(x) - parseFloat(y));
        else L.sort();
        if (flags.includes('r')) L.reverse();
        if (flags.includes('u')) L = L.filter((v, i) => L.indexOf(v) === i);
        return ok(L.join('\n') + '\n');
      },
      uniq(a, stdin) {
        const flags = a.filter((x) => x.startsWith('-')).join('');
        const files = a.filter((x) => !x.startsWith('-'));
        const src = files.length ? contentOf(S.node(files[0]) || {}, S.w) : stdin;
        const L = lines(src);
        const out = [];
        let last = null, count = 0;
        for (const line of L) {
          if (line === last) count++;
          else { if (last !== null) out.push(flags.includes('c') ? padL(count, 7) + ' ' + last : last); last = line; count = 1; }
        }
        if (last !== null) out.push(flags.includes('c') ? padL(count, 7) + ' ' + last : last);
        return ok(out.join('\n') + '\n');
      },
      cut(a, stdin) {
        let delim = '\t', fields = null, chars = null, files = [];
        for (let i = 0; i < a.length; i++) {
          if (a[i].startsWith('-d')) delim = a[i].length > 2 ? a[i].slice(2) : a[++i];
          else if (a[i].startsWith('-f')) fields = (a[i].length > 2 ? a[i].slice(2) : a[++i]);
          else if (a[i].startsWith('-c')) chars = (a[i].length > 2 ? a[i].slice(2) : a[++i]);
          else files.push(a[i]);
        }
        const src = files.length ? contentOf(S.node(files[0]) || {}, S.w) : stdin;
        const parseRanges = (spec) => spec.split(',').map((r) => r.split('-').map((x) => x === '' ? null : +x));
        const out = lines(src).map((line) => {
          if (fields) {
            const parts = line.split(delim);
            const rs = parseRanges(fields);
            const sel = [];
            for (const [s, e] of rs) {
              const from = (s ?? 1) - 1, to = (e ?? s ?? parts.length);
              for (let k = from; k < to && k < parts.length; k++) sel.push(parts[k]);
            }
            return sel.join(delim);
          }
          if (chars) {
            const rs = parseRanges(chars);
            let sel = '';
            for (const [s, e] of rs) sel += line.slice((s ?? 1) - 1, e ?? s);
            return sel;
          }
          return line;
        });
        return ok(out.join('\n') + '\n');
      },
      tr(a, stdin) {
        if (a[0] === '-d') {
          const set = a[1] || '';
          return ok(stdin.split('').filter((c) => !set.includes(c)).join(''));
        }
        const from = a[0] || '', to = a[1] || '';
        const exp = (s) => s.replace(/(.)-(.)/g, (m, x, y) => {
          let r = ''; for (let c = x.charCodeAt(0); c <= y.charCodeAt(0); c++) r += String.fromCharCode(c); return r;
        });
        const F2 = exp(from), T2 = exp(to);
        return ok(stdin.split('').map((c) => { const i = F2.indexOf(c); return i >= 0 ? (T2[i] ?? T2[T2.length - 1] ?? '') : c; }).join(''));
      },
      sed(a, stdin) {
        let script = null, quiet = false, files = [];
        for (let i = 0; i < a.length; i++) {
          if (a[i] === '-n') quiet = true;
          else if (a[i] === '-e') script = a[++i];
          else if (!script && !a[i].startsWith('-')) script = a[i];
          else files.push(a[i]);
        }
        const src = files.length ? contentOf(S.node(files[0]) || {}, S.w) : stdin;
        const L = lines(src);
        let m;
        if ((m = /^s(.)(.*?)\1(.*?)\1([gip]*)$/.exec(script || ''))) {
          const [, , pat, rep, fl] = m;
          const re = safeRegex(breToJs(pat), fl.includes('g') ? (fl.includes('i') ? 'gi' : 'g') : (fl.includes('i') ? 'i' : ''));
          const rep2 = rep.replace(/\\(\d)/g, '$$$1').replace(/&/g, '$$&');
          return ok(L.map((x) => x.replace(re, rep2)).join('\n') + '\n');
        }
        if ((m = /^(\d+),(\d+)p$/.exec(script || ''))) {
          return ok(L.slice(+m[1] - 1, +m[2]).join('\n') + '\n');
        }
        if ((m = /^(\d+)p$/.exec(script || ''))) return ok((L[+m[1] - 1] ?? '') + '\n');
        if ((m = /^(\d+)d$/.exec(script || ''))) { L.splice(+m[1] - 1, 1); return ok(L.join('\n') + '\n'); }
        return ok(src);
      },
      awk(a, stdin) {
        let delim = ' ', prog = null, files = [];
        for (let i = 0; i < a.length; i++) {
          if (a[i].startsWith('-F')) delim = a[i].length > 2 ? a[i].slice(2) : a[++i];
          else if (prog === null) prog = a[i];
          else files.push(a[i]);
        }
        const src = files.length ? contentOf(S.node(files[0]) || {}, S.w) : stdin;
        const splitRe = delim === ' ' ? /\s+/ : new RegExp(delim.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
        let cond = null, action = prog;
        let mm = /^\/(.*?)\/\s*\{(.*)\}$/.exec(prog || '');
        if (mm) { cond = safeRegex(mm[1]); action = '{' + mm[2] + '}'; }
        else { mm = /^\/(.*?)\/$/.exec(prog || ''); if (mm) { cond = safeRegex(mm[1]); action = '{print}'; } }
        const out = [];
        lines(src).forEach((line, idx) => {
          if (cond && !cond.test(line)) return;
          const f = line.trim() === '' ? [''] : line.trim().split(splitRe);
          const body = (action || '{print}').replace(/^\{|\}$/g, '').trim();
          const pm = /^print\s*(.*)$/.exec(body);
          if (pm) {
            const expr = pm[1].trim();
            if (!expr || expr === '$0') out.push(line);
            else {
              const parts = expr.split(',').map((p) => {
                p = p.trim();
                return p.replace(/\$(\d+)/g, (m2, n) => (n === '0' ? line : f[+n - 1] ?? '')).replace(/NR/g, idx + 1).replace(/NF/g, f.length).replace(/^"|"$/g, '');
              });
              out.push(parts.join(' '));
            }
          }
        });
        return ok(out.join('\n') + '\n');
      },

      mkdir(a) {
        const rec = a.includes('-p');
        const targets = a.filter((x) => !x.startsWith('-'));
        for (const t of targets) {
          const abs = S.resolve(t);
          const [dir, name] = splitPath(abs);
          let dnode = getNode(S.root, dir);
          if (!dnode && rec) { put(S.root, dir, D({}, { owner: S.user, group: S.user })); dnode = getNode(S.root, dir); }
          if (!dnode) return errc(`mkdir: ${t}: dossier parent introuvable`, 1);
          if (!can(dnode, S.user, 'w', S.groups)) return errc(`mkdir: ${t}: Permission non accordée`, 1);
          if (dnode.children[name]) { if (!rec) return errc(`mkdir: ${t}: Le fichier existe`, 1); continue; }
          dnode.children[name] = D({}, { owner: S.user, group: S.user });
        }
        return ok('');
      },
      touch(a) {
        for (const t of a.filter((x) => !x.startsWith('-'))) {
          const abs = S.resolve(t);
          const [dir, name] = splitPath(abs);
          const dnode = getNode(S.root, dir);
          if (!dnode) return errc(`touch: ${t}: dossier introuvable`, 1);
          if (!dnode.children[name]) {
            if (!can(dnode, S.user, 'w', S.groups)) return errc(`touch: ${t}: Permission non accordée`, 1);
            dnode.children[name] = F('', { owner: S.user, group: S.user });
          }
        }
        return ok('');
      },
      rm(a) {
        const rec = a.some((x) => /^-\w*[rR]/.test(x));
        const force = a.some((x) => /^-\w*f/.test(x));
        const targets = a.filter((x) => !x.startsWith('-'));
        for (const t of targets) {
          const abs = S.resolve(t);
          const [dir, name] = splitPath(abs);
          const dnode = getNode(S.root, dir);
          const node = dnode?.children[name];
          if (!node) { if (force) continue; return errc(`rm: ${t}: Aucun fichier ou dossier de ce type`, 1); }
          if (node.type === 'dir' && !rec) return errc(`rm: ${t}: est un dossier`, 1);
          if (!can(dnode, S.user, 'w', S.groups)) return errc(`rm: ${t}: Permission non accordée`, 1);
          delete dnode.children[name];
          S.fire('rm', { path: abs });
        }
        return ok('');
      },
      cp(a) {
        const args = a.filter((x) => !x.startsWith('-'));
        const src = S.node(args[0]);
        if (!src) return errc(`cp: ${args[0]}: Aucun fichier de ce type`, 1);
        if (!can(src, S.user, 'r', S.groups)) return errc(`cp: ${args[0]}: Permission non accordée`, 1);
        const absD = S.resolve(args[1]);
        let [dir, name] = splitPath(absD);
        let dnode = getNode(S.root, absD);
        if (dnode && dnode.type === 'dir') { name = args[0].split('/').pop(); dnode = getNode(S.root, absD); }
        else dnode = getNode(S.root, dir);
        if (!dnode) return errc('cp: destination introuvable', 1);
        if (!can(dnode, S.user, 'w', S.groups)) return errc(`cp: ${args[1]}: Permission non accordée`, 1);
        dnode.children[name] = JSON.parse(JSON.stringify({ ...src, owner: S.user, group: S.user }));
        return ok('');
      },
      mv(a) {
        const args = a.filter((x) => !x.startsWith('-'));
        const absS = S.resolve(args[0]);
        const [sdir, sname] = splitPath(absS);
        const sdn = getNode(S.root, sdir);
        const node = sdn?.children[sname];
        if (!node) return errc(`mv: ${args[0]}: Aucun fichier de ce type`, 1);
        if (!can(sdn, S.user, 'w', S.groups)) return errc(`mv: ${args[0]}: Permission non accordée`, 1);
        let absD = S.resolve(args[1]);
        let dnode = getNode(S.root, absD);
        let name;
        if (dnode && dnode.type === 'dir') { name = sname; }
        else { const [dir, nm] = splitPath(absD); dnode = getNode(S.root, dir); name = nm; }
        if (!dnode) return errc('mv: destination introuvable', 1);
        if (!can(dnode, S.user, 'w', S.groups)) return errc(`mv: ${args[1]}: Permission non accordée`, 1);
        dnode.children[name] = node;
        delete sdn.children[sname];
        return ok('');
      },

      chmod(a) {
        let rec = false;
        const rest = [];
        for (const x of a) {
          if (x === '-R' || x === '--recursive') rec = true;
          else if (x === '-v' || x === '-c' || x === '-f' || x === '--silent') {}
          else rest.push(x); // le mode symbolique (-s, +x…) reste ici
        }
        const modeArg = rest[0];
        const targets = rest.slice(1);
        if (!modeArg || !targets.length) return errc('chmod: usage : chmod MODE FICHIER', 1);
        const apply = (node) => {
          if (/^[0-7]{3,4}$/.test(modeArg)) { node.mode = parseInt(modeArg, 8); return true; }
          const m = /^([ugoa]*)([+-=])([rwxst]*)$/.exec(modeArg);
          if (!m) return false;
          const who = m[1] || 'a', opc = m[2], perms = m[3];
          const bitFor = (p) => ({ r: 4, w: 2, x: 1 }[p] || 0);
          let val = 0; for (const p of perms) val |= bitFor(p);
          const shifts = [];
          if (who.includes('u') || who.includes('a')) shifts.push(6);
          if (who.includes('g') || who.includes('a')) shifts.push(3);
          if (who.includes('o') || who.includes('a')) shifts.push(0);
          for (const sh of shifts) {
            if (opc === '+') node.mode |= val << sh;
            else if (opc === '-') node.mode &= ~(val << sh);
            else node.mode = (node.mode & ~(7 << sh)) | (val << sh);
          }
          // bits spéciaux SUID/SGID : posés par +s, retirés par -s/=
          const touchesU = who.includes('u') || who.includes('a');
          const touchesG = who.includes('g') || who.includes('a');
          if (perms.includes('s')) {
            if (opc === '+') { if (touchesU) node.mode |= 0o4000; if (touchesG) node.mode |= 0o2000; }
            else { if (touchesU) node.mode &= ~0o4000; if (touchesG) node.mode &= ~0o2000; }
          }
          if (opc === '-' && (modeArg === '-s')) { node.mode &= ~0o6000; } // chmod -s : retire SUID et SGID
          return true;
        };
        for (const t of targets) {
          const abs = S.resolve(t);
          const node = getNode(S.root, abs);
          if (!node) return errc(`chmod: ${t}: Aucun fichier de ce type`, 1);
          if (node.owner !== S.user && S.user !== 'root') return errc(`chmod: ${t}: Opération non permise`, 1);
          if (!apply(node)) return errc(`chmod: mode invalide : ${modeArg}`, 1);
          S.fire('chmod', { path: abs, node });
          if (rec && node.type === 'dir') walk(S.root, abs, (p, n) => apply(n), S.user, S.groups);
        }
        return ok('');
      },
      chown(a) {
        if (S.user !== 'root') return errc('chown: Opération non permise (réservé à root)', 1);
        const rec = a.includes('-R');
        const args = a.filter((x) => x !== '-R');
        const [own, grp] = args[0].split(':');
        const apply = (node) => { if (own) node.owner = own; if (grp) node.group = grp; else if (own && args[0].includes(':')) node.group = own; };
        for (const t of args.slice(1)) {
          const abs = S.resolve(t);
          const node = getNode(S.root, abs);
          if (!node) return errc(`chown: ${t}: Aucun fichier de ce type`, 1);
          apply(node);
          if (rec && node.type === 'dir') walk(S.root, abs, (p, n) => apply(n), 'root', []);
          S.fire('chown', { path: abs, node });
        }
        return ok('');
      },

      strings(a) {
        const n = S.node(a.find((x) => !x.startsWith('-')));
        if (!n) return errc('strings: fichier introuvable', 1);
        const c = contentOf(n, S.w);
        const out = c.match(/[\x20-\x7e]{4,}/g) || [];
        return ok(out.join('\n') + '\n');
      },
      xxd(a) {
        const n = S.node(a.find((x) => !x.startsWith('-')));
        if (!n) return errc('xxd: fichier introuvable', 1);
        const c = contentOf(n, S.w).slice(0, 256);
        const out = [];
        for (let i = 0; i < c.length; i += 16) {
          const chunk = c.slice(i, i + 16);
          const hex = chunk.split('').map((ch) => ch.charCodeAt(0).toString(16).padStart(2, '0')).join(' ');
          const asc = chunk.replace(/[^\x20-\x7e]/g, '.');
          out.push(padL(i.toString(16), 8) + ': ' + pad(hex, 48) + ' ' + asc);
        }
        return ok(out.join('\n') + '\n');
      },
      file(a) {
        const p = a.find((x) => !x.startsWith('-'));
        const n = S.node(p);
        if (!n) return errc(`file: ${p}: Aucun fichier de ce type`, 1);
        if (n.type === 'dir') return ok(`${p}: directory\n`);
        if (n.ftype) return ok(`${p}: ${n.ftype}\n`);
        const c = contentOf(n, S.w);
        if (c.startsWith('\x7fELF')) return ok(`${p}: ELF 64-bit LSB executable\n`);
        if (c.startsWith('\x89PNG')) return ok(`${p}: PNG image data\n`);
        if (/^\xff\xd8\xff/.test(c)) return ok(`${p}: JPEG image data\n`);
        return ok(`${p}: ASCII text\n`);
      },
      base64(a, stdin) {
        const dec = a.includes('-d') || a.includes('--decode');
        const files = a.filter((x) => !x.startsWith('-'));
        const src = files.length ? contentOf(S.node(files[0]) || {}, S.w) : stdin;
        try {
          return ok((dec ? b64dec(src) : b64enc(src.replace(/\n$/, ''))) + '\n');
        } catch { return errc('base64: entrée invalide', 1); }
      },
      sha256sum(a, stdin) {
        const files = a.filter((x) => !x.startsWith('-'));
        if (!files.length) return ok(fakeHash('stdin:' + stdin, 64) + '  -\n');
        const out = [];
        for (const f of files) {
          const n = S.node(f);
          if (!n) { out.push(`sha256sum: ${f}: introuvable`); continue; }
          out.push(fakeHash(f + ':' + contentOf(n, S.w), 64) + '  ' + f);
        }
        return ok(out.join('\n') + '\n');
      },
      md5sum(a, stdin) {
        const files = a.filter((x) => !x.startsWith('-'));
        const src = files.length ? contentOf(S.node(files[0]) || {}, S.w) : stdin;
        return ok(fakeHash((files[0] || '') + src, 32) + '  ' + (files[0] || '-') + '\n');
      },
      tee(a, stdin) {
        const append = a.includes('-a');
        for (const f of a.filter((x) => !x.startsWith('-'))) {
          const abs = S.resolve(f);
          const [dir, name] = splitPath(abs);
          const dnode = getNode(S.root, dir);
          if (dnode && can(dnode, S.user, 'w', S.groups)) {
            const ex = dnode.children[name];
            const prev = append && ex ? contentOf(ex, S.w) : '';
            dnode.children[name] = F(prev + stdin, { owner: S.user, group: S.user });
          }
        }
        return ok(stdin);
      },
      diff(a) {
        const n1 = S.node(a[0]), n2 = S.node(a[1]);
        if (!n1 || !n2) return errc('diff: fichier introuvable', 2);
        const A = lines(contentOf(n1, S.w)), B = lines(contentOf(n2, S.w));
        const out = [];
        const max = Math.max(A.length, B.length);
        for (let i = 0; i < max; i++) {
          if (A[i] !== B[i]) { if (A[i] !== undefined) out.push('< ' + A[i]); if (B[i] !== undefined) out.push('> ' + B[i]); }
        }
        return { out: out.join('\n') + (out.length ? '\n' : ''), err: '', code: out.length ? 1 : 0 };
      },
      tar(a) {
        const flags = a[0] || '';
        const file = a[a.indexOf('-f') >= 0 ? a.indexOf('-f') + 1 : (flags.includes('f') ? 1 : -1)];
        if (flags.includes('t')) {
          const n = S.node(file);
          if (!n) return errc(`tar: ${file}: introuvable`, 1);
          return ok((n.meta?.entries || ['(archive vide)']).join('\n') + '\n');
        }
        if (flags.includes('x')) {
          const n = S.node(file);
          if (!n) return errc(`tar: ${file}: introuvable`, 1);
          const entries = n.meta?.extract || {};
          for (const [path, content] of Object.entries(entries)) put(S.root, S.resolve(path), F(content, { owner: S.user }));
          return ok('');
        }
        return ok('');
      },
      nano() { return errc("nano: éditeur plein écran indisponible ici. Utilise echo '...' > fichier, ou sed pour éditer.", 1); },
      vi() { return this.commands.nano(); },
      vim() { return this.commands.nano(); },

      ps(a) {
        const all = a.join('').includes('a') || a.join('').includes('e');
        const hdr = 'USER       PID  %CPU %MEM    TTY          TIME COMMAND';
        const rows = (S.w.procTable || []).filter((p) => all || p.user === S.user)
          .map((p) => `${pad(p.user, 10)} ${padL(p.pid, 5)}  ${pad(p.cpu ?? '0.0', 4)} ${pad(p.mem ?? '0.1', 4)} ${pad(p.tty ?? '?', 12)} ${pad(p.time ?? '00:00:00', 8)} ${p.cmd}`);
        return ok([hdr, ...rows].join('\n') + '\n');
      },
      top() { return this.commands.ps(['aux']); },
      kill(a) {
        const pid = +a.find((x) => /^\d+$/.test(x));
        const proc = (S.w.procTable || []).find((p) => p.pid === pid);
        if (!proc) return errc(`kill: (${pid}): Aucun processus de ce type`, 1);
        if (proc.user !== S.user && S.user !== 'root') return errc(`kill: (${pid}): Opération non permise`, 1);
        S.w.procTable = S.w.procTable.filter((p) => p.pid !== pid);
        S.fire('kill', { pid, proc });
        return ok('');
      },

      netstat(a) { return this.commands.ss(a); },
      ss() {
        const hdr = 'Netid  State      Recv-Q Send-Q   Local Address:Port    Peer Address:Port   Process';
        const rows = (S.w.net?.listening || []).map((l) =>
          `tcp    LISTEN     0      128      ${pad(l.addr + ':' + l.port, 20)}  ${pad('0.0.0.0:*', 18)}  ${l.proc || ''}`);
        return ok([hdr, ...rows].join('\n') + '\n');
      },
      ping(a) {
        const host = a.find((x) => !x.startsWith('-'));
        const known = S.w.net?.hosts?.[host] || S.w.net?.resolve?.[host];
        if (!known) return errc(`ping: ${host}: Nom ou service inconnu`, 2);
        const ip = typeof known === 'string' ? known : known.ip;
        return ok(`PING ${host} (${ip}) 56(84) bytes of data.\n64 bytes from ${ip}: icmp_seq=1 ttl=63 time=11.4 ms\n64 bytes from ${ip}: icmp_seq=2 ttl=63 time=10.9 ms\n\n--- ${host} ping statistics ---\n2 packets transmitted, 2 received, 0% packet loss\n`);
      },

      sudo(a, stdin, c) {
        if (!a.length) return errc('usage: sudo commande', 1);
        if (a[0] === '-l') {
          const lines2 = [`Entrées sudo pour ${S.user} :`];
          if (S.w.sudo?.lHint) lines2.push('    ' + S.w.sudo.lHint);
          else lines2.push('    (aucune règle sudo pour cet utilisateur)');
          return ok(lines2.join('\n') + '\n');
        }
        const allowed = S.w.sudo?.allowed;
        const needPw = S.w.sudo?.password !== false;
        if (allowed && !allowed.includes(a[0]) && allowed[0] !== '*')
          return errc(`sudo: utilisateur ${S.user} non autorisé à exécuter « ${a[0]} »`, 1);
        if (needPw && !S.w.sudo?.authed) {
          if (S.w.sudo?.noPrompt) {} else return errc('sudo: mot de passe requis — non saisissable dans ce terminal. (Mission : trouve une autre voie d’élévation.)', 1);
        }
        const savedUser = S.w.user, savedUid = S.w.uid, savedGroups = S.w.groups, savedHome = S.w.home;
        S.w.user = 'root'; S.w.uid = 0; S.w.groups = ['root']; S.w.home = '/root';
        const r = S.run(a.join(' '));
        S.w.user = savedUser; S.w.uid = savedUid; S.w.groups = savedGroups; S.w.home = savedHome;
        S.fire('sudo', { argv: a });
        return r;
      },
      su(a) { return errc('su: Authentification en échec (mot de passe non saisissable ici)', 1); },

      crontab(a) {
        const spool = `/var/spool/cron/crontabs/${S.user}`;
        if (a.includes('-l')) {
          const n = getNode(S.root, spool);
          if (!n) return errc(`no crontab for ${S.user}`, 1);
          return ok(contentOf(n, S.w));
        }
        if (a.includes('-r')) { const dn = getNode(S.root, '/var/spool/cron/crontabs'); if (dn) delete dn.children[S.user]; return ok(''); }
        if (a.find((x) => !x.startsWith('-'))) {
          const f = S.node(a.find((x) => !x.startsWith('-')));
          if (!f) return errc('crontab: fichier introuvable', 1);
          put(S.root, spool, F(contentOf(f, S.w), { owner: S.user }));
          S.fire('crontab', { content: contentOf(f, S.w) });
          return ok('');
        }
        return ok('');
      },
      iptables(a) {
        if (S.user !== 'root') return errc('iptables: Opération non permise (réservé à root)', 1);
        S.w.firewall ??= [];
        if (a.includes('-L')) return ok('Chain INPUT (policy ACCEPT)\n' + S.w.firewall.map((r) => `DROP  all  --  ${r.src}  anywhere`).join('\n') + '\n');
        const si = a.indexOf('-s');
        const ji = a.indexOf('-j');
        if (si >= 0 && ji >= 0) {
          const rule = { src: a[si + 1], action: a[ji + 1] };
          S.w.firewall.push(rule);
          S.fire('iptables', { rule });
          return ok('');
        }
        return ok('');
      },

      // Outils réseau/forensic avancés -> délégués aux hooks de mission
      nmap(a) { return S.w.tools?.nmap?.(a, S) ?? errc('nmap: cible injoignable', 1); },
      ssh(a) { return S.w.tools?.ssh?.(a, S) ?? errc('ssh: connexion refusée', 255); },
      scp(a) { return S.w.tools?.scp?.(a, S) ?? errc('scp: échec', 1); },
      curl(a) { return S.w.tools?.curl?.(a, S) ?? errc('curl: (6) Impossible de résoudre l’hôte', 6); },
      wget(a) { return S.w.tools?.curl?.(a, S) ?? errc('wget: hôte introuvable', 4); },
      nc(a) { return S.w.tools?.nc?.(a, S) ?? errc('nc: connexion refusée', 1); },
      whois(a) { return S.w.tools?.whois?.(a, S) ?? errc('whois: aucune donnée', 1); },
      dig(a) { return S.w.tools?.dig?.(a, S) ?? errc('dig: résolution impossible', 1); },
      host(a) { return S.w.tools?.dig?.(a, S) ?? errc('host: introuvable', 1); },
      nslookup(a) { return S.w.tools?.dig?.(a, S) ?? errc('nslookup: introuvable', 1); },
      john(a) { return S.w.tools?.john?.(a, S) ?? errc('john: aucun hash chargé', 1); },
      exiftool(a) { return S.w.tools?.exiftool?.(a, S) ?? this.commands._exif.call(this, a); },
      _exif(a) {
        const n = S.node(a.find((x) => !x.startsWith('-')));
        if (!n) return errc('exiftool: fichier introuvable', 1);
        if (!n.meta?.exif) return ok('ExifTool : aucune métadonnée exploitable.\n');
        return ok(Object.entries(n.meta.exif).map(([k, v]) => pad(k, 24) + ': ' + v).join('\n') + '\n');
      },
    };

    // alias
    this._cmds['ll'] = function (a, s, c) { return this.commands.ls(['-la', ...a], s, c); };
    this._cmds['la'] = function (a, s, c) { return this.commands.ls(['-a', ...a], s, c); };
    return this._cmds;
  }
}
