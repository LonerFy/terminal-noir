// Système de fichiers virtuel : nœuds, chemins, permissions.

let defaultTime = 'Nov 21 23:13';

export function D(children = {}, o = {}) {
  return {
    type: 'dir',
    children,
    mode: o.mode ?? 0o755,
    owner: o.owner ?? 'root',
    group: o.group ?? o.owner ?? 'root',
    mtime: o.mtime ?? defaultTime,
  };
}

/**
 * Fichier. content peut être une chaîne ou une fonction (world) => chaîne (contenu dynamique).
 * Options : mode, owner, group, meta (exif…), builtin (nom de commande), exec (handler JS), ftype.
 */
export function F(content = '', o = {}) {
  return {
    type: 'file',
    content,
    mode: o.mode ?? 0o644,
    owner: o.owner ?? 'root',
    group: o.group ?? o.owner ?? 'root',
    mtime: o.mtime ?? defaultTime,
    meta: o.meta,
    builtin: o.builtin,
    exec: o.exec,
    ftype: o.ftype,
  };
}

export function normPath(cwd, p, home = '/') {
  if (p === undefined || p === null || p === '') return cwd;
  if (p === '~' || p.startsWith('~/')) p = home + p.slice(1);
  const parts = (p.startsWith('/') ? p : cwd + '/' + p).split('/');
  const out = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  return '/' + out.join('/');
}

export function getNode(root, abs) {
  if (abs === '/') return root;
  let n = root;
  for (const part of abs.split('/').filter(Boolean)) {
    if (!n || n.type !== 'dir') return null;
    n = n.children[part];
  }
  return n || null;
}

export function splitPath(abs) {
  const i = abs.lastIndexOf('/');
  return [abs.slice(0, i) || '/', abs.slice(i + 1)];
}

/** Crée les dossiers manquants et place le nœud. */
export function put(root, abs, node) {
  const parts = abs.split('/').filter(Boolean);
  const name = parts.pop();
  let n = root;
  for (const part of parts) {
    if (!n.children[part]) n.children[part] = D({}, { owner: n.owner, mode: 0o755 });
    n = n.children[part];
  }
  n.children[name] = node;
  return node;
}

export function contentOf(node, world) {
  if (!node || node.type !== 'file') return '';
  return typeof node.content === 'function' ? node.content(world) : node.content;
}

/** bit : 'r' | 'w' | 'x' ; groups : groupes de l'utilisateur. */
export function can(node, user, bit, groups = []) {
  if (!node) return false;
  const b = { r: 4, w: 2, x: 1 }[bit];
  if (user === 'root') {
    if (bit !== 'x' || node.type === 'dir') return true;
    return (node.mode & 0o111) !== 0;
  }
  let shift = 0;
  if (node.owner === user) shift = 6;
  else if (groups.includes(node.group)) shift = 3;
  return ((node.mode >> shift) & b) !== 0;
}

export function modeString(node) {
  const t = node.type === 'dir' ? 'd' : '-';
  const m = node.mode;
  const tri = (v, special, sChar) => {
    const r = v & 4 ? 'r' : '-';
    const w = v & 2 ? 'w' : '-';
    let x = v & 1 ? 'x' : '-';
    if (special) x = v & 1 ? sChar : sChar.toUpperCase();
    return r + w + x;
  };
  return (
    t +
    tri((m >> 6) & 7, m & 0o4000, 's') +
    tri((m >> 3) & 7, m & 0o2000, 's') +
    tri(m & 7, m & 0o1000, 't')
  );
}

export function sizeOf(node, world) {
  if (node.type === 'dir') return 4096;
  if (node.size) return node.size;
  return new TextEncoder().encode(contentOf(node, world)).length;
}

/** Parcours récursif : cb(absPath, node). Retourne la liste des dossiers non lisibles. */
export function walk(root, abs, cb, user, groups, depth = 0, maxDepth = 64) {
  const denied = [];
  const node = getNode(root, abs);
  if (!node) return denied;
  const rec = (path, n, d) => {
    cb(path, n, d);
    if (n.type !== 'dir' || d >= maxDepth) return;
    if (!can(n, user, 'r', groups) || !can(n, user, 'x', groups)) {
      if (d > 0 || path !== abs) denied.push(path);
      else denied.push(path);
      return;
    }
    for (const name of Object.keys(n.children).sort()) {
      rec(path === '/' ? '/' + name : path + '/' + name, n.children[name], d + 1);
    }
  };
  rec(abs, node, depth);
  return denied;
}

const BIN = [
  'ls', 'cat', 'grep', 'find', 'head', 'tail', 'wc', 'sort', 'uniq', 'awk', 'cut', 'sed', 'tr', 'echo',
  'chmod', 'chown', 'mv', 'cp', 'rm', 'mkdir', 'touch', 'pwd', 'whoami', 'id', 'hostname', 'uname',
  'sh', 'bash', 'tar', 'ps', 'kill', 'netstat', 'ss', 'strings', 'base64', 'file', 'sha256sum',
  'md5sum', 'date', 'env', 'which', 'ping', 'less', 'more', 'diff', 'xxd', 'tee', 'nano', 'vi',
];
const USRBIN = ['curl', 'wget', 'ssh', 'nmap', 'whois', 'dig', 'host', 'nslookup', 'john', 'crontab', 'sudo', 'exiftool', 'top', 'history', 'man', 'iptables', 'su', 'nc'];

/**
 * Squelette Linux réaliste.
 * users : [{ name, uid, home?, shell?, groups? }]
 */
export function baseSystem(hostname, users, opts = {}) {
  const bin = {};
  for (const b of BIN) bin[b] = F('\x7fELF\x02\x01\x01' + b + '\x00\x00GLIBC_2.34\x00', { mode: 0o755, builtin: b, ftype: 'ELF 64-bit LSB pie executable, x86-64' });
  const usrbin = {};
  for (const b of USRBIN) usrbin[b] = F('\x7fELF\x02\x01\x01' + b + '\x00\x00GLIBC_2.34\x00', { mode: b === 'sudo' ? 0o4755 : 0o755, builtin: b, ftype: 'ELF 64-bit LSB pie executable, x86-64' });

  const passwd = [
    'root:x:0:0:root:/root:/bin/bash',
    'daemon:x:1:1:daemon:/usr/sbin:/usr/sbin/nologin',
    'www-data:x:33:33:www-data:/var/www:/usr/sbin/nologin',
    ...users.map((u) => `${u.name}:x:${u.uid}:${u.uid}:${u.gecos ?? u.name}:${u.home ?? '/home/' + u.name}:/bin/bash`),
  ].join('\n');

  const home = {};
  for (const u of users) {
    home[u.name] = D(
      {
        '.bashrc': F("# ~/.bashrc\nexport PS1='\\u@\\h:\\w\\$ '\nalias ll='ls -la'\n", { owner: u.name }),
        '.profile': F('# ~/.profile\n[ -f ~/.bashrc ] && . ~/.bashrc\n', { owner: u.name }),
      },
      { owner: u.name, mode: 0o750 }
    );
  }

  return D({
    bin: D(bin),
    usr: D({ bin: D(usrbin), local: D({ bin: D({}) }), share: D({ wordlists: D({}) }) }),
    etc: D({
      hostname: F(hostname + '\n'),
      passwd: F(passwd + '\n'),
      shadow: F('root:$6$x$*:19700:0:99999:7:::\n', { mode: 0o640, group: 'shadow' }),
      'os-release': F('NAME="Nyx Linux"\nVERSION="13 (Obsidienne)"\nID=nyx\nPRETTY_NAME="Nyx Linux 13 (Obsidienne)"\n'),
      motd: F(opts.motd ?? ''),
    }),
    home: D(home),
    root: D({ '.bashrc': F('# root\n') }, { mode: 0o700 }),
    tmp: D({}, { mode: 0o1777 }),
    var: D({
      log: D({}),
      www: D({}, { owner: 'www-data' }),
      spool: D({ cron: D({ crontabs: D({}, { mode: 0o730 }) }) }),
      backups: D({}),
    }),
    opt: D({}),
    srv: D({}),
    dev: D({ null: F('', { mode: 0o666 }) }),
    proc: D({}),
  });
}
