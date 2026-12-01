// ACTE V — L'ASSAUT · Infiltration finale sous pression, puis contre-offensive en temps réel.
import { F, D, put, getNode, contentOf, fakeHash } from './helpers.js';
import { makeSsh, sshEnter } from './helpers.js';
import { baseSystem } from '../engine/fs.js';

const node = (w, p) => getNode(w.root, p);
const read = (w, p) => { const n = node(w, p); return n ? contentOf(n, w) : ''; };

// ---------------------------------------------------------------------------
export const m12_sanctuaire = {
  id: 'a5m1', act: 5, title: 'ACTE V · Le Sanctuaire',
  host: 'seuil', user: 'nocturne', cwd: '/home/nocturne',
  motd: 'Liaison chiffrée vers SANCTUAIRE prête. La Confrérie veille.',
  brief:
`Tu tiens la clé maître : NYX-7A4E-SANCTUM. Elle ouvre SANCTUAIRE, le serveur où
la Confrérie centralise tout. Mais dès que tu entres, leurs sondes te cherchent :
ta TRACE monte à chaque action. Entre, trouve le dossier qui prouve la trahison
du Corbeau, et ressors avant d'être repéré. Efficacité, pas de commandes perdues.`,
  objectives: [
    { id: 'in', label: 'Te connecter à SANCTUAIRE avec la clé maître', check: (w) => w.game.state.flags.inSanctuaire },
    { id: 'proof', label: 'Lire le dossier de preuve /srv/sanctum/preuve-corbeau.txt', check: (w) => w.game.state.flags.readProof },
    { id: 'name', label: 'Donner le vrai nom du serveur maître derrière le Sanctuaire (valider <nom>)',
      answer: { accept: ['cendres-01', 'cendres01', 'cendres 01'], success: 'Serveur maître : CENDRES-01. Tu sais désormais où frapper.' } },
  ],
  hints: [
    "Connecte-toi avec la clé comme mot de passe : « ssh -p NYX-7A4E-SANCTUM gardien@sanctuaire ».",
    "Va droit au but : « cat /srv/sanctum/preuve-corbeau.txt ». Chaque commande fait monter la trace, ne traîne pas.",
    "Le nom du serveur maître est dans l'en-tête du dossier (champ « node: »).",
  ],
  setup(w, g) {
    const sroot = baseSystem('sanctuaire', [{ name: 'gardien', uid: 1002, gecos: 'Gardien' }]);
    put(sroot, '/srv/sanctum/preuve-corbeau.txt', F(
`node: cendres-01
Preuve — trahison interne
L'actif « CORBEAU » (identité réelle : relais, 10.8.0.6) a vendu la localisation
de MARA le 19/11 à 03:12. Paiement reçu. Signé : la Confrérie des Cendres.
Sauvegarde maîtresse et accès réseau : serveur CENDRES-01.`, { owner: 'gardien', mode: 0o640 }));
    put(sroot, '/srv/sanctum/README', F('Accès réservé. Toute lecture est journalisée.\n', { owner: 'gardien' }));
    w.tools.ssh = makeSsh({
      'gardien@sanctuaire': {
        password: 'NYX-7A4E-SANCTUM',
        onConnect: (S) => { g.state.flags.inSanctuaire = true; return sshEnter(S, { root: sroot, host: 'sanctuaire', user: 'gardien', uid: 1002, motd: 'SANCTUAIRE — tu es entré. Les sondes s’activent.' }); },
      },
    });
  },
  on: {
    read: (d, w, g) => { if (/preuve-corbeau/.test(d.path)) g.state.flags.readProof = true; },
  },
  // temps réel : la trace monte à chaque action une fois dans le Sanctuaire
  onTurn: (w, g) => {
    if (g.state.flags.inSanctuaire && !g.state.finished) {
      g.raiseTrace(7, 'sondes du Sanctuaire');
      if (g.state.trace >= 70 && g.state.trace < 85) return { message: '⚠ Les sondes se rapprochent — finis vite.' };
    }
    return null;
  },
  noise: (cmd) => (['nmap', 'find', 'curl'].includes(cmd) ? { amount: 6, reason: 'action bruyante repérée' } : null),
};

// ---------------------------------------------------------------------------
export const m13_cendre = {
  id: 'a5m2', act: 5, title: 'ACTE V · Cendre contre cendre',
  host: 'cendres-01', user: 'root', cwd: '/root', groups: ['root'], uid: 0,
  motd: 'CENDRES-01 — cœur de la Confrérie. Ils savent que tu es là.',
  brief:
`Tu es dans CENDRES-01, le cœur de la Confrérie — en root, mais ils t'ont vu.
Leur opérateur est connecté et relance la contre-attaque : ta TRACE grimpe à
chaque seconde. Trois choses, vite :
  1. EXFILTRER la preuve (copie + empreinte sha256 dans ~/butin/).
  2. COUPER la Confrérie (bloquer leur IP 10.8.0.6 et tuer leur session).
  3. EFFACER tes traces (vider le journal /var/log/auth.log).
Finis avant que la trace atteigne 100.`,
  procTable: [
    { user: 'root', pid: 1, cmd: '/sbin/init' },
    { user: 'root', pid: 777, cmd: '/usr/sbin/sshd' },
    { user: 'confrerie', pid: 6606, cpu: '40.1', cmd: 'sshd: confrerie@10.8.0.6 [contre-attaque]' },
    { user: 'root', pid: 980, cmd: '-bash' },
  ],
  net: { listening: [{ addr: '0.0.0.0', port: 22, proto: 'tcp', proc: 'sshd' }], hosts: { corbeau: '10.8.0.6' } },
  objectives: [
    { id: 'copy', label: 'Copier la preuve dans ~/butin/preuve.txt',
      check: (w) => !!node(w, '/root/butin/preuve.txt') },
    { id: 'hash', label: 'Générer l’empreinte sha256 dans ~/butin/preuve.sha256',
      check: (w) => /[0-9a-f]{64}/.test(read(w, '/root/butin/preuve.sha256')) },
    { id: 'block', label: 'Bloquer l’IP de la Confrérie (iptables DROP 10.8.0.6)',
      check: (w) => (w.firewall || []).some((r) => r.src === '10.8.0.6') },
    { id: 'kill', label: 'Couper la session ennemie (tuer le PID 6606)',
      check: (w) => !(w.procTable || []).some((p) => p.pid === 6606) },
    { id: 'wipe', label: 'Effacer tes traces (vider /var/log/auth.log)',
      check: (w) => read(w, '/var/log/auth.log').trim() === '' },
  ],
  hints: [
    "La preuve est en /srv/sanctum/preuve-corbeau.txt (répliquée ici). Prépare le dossier : « mkdir -p ~/butin » puis « cp /srv/sanctum/preuve-corbeau.txt ~/butin/preuve.txt ».",
    "Empreinte : « sha256sum ~/butin/preuve.txt > ~/butin/preuve.sha256 ». Coupe-les : « iptables -A INPUT -s 10.8.0.6 -j DROP » et « kill 6606 ».",
    "Pour vider le journal sans le supprimer : « echo -n '' > /var/log/auth.log » (ou « : > /var/log/auth.log »). Enchaîne les commandes avec && pour gagner du temps.",
  ],
  setup(w, g) {
    put(w, '/srv/sanctum/preuve-corbeau.txt', F(
`node: cendres-01
Preuve — trahison interne
CORBEAU (relais, 10.8.0.6) a vendu MARA le 19/11 à 03:12. Signé : les Cendres.`, { owner: 'root', mode: 0o640 }));
    put(w, '/var/log/auth.log', F(
`Nov 22 02:00:11 cendres-01 sshd[777]: Accepted key for gardien
Nov 22 02:03:40 cendres-01 sudo: nocturne : TTY=pts/0 ; COMMAND=/bin/bash
Nov 22 02:04:02 cendres-01 sshd[6606]: Accepted password for confrerie from 10.8.0.6
`, { owner: 'root', group: 'adm', mode: 0o640 }));
    put(w, '/root/.bash_history', F('ls\n', { owner: 'root' }));
    g.state.flags.clock = true;
  },
  on: {},
  // Pression maximale : la trace monte vite, et plus vite tant que l'ennemi est connecté.
  onTurn: (w, g) => {
    if (g.state.finished) return null;
    const enemyAlive = (w.procTable || []).some((p) => p.pid === 6606);
    const step = enemyAlive ? 9 : 4;
    g.raiseTrace(step, enemyAlive ? 'contre-attaque active' : 'balayage résiduel');
    if (!enemyAlive && !g.state.flags.toldCut) { g.state.flags.toldCut = true; return { message: '✓ Session ennemie coupée — la pression retombe. Termine le nettoyage.' }; }
    if (g.state.trace >= 80 && !g.state.flags.warned80) { g.state.flags.warned80 = true; return { message: '⚠ TRACE 80% — ils te localisent. Bloque leur IP et coupe la session, maintenant.' }; }
    return null;
  },
  noise: (cmd) => (['nmap', 'curl', 'find'].includes(cmd) ? { amount: 5, reason: 'bruit réseau' } : null),
  scan(w) {
    return [
      'Tableau de bord de l’assaut :',
      `  preuve copiée : ${node(w, '/root/butin/preuve.txt') ? 'oui' : 'NON'}`,
      `  empreinte      : ${/[0-9a-f]{64}/.test(read(w, '/root/butin/preuve.sha256')) ? 'oui' : 'NON'}`,
      `  IP bloquée     : ${(w.firewall || []).some((r) => r.src === '10.8.0.6') ? 'oui' : 'NON'}`,
      `  session ennemie: ${(w.procTable || []).some((p) => p.pid === 6606) ? 'ACTIVE' : 'coupée'}`,
      `  journal vidé   : ${read(w, '/var/log/auth.log').trim() === '' ? 'oui' : 'NON'}`,
    ];
  },
};

export const act5 = [m12_sanctuaire, m13_cendre];
