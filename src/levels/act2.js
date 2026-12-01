// ACTE II — LES SEUILS · Reconnaissance réseau, cassage d'empreintes, élévation de privilèges.
import { F, D, put, getNode, contentOf, fakeHash } from './helpers.js';
import { makeNmap, makeJohn, makeSsh, makeDig, sshEnter } from './helpers.js';
import { baseSystem } from '../engine/fs.js';

const node = (w, p) => getNode(w.root, p);
const read = (w, p) => { const n = node(w, p); return n ? contentOf(n, w) : ''; };

// Empreintes « réalistes » (fausses, déterministes) pour la mission.
const H = {
  relais: fakeHash('pw:lune2019'), // mot faible
  gardien: fakeHash('pw:C3nd43s#!'),
};

// ---------------------------------------------------------------------------
export const m4_grille = {
  id: 'a2m1', act: 2, title: 'ACTE II · La Grille',
  host: 'seuil', user: 'nocturne', cwd: '/home/nocturne',
  motd: 'SEUIL — passerelle de pivot. Réseau interne 10.66.0.0/24.',
  brief:
`Le port de Cotonou t'a mené à un relais : SEUIL, une passerelle oubliée.
De là, tu vois le réseau interne de la Confrérie. Quelque part sur ce segment
se cache RELIQUAIRE, le serveur qui garde leurs dossiers.
Cartographie le réseau. Trouve la machine et le service par lequel entrer.`,
  objectives: [
    { id: 'scan', label: 'Scanner l’hôte cible et relever ses services (nmap)', check: (w) => w.game.state.flags.scanned },
    { id: 'ip', label: 'Donner l’adresse IP de RELIQUAIRE (valider <ip>)',
      answer: { accept: ['10.66.0.40', '10.66.0.40/24'], success: 'RELIQUAIRE = 10.66.0.40.' } },
    { id: 'service', label: 'Nommer le service d’entrée à attaquer (valider <service>)',
      answer: { accept: ['ssh', '22', 'ssh 22', 'openssh'], success: 'SSH (port 22). Vieux OpenSSH, clé faible possible.' } },
  ],
  hints: [
    "Résous les noms : « cat /etc/hosts » liste le voisinage connu de la passerelle.",
    "Scanne les services avec versions : « nmap -sV 10.66.0.40 ».",
    "Repère la ligne « open » la plus exploitable : un SSH qui accepte mot de passe est une porte d’entrée classique.",
  ],
  setup(w, g) {
    put(w, '/etc/hosts', F('127.0.0.1 localhost\n10.66.0.1 seuil\n10.66.0.40 reliquaire\n10.66.0.70 ossuaire\n', { owner: 'root' }));
    const home = node(w, '/home/nocturne');
    home.children['recon.txt'] = F('# Notes de pivot\n- reliquaire garde les dossiers\n- ossuaire = sauvegardes\n', { owner: 'nocturne' });
    const services = {
      '10.66.0.40': [
        { port: 22, name: 'ssh', version: 'OpenSSH 7.4 (protocol 2.0)' },
        { port: 80, name: 'http', version: 'nginx 1.18.0' },
        { port: 3306, name: 'mysql', version: 'MySQL 5.7.33', state: 'filtered' },
      ],
      '10.66.0.70': [{ port: 22, name: 'ssh', version: 'OpenSSH 9.2' }, { port: 873, name: 'rsync', version: 'rsyncd 3.2.7' }],
    };
    const base = makeNmap(services, { reliquaire: '10.66.0.40', ossuaire: '10.66.0.70', seuil: '10.66.0.1' });
    w.tools.nmap = (a, S) => { g.state.flags.scanned = true; return base(a, S); };
  },
  noise: (cmd) => (cmd === 'nmap' ? { amount: 4, reason: 'scan détectable' } : null),
};

// ---------------------------------------------------------------------------
export const m5_portier = {
  id: 'a2m2', act: 2, title: 'ACTE II · Le Portier',
  host: 'seuil', user: 'nocturne', cwd: '/home/nocturne',
  brief:
`SSH exige une clé ou un mot de passe. Tu as exfiltré une sauvegarde d'empreintes
depuis OSSUAIRE : des mots de passe hachés. Casse celui du compte « relais »
avec un dictionnaire, puis franchis le SEUIL jusqu'à RELIQUAIRE.`,
  objectives: [
    { id: 'crack', label: 'Casser l’empreinte du compte relais (john + wordlist)', check: (w) => w.game.state.flags.cracked },
    { id: 'login', label: 'Te connecter en SSH à RELIQUAIRE avec le mot de passe trouvé', check: (w) => w.game.state.flags.onReliquaire },
  ],
  hints: [
    "Regarde le butin : « cat loot/hashes.txt ». Format user:empreinte.",
    "Lance john avec la liste fournie : « john --wordlist=/usr/share/wordlists/noms.txt loot/hashes.txt », puis « john --show loot/hashes.txt ».",
    "Connecte-toi en passant le mot de passe : « ssh -p <motdepasse> relais@10.66.0.40 ».",
  ],
  setup(w, g) {
    put(w, '/etc/hosts', F('127.0.0.1 localhost\n10.66.0.40 reliquaire\n', { owner: 'root' }));
    const home = node(w, '/home/nocturne');
    home.children['loot'] = D({
      'hashes.txt': F(`relais:${H.relais}\ngardien:${H.gardien}\n`, { owner: 'nocturne' }),
    }, { owner: 'nocturne' });
    put(w, '/usr/share/wordlists/noms.txt', F(['password', 'azerty', 'cendres', 'lune2019', 'confrerie', '123456', 'mara', 'corbeau'].join('\n') + '\n', { owner: 'root' }));
    w.tools.john = (a, S) => {
      const base = makeJohn({ [H.relais]: 'lune2019', [H.gardien]: 'C3nd43s#!' })(a, S);
      if ((base.out || '').includes('lune2019')) g.state.flags.cracked = true;
      return base;
    };
    // FS distant de RELIQUAIRE (compte relais, peu privilégié)
    const rroot = baseSystem('reliquaire', [{ name: 'relais', uid: 1001, gecos: 'relais' }, { name: 'gardien', uid: 1002 }]);
    put(rroot, '/home/relais/rappel.txt', F('Ne pas laisser la tâche cron de sauvegarde tourner en root...\n', { owner: 'relais' }));
    put(rroot, '/var/www/dossiers/.secret', F('reliquaire garde les dossiers compromettants dans /srv/reliquaire\n', { owner: 'www-data' }));
    w.remoteReliquaire = rroot;
    w.tools.ssh = makeSsh({
      'relais@10.66.0.40': {
        password: 'lune2019',
        onConnect: (S) => { g.state.flags.onReliquaire = true; return sshEnter(S, { root: rroot, host: 'reliquaire', user: 'relais', uid: 1001, motd: 'RELIQUAIRE — accès relais. Tout est surveillé.' }); },
      },
    });
  },
  noise: (cmd) => (cmd === 'ssh' ? { amount: 3, reason: 'tentative SSH' } : null),
};

// ---------------------------------------------------------------------------
export const m6_montee = {
  id: 'a2m3', act: 2, title: 'ACTE II · La Montée',
  host: 'reliquaire', user: 'relais', uid: 1001, cwd: '/home/relais',
  users: [{ name: 'relais', uid: 1001 }, { name: 'gardien', uid: 1002 }],
  brief:
`Te voilà sur RELIQUAIRE, mais simple « relais » : tu ne vois rien d'important.
Les dossiers des Cendres sont en /srv/reliquaire, lisibles par root seul.
Un administrateur négligent laisse toujours une faille : un programme qui
tourne en root, une tâche planifiée, un droit mal posé. Deviens root.`,
  objectives: [
    { id: 'find', label: 'Repérer le vecteur d’élévation (binaire SUID ou sudo permissif)', check: (w) => w.game.state.flags.foundVector },
    { id: 'root', label: 'Obtenir les privilèges root', check: (w) => w.game.state.flags.gotRoot },
    { id: 'loot', label: 'Lire le dossier scellé /srv/reliquaire/dossier-mara.txt',
      check: (w) => w.game.state.flags.readDossier },
  ],
  hints: [
    "Inventorie les SUID : « find / -perm -4000 -type f 2>/dev/null ». Et regarde « sudo -l » si disponible.",
    "Le binaire /usr/bin/vigile tourne en root (SUID) et lance un shell. L’administrateur l’a laissé exploitable.",
    "Exécute-le : « vigile » t’ouvre un shell root. Ensuite : « cat /srv/reliquaire/dossier-mara.txt ».",
  ],
  setup(w, g) {
    // On rejoue RELIQUAIRE directement (mission autonome), relais connecté.
    put(w, '/srv/reliquaire/dossier-mara.txt', F(
`DOSSIER — cible « Mara »
Vendue par l'actif interne CORBEAU (relais 10.8.0.6).
Livraison du dossier complet prévue vers SANCTUAIRE (serveur maître).
Clé d'accès au Sanctuaire : conservée par le Gardien.`, { owner: 'root', mode: 0o600 }));
    // binaire SUID exploitable : « vigile » ouvre un shell root
    put(w, '/usr/bin/vigile', F('\x7fELF  vigile — moniteur (lance /bin/bash -p)', { owner: 'root', group: 'root', mode: 0o4755, ftype: 'ELF 64-bit SUID root', builtin: 'vigile' }));
    put(w, '/home/relais/.bash_history', F('ls\nsudo -l\nvigile\n', { owner: 'relais' }));
    // sudo -l montre que relais peut lancer vigile (indice)
    w.sudo = { allowed: [], password: true };
    // commande custom « vigile »
    w.extra = w.extra || {};
    const origShellCmds = null;
    w.tools._vigile = true;
    // hook : find révèle le vecteur
    w._findHook = true;
  },
  on: {
    read: (d, w, g) => { if (d.path === '/srv/reliquaire/dossier-mara.txt') g.state.flags.readDossier = true; },
  },
  // On détecte le vecteur via l'exécution de find ou sudo -l (dans noise), et « vigile » via commande custom.
  noise: (cmd, rest, w) => {
    if (cmd === 'find' && rest.join(' ').includes('4000')) w.game.state.flags.foundVector = true;
    if (cmd === 'sudo' && rest[0] === '-l') w.game.state.flags.foundVector = true;
    return null;
  },
  // commande spéciale injectée
  commands: {
    vigile(args, w, g, S) {
      g.state.flags.foundVector = true;
      g.state.flags.gotRoot = true;
      S.w.sshStack ??= [];
      S.w.sshStack.push({ root: S.w.root, host: S.w.host, user: S.w.user, uid: S.w.uid, cwd: S.w.cwd, home: S.w.home, groups: S.w.groups });
      S.w.user = 'root'; S.w.uid = 0; S.w.groups = ['root']; S.w.home = '/root'; S.w.env.USER = 'root';
      return { out: 'vigile: moniteur lancé avec privilèges root.\n# shell root obtenu — « exit » pour redescendre.\n', err: '', code: 0 };
    },
  },
  sudoLHint: 'relais peut exécuter : (root) NOPASSWD: /usr/bin/vigile',
};

export const act2 = [m4_grille, m5_portier, m6_montee];
