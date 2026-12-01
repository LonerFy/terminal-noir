// Fabriques d'outils simulés pour les missions (nmap, ssh, curl/web, john, dig, whois…).
import { F, D, put as _put, getNode, contentOf, splitPath } from '../engine/fs.js';
import { fakeHash, b64dec, b64enc, pad, padL } from '../engine/util.js';

// Accepte soit une racine FS, soit un monde (détecte .root).
function put(target, abs, node) { return _put(target && target.root ? target.root : target, abs, node); }

const ok = (out = '') => ({ out: out.endsWith('\n') || out === '' ? out : out + '\n', err: '', code: 0 });
const err = (e, code = 1) => ({ out: '', err: e, code });

/** nmap : services = { '10.0.0.9': [{port,proto,name,version,state}], ... } (host -> services) */
export function makeNmap(hostsServices, resolve = {}) {
  return (a, S) => {
    const sv = a.includes('-sV') || a.includes('-A');
    let ports = null;
    const pi = a.indexOf('-p'); if (pi >= 0) ports = a[pi + 1];
    const target = a.filter((x) => !x.startsWith('-') && x !== ports)[a.filter((x) => !x.startsWith('-')).length - 1] || a[a.length - 1];
    let ip = resolve[target] || target;
    let services = hostsServices[ip] || hostsServices[target];
    if (!services) return ok(`Starting Nmap 7.95 ( https://nmap.org )\nNote: Host seems down or filtered (${target}).\nNmap done: 1 IP address (0 hosts up) scanned\n`);
    let list = services.filter((s) => s.state !== 'closed');
    if (ports && ports !== '-' && !ports.includes('-')) {
      const want = ports.split(',');
      list = list.filter((s) => want.includes(String(s.port)));
    }
    const head = `Starting Nmap 7.95 ( https://nmap.org )\nNmap scan report for ${target} (${ip})\nHost is up (0.011s latency).\n`;
    const col = sv ? 'PORT      STATE SERVICE     VERSION' : 'PORT      STATE SERVICE';
    const rows = list.map((s) => {
      const left = pad(`${s.port}/${s.proto || 'tcp'}`, 9) + ' ' + pad('open', 5) + ' ' + pad(s.name, 11);
      return sv ? left + ' ' + (s.version || '') : pad(`${s.port}/${s.proto || 'tcp'}`, 9) + ' open  ' + s.name;
    });
    return ok(head + col + '\n' + rows.join('\n') + `\n\nNmap done: 1 IP address (1 host up) scanned in 1.84s\n`);
  };
}

/**
 * ssh : hosts = { 'user@10.0.0.9': { password?, key?, needKey?, onConnect(S)->{motd, enter} } }
 * enter() bascule le shell dans le FS distant (déjà monté dans le world).
 */
export function makeSsh(accounts) {
  return (a, S) => {
    let key = null;
    const ki = a.indexOf('-i'); if (ki >= 0) key = a[ki + 1];
    const spec = a.filter((x) => !x.startsWith('-') && x !== key).pop();
    if (!spec || !spec.includes('@')) return err('usage: ssh user@hote', 255);
    const acc = accounts[spec];
    if (!acc) return err(`ssh: connect to host ${spec.split('@')[1]} port 22: Connection refused`, 255);
    if (acc.needKey) {
      if (!key) return err(`${spec}: Permission denied (publickey).`, 255);
      const kn = S.node(key);
      const kc = kn ? contentOf(kn, S.w) : '';
      if (!kc.includes(acc.needKey)) return err(`${spec}: Permission denied (publickey).`, 255);
      if (kn && (kn.mode & 0o077)) return err(`Permissions 0${(kn.mode & 0o777).toString(8)} for '${key}' are too open.\nThis private key will be ignored.\n${spec}: Permission denied (publickey).`, 255);
    } else if (acc.password) {
      // le mot de passe doit avoir été « trouvé » et fourni via -p (simulation) ou variable
      const pi = a.indexOf('-p'); const given = pi >= 0 ? a[pi + 1] : S.w.env.SSHPASS;
      if (given !== acc.password) return err(`${spec}: Permission denied (password). Astuce : ssh -p <motdepasse> ${spec}`, 255);
    }
    return acc.onConnect ? acc.onConnect(S) : ok('Connecté.\n');
  };
}

/**
 * curl/web : routes = [{ method?, match(url, params)->bool, handle(url, params, S)->string|{body,trace} }]
 * Supporte ?a=b, -d / --data, en-têtes -H ignorés. Simule SQLi / LFI / RCE via le handler.
 */
export function makeCurl(routes, opts = {}) {
  return (a, S) => {
    let url = null, data = null, method = 'GET';
    for (let i = 0; i < a.length; i++) {
      const t = a[i];
      if (t === '-d' || t === '--data' || t === '--data-urlencode') { data = a[++i]; method = 'POST'; }
      else if (t === '-X') method = a[++i];
      else if (t === '-H' || t === '--header' || t === '-A') i++;
      else if (t === '-s' || t === '-k' || t === '-L' || t === '-i' || t === '-v') {}
      else if (t === '-o') i++;
      else if (!t.startsWith('-')) url = t;
    }
    if (!url) return err('curl: try \'curl --help\'', 2);
    url = url.replace(/^https?:\/\//, '');
    const qIndex = url.indexOf('?');
    let path = qIndex >= 0 ? url.slice(0, qIndex) : url;
    const host = path.split('/')[0];
    const rel = '/' + path.split('/').slice(1).join('/');
    const params = {};
    const qs = (qIndex >= 0 ? url.slice(qIndex + 1) : '') + (data ? '&' + data : '');
    for (const kv of qs.split('&')) { if (!kv) continue; const [k, ...v] = kv.split('='); params[decodeURIComponent(k)] = decodeURIComponent(v.join('=')); }
    for (const r of routes) {
      if (r.host && r.host !== host) continue;
      if (r.match && !r.match(rel, params, method)) continue;
      if (r.path && r.path !== rel) continue;
      const res = r.handle(rel, params, S, method);
      if (res == null) continue;
      if (typeof res === 'string') return ok(res);
      if (res.trace) S.w.game?.raiseTrace(res.trace, 'requête bruyante');
      return ok(res.body ?? '');
    }
    return ok(`<html><head><title>404</title></head><body>Not Found</body></html>\n`);
  };
}

/** Bascule la session courante vers un hôte distant (empile l'état local, « exit » revient). */
export function sshEnter(S, dest) {
  S.w.sshStack ??= [];
  S.w.sshStack.push({ root: S.w.root, host: S.w.host, user: S.w.user, uid: S.w.uid, cwd: S.w.cwd, home: S.w.home, groups: S.w.groups });
  S.w.root = dest.root;
  S.w.host = dest.host;
  S.w.user = dest.user;
  S.w.uid = dest.uid ?? 1000;
  S.w.home = dest.home ?? '/home/' + dest.user;
  S.w.cwd = dest.cwd ?? S.w.home;
  S.w.groups = dest.groups ?? [dest.user];
  S.w.env.USER = dest.user; S.w.env.HOME = S.w.home; S.w.env.PWD = S.w.cwd; S.w.env.HOSTNAME = dest.host;
  return ok((dest.motd ? dest.motd + '\n' : '') + `${dest.user}@${dest.host}:~$ (session établie — « exit » pour revenir)\n`);
}

export function makeWhois(records) {
  return (a, S) => {
    const q = a.filter((x) => !x.startsWith('-')).pop();
    const rec = records[q];
    if (!rec) return ok(`No match for "${q}".\n`);
    return ok(rec);
  };
}

export function makeDig(records) {
  return (a, S) => {
    const args = a.filter((x) => !x.startsWith('-') && !x.startsWith('@'));
    let type = 'A';
    for (const x of args) if (/^(A|AAAA|MX|TXT|NS|CNAME|PTR|SOA)$/.test(x)) type = x;
    const name = args.find((x) => x.includes('.') && !/^(A|AAAA|MX|TXT|NS|CNAME|PTR|SOA)$/.test(x)) || args[0];
    const rec = records[name];
    if (!rec || !rec[type]) return ok(`; <<>> DiG 9.18 <<>> ${name}\n;; ANSWER SECTION: (vide)\n`);
    const ans = [].concat(rec[type]).map((v) => `${pad(name, 24)} 300 IN  ${pad(type, 5)} ${v}`).join('\n');
    return ok(`; <<>> DiG 9.18 <<>> ${type} ${name}\n;; ANSWER SECTION:\n${ans}\n`);
  };
}

/** john : hashdb = { '<hash>': 'motdepasse' } ; lit un fichier de hashes et « casse » ceux connus via la wordlist. */
export function makeJohn(hashdb, wordlists = {}) {
  return (a, S) => {
    let wl = null, show = a.includes('--show'), fmt = null;
    for (const t of a) {
      if (t.startsWith('--wordlist=')) wl = t.split('=')[1];
      if (t.startsWith('--format=')) fmt = t.split('=')[1];
    }
    const file = a.filter((x) => !x.startsWith('-')).pop();
    const n = S.node(file);
    if (!n) return err(`john: fichier ${file} introuvable`, 1);
    const content = contentOf(n, S.w);
    const entries = content.replace(/\n$/, '').split('\n').filter(Boolean).map((l) => {
      const parts = l.split(':');
      return parts.length > 1 ? { user: parts[0], hash: parts.slice(1).join(':') } : { user: null, hash: parts[0] };
    });
    if (show) {
      const cracked = entries.filter((e) => hashdb[e.hash]);
      return ok(cracked.map((e) => `${e.user || '?'}:${hashdb[e.hash]}`).join('\n') + `\n\n${cracked.length} password hash${cracked.length > 1 ? 'es' : ''} cracked, ${entries.length - cracked.length} left\n`);
    }
    if (!wl) return err('john: précise une liste : --wordlist=<fichier>', 1);
    const wln = S.node(wl);
    if (!wln) return err(`john: wordlist ${wl} introuvable`, 1);
    const words = contentOf(wln, S.w).replace(/\n$/, '').split('\n');
    const out = ['Using default input encoding: UTF-8', `Loaded ${entries.length} password hashes`, 'Press Ctrl-C to abort', ''];
    let cracked = 0;
    for (const e of entries) {
      const pw = hashdb[e.hash];
      if (pw && words.includes(pw)) { out.push(pad(pw, 20) + ' (' + (e.user || '?') + ')'); cracked++; }
    }
    out.push('', `Session completed. ${cracked}/${entries.length} cracked.`, cracked ? 'Astuce : « john --show ' + file + ' » pour revoir.' : 'Aucun mot de passe dans cette liste. Essaie une autre wordlist.');
    return ok(out.join('\n'));
  };
}

/** exiftool via meta.exif déjà posé sur le fichier (le shell a un fallback, ceci est pour surcharge). */
export function makeExif() {
  return (a, S) => {
    const n = S.node(a.filter((x) => !x.startsWith('-')).pop());
    if (!n) return err('exiftool: fichier introuvable', 1);
    if (!n.meta?.exif) return ok('ExifTool : aucune métadonnée exploitable.\n');
    return ok(Object.entries(n.meta.exif).map(([k, v]) => pad(k, 26) + ': ' + v).join('\n') + '\n');
  };
}

/** nc : cibles = { 'host:port': { banner|onConnect } } */
export function makeNc(targets) {
  return (a, S) => {
    const args = a.filter((x) => !x.startsWith('-'));
    const hostp = args[0] + ':' + args[1];
    const t = targets[hostp] || targets[args[0]];
    if (!t) return err('nc: connexion refusée', 1);
    if (typeof t === 'string') return ok(t);
    return t.onConnect ? t.onConnect(S) : ok(t.banner || '');
  };
}

export { F, D, put, getNode, contentOf, splitPath, fakeHash, b64dec, b64enc, ok, err, pad, padL };
