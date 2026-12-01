// ACTE IV — LA CONTAGION · Réponse à incident : détection d'implant, C2, persistance, éradication.
import { F, D, put, getNode, contentOf } from './helpers.js';
import { baseSystem } from '../engine/fs.js';

const node = (w, p) => getNode(w.root, p);
const read = (w, p) => { const n = node(w, p); return n ? contentOf(n, w) : ''; };

// ---------------------------------------------------------------------------
export const m10_parasite = {
  id: 'a4m1', act: 4, title: 'ACTE IV · Le Parasite',
  host: 'ossuaire', user: 'nocturne', cwd: '/home/nocturne', groups: ['nocturne', 'adm'],
  uid: 1000,
  motd: 'OSSUAIRE — serveur de sauvegardes. Alerte : charge CPU anormale.',
  brief:
`Avant d'atteindre le Sanctuaire, un signal t'arrête : OSSUAIRE, la machine de
sauvegardes, est infectée. La Confrérie y a glissé un implant qui exfiltre tout
vers un serveur de commande (C2). Tu dois d'abord COMPRENDRE le parasite :
quel processus, quelle connexion sortante, quelle persistance. Ne tue rien encore.`,
  procTable: [
    { user: 'root', pid: 1, cmd: '/sbin/init' },
    { user: 'root', pid: 420, cmd: '/usr/sbin/sshd' },
    { user: 'nocturne', pid: 980, cmd: '-bash' },
    { user: 'www-data', pid: 1337, cpu: '98.7', mem: '3.2', cmd: '/tmp/.x/kworkerd --beacon 46.21.0.66:8443' },
    { user: 'root', pid: 1402, cmd: '/usr/lib/backup/bkd' },
  ],
  net: {
    listening: [
      { addr: '0.0.0.0', port: 22, proto: 'tcp', proc: 'users:(("sshd",pid=420))' },
      { addr: '0.0.0.0', port: 873, proto: 'tcp', proc: 'users:(("rsync",pid=511))' },
    ],
    hosts: { 'c2.cendres.onion': '46.21.0.66' },
  },
  objectives: [
    { id: 'proc', label: 'Repérer le processus malveillant (ps)', check: (w) => w.game.state.flags.sawProc },
    { id: 'c2', label: 'Donner l’adresse IP du serveur C2 (valider <ip>)',
      answer: { accept: ['46.21.0.66', '46.21.0.66:8443'], success: 'C2 identifié : 46.21.0.66 (port 8443).' } },
    { id: 'persist', label: 'Localiser le mécanisme de persistance (tâche cron)', check: (w) => w.game.state.flags.sawCron },
  ],
  hints: [
    "Liste tous les processus avec leur ligne de commande : « ps aux ». Cherche la charge CPU anormale et un chemin louche (/tmp/.x/…).",
    "L'implant affiche sa cible : « --beacon 46.21.0.66:8443 ». Confirme la connexion sortante avec « ss -l » ou regarde la ligne du processus.",
    "La persistance se cache dans les tâches planifiées : « crontab -l » (ou « cat /var/spool/cron/crontabs/www-data »).",
  ],
  setup(w, g) {
    put(w, '/tmp/.x/kworkerd', F('\x7fELF  implant Cendres  beacon 46.21.0.66:8443', { owner: 'www-data', mode: 0o4755, ftype: 'ELF 64-bit (implant)' }));
    put(w, '/var/spool/cron/crontabs/www-data', F('*/5 * * * * /tmp/.x/kworkerd --beacon 46.21.0.66:8443 >/dev/null 2>&1\n', { owner: 'www-data', group: 'adm', mode: 0o640 }));
    getNode(w.root, '/var/spool/cron/crontabs').mode = 0o755; // l'analyste (groupe adm) peut inspecter
    put(w, '/usr/lib/backup/bkd', F('\x7fELF legitimate backup daemon', { owner: 'root', mode: 0o755 }));
    put(w, '/tmp/.x/exfil.log', F('sent: /srv/backups/dossiers.tar.gz -> 46.21.0.66:8443\nsent: /etc/shadow -> 46.21.0.66:8443\n', { owner: 'www-data' }));
    // crontab -l lit le spool de l'utilisateur courant ; on expose aussi celui de www-data via cat.
  },
  on: {
    read: (d, w, g) => { if (/crontabs\/www-data/.test(d.path)) g.state.flags.sawCron = true; },
  },
  noise: (cmd, rest, w) => {
    if (cmd === 'ps' || cmd === 'top') w.game.state.flags.sawProc = true;
    if (cmd === 'crontab' && rest.includes('-l')) w.game.state.flags.sawCron = true;
    return null;
  },
  scan(w) {
    return ['Analyse heuristique :', '  /tmp/.x/kworkerd  → signature « Cendres/beacon » (implant)', '  persistance cron www-data toutes les 5 min', '  flux sortant TCP 46.21.0.66:8443 (C2)'];
  },
};

// ---------------------------------------------------------------------------
export const m11_exorcisme = {
  id: 'a4m2', act: 4, title: 'ACTE IV · L’Exorcisme',
  host: 'ossuaire', user: 'root', cwd: '/root', groups: ['root'], uid: 0,
  motd: 'OSSUAIRE — session root (réponse à incident).',
  brief:
`Tu as les privilèges root pour l'éradication. Ordre des opérations, sinon
l'implant renaît : (1) coupe sa ligne de communication, (2) supprime sa
persistance, (3) tue le processus. Un parasite qu'on tue sans couper son cron
revient à la prochaine minute.`,
  procTable: [
    { user: 'root', pid: 1, cmd: '/sbin/init' },
    { user: 'www-data', pid: 1337, cpu: '98.7', mem: '3.2', cmd: '/tmp/.x/kworkerd --beacon 46.21.0.66:8443' },
  ],
  net: { listening: [{ addr: '0.0.0.0', port: 22, proto: 'tcp', proc: 'sshd' }], hosts: { 'c2.cendres.onion': '46.21.0.66' } },
  objectives: [
    { id: 'block', label: 'Bloquer le C2 au pare-feu (iptables DROP vers 46.21.0.66)',
      check: (w) => (w.firewall || []).some((r) => r.src === '46.21.0.66' && /DROP/i.test(r.action)) },
    { id: 'cron', label: 'Détruire la persistance (supprimer la tâche cron de l’implant)',
      check: (w) => !/kworkerd/.test(read(w, '/var/spool/cron/crontabs/www-data')) },
    { id: 'kill', label: 'Tuer le processus de l’implant (PID 1337)',
      check: (w) => !(w.procTable || []).some((p) => p.pid === 1337) },
    { id: 'wipe', label: 'Effacer le dossier de l’implant /tmp/.x',
      check: (w) => !node(w, '/tmp/.x') },
  ],
  hints: [
    "Coupe le C2 d'abord : « iptables -A INPUT -s 46.21.0.66 -j DROP » (et tu peux viser OUTPUT de même).",
    "Supprime la persistance : « rm /var/spool/cron/crontabs/www-data » ou « crontab -r -u www-data ». Vérifie avec cat.",
    "Puis « kill 1337 », et enfin « rm -rf /tmp/.x » pour effacer les restes.",
  ],
  setup(w, g) {
    put(w, '/tmp/.x/kworkerd', F('\x7fELF implant', { owner: 'www-data', mode: 0o4755 }));
    put(w, '/tmp/.x/exfil.log', F('sent: /etc/shadow -> 46.21.0.66:8443\n', { owner: 'www-data' }));
    put(w, '/var/spool/cron/crontabs/www-data', F('*/5 * * * * /tmp/.x/kworkerd --beacon 46.21.0.66:8443 >/dev/null 2>&1\n', { owner: 'www-data', mode: 0o600 }));
  },
  on: {},
  noise: () => null,
  scan(w) {
    const fw = (w.firewall || []).some((r) => r.src === '46.21.0.66');
    const cron = /kworkerd/.test(read(w, '/var/spool/cron/crontabs/www-data'));
    const proc = (w.procTable || []).some((p) => p.pid === 1337);
    const dir = !!node(w, '/tmp/.x');
    return [
      'État de l’éradication :',
      `  C2 bloqué         : ${fw ? 'oui' : 'NON'}`,
      `  persistance cron  : ${cron ? 'ENCORE ACTIVE' : 'supprimée'}`,
      `  processus 1337    : ${proc ? 'VIVANT' : 'mort'}`,
      `  dossier /tmp/.x   : ${dir ? 'PRÉSENT' : 'effacé'}`,
    ];
  },
};

export const act4 = [m10_parasite, m11_exorcisme];
