// Utilitaires partagés du moteur Terminal Noir (aucune dépendance DOM : testable sous Node).

export function cyrb(str, seed = 0) {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

/** Empreinte déterministe (fausse, mais stable) au format hexadécimal. */
export function fakeHash(str, len = 64) {
  let out = '';
  let i = 0;
  while (out.length < len) out += cyrb(str, i++);
  return out.slice(0, len);
}

/** Générateur pseudo-aléatoire déterministe (mulberry32). */
export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
export const randint = (r, a, b) => a + Math.floor(r() * (b - a + 1));

export function normalizeAnswer(s) {
  return String(s)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase()
    .replace(/^["']+|["']+$/g, '')
    .replace(/[\s_-]+/g, ' ');
}

export function b64enc(s) {
  return btoa(unescape(encodeURIComponent(s)));
}
export function b64dec(s) {
  return decodeURIComponent(escape(atob(s.replace(/\s+/g, ''))));
}

export function globToRegex(g) {
  return new RegExp(
    '^' + g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$'
  );
}

export function safeRegex(src, flags = '') {
  try {
    return new RegExp(src, flags);
  } catch {
    return new RegExp(src.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags);
  }
}

/** Convertit une regex « BRE » de grep en regex JS (\| -> |, \( -> ( ...). */
export function breToJs(p) {
  return p.replace(/\\\|/g, '|').replace(/\\\(/g, '(').replace(/\\\)/g, ')').replace(/\\\+/g, '+');
}

export function pad(s, n) {
  s = String(s);
  return s.length >= n ? s : s + ' '.repeat(n - s.length);
}
export function padL(s, n) {
  s = String(s);
  return s.length >= n ? s : ' '.repeat(n - s.length) + s;
}

export function ipInSubnet(ip, cidr) {
  const [base, bits] = cidr.split('/');
  if (!bits) return ip === base;
  const toInt = (x) => x.split('.').reduce((a, b) => (a << 8) + (+b), 0) >>> 0;
  const mask = bits === '0' ? 0 : (~0 << (32 - +bits)) >>> 0;
  return (toInt(ip) & mask) === (toInt(base) & mask);
}
