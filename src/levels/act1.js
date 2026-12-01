// ACTE I — L'ÉVEIL · OSINT & investigation sur ta propre machine.
import { F, D, put, getNode, contentOf, b64enc } from './helpers.js';
import { makeExif } from './helpers.js';

const node = (w, p) => getNode(w.root, p);
const read = (w, p) => { const n = node(w, p); return n ? contentOf(n, w) : ''; };
const mode = (w, p) => { const n = node(w, p); return n ? (n.mode & 0o777) : -1; };

// ---------------------------------------------------------------------------
export const m1_cendres = {
  id: 'a1m1', act: 1, title: 'ACTE I · Cendres froides',
  host: 'nokturne', user: 'nocturne', groups: ['nocturne', 'adm'],
  cwd: '/home/nocturne', home: '/home/nocturne',
  motd: 'Nyx Linux 13 — poste NOKTURNE. Dernière veille : interrompue.',
  brief:
`Tu te réveilles devant un écran. Aucun souvenir, un seul nom qui remonte :
MARA. Elle t'a laissé ce poste et, quelque part dedans, la vérité.
Quelqu'un dans le réseau l'a vendue à la Confrérie des Cendres.
Fouille la machine. Trouve le pseudonyme de celui qui l'a trahie.`,
  objectives: [
    { id: 'readnote', label: 'Lire le dernier message de Mara', check: (w) => w.game.state.flags.noteRead },
    { id: 'logins', label: 'Repérer dans les journaux la session suspecte', check: (w) => w.game.state.flags.sawLog },
    { id: 'traitre', label: 'Nommer le pseudonyme du traître (valider <pseudo>)',
      answer: { accept: ['corbeau', 'le corbeau', 'corvus'], success: 'Le Corbeau. Mara t’avait prévenue dans ses notes. Il paiera.' } },
  ],
  hints: [
    "Les fichiers qui commencent par un point sont cachés : « ls -la » dans ton dossier personnel.",
    "Mara cachait ses messages dans ~/.veille/. Lis-les avec cat.",
    "Le journal /var/log/auth.log liste les connexions. Filtre les sessions ouvertes la nuit : « grep 'session opened' /var/log/auth.log » puis recoupe avec le pseudo cité par Mara.",
  ],
  setup(w) {
    const home = node(w, '/home/nocturne');
    home.children['.veille'] = D({
      'adieu.txt': F(
`Si tu lis ceci, c'est que je n'ai pas pu revenir.
Ils savaient où je serais. Quelqu'un a parlé.
Trois personnes avaient l'heure du rendez-vous : Faucon, le Corbeau, Nyssa.
J'ai vérifié les accès de cette nuit-là. Regarde toi-même les journaux.
Celui qui s'est connecté à 03:12, c'est lui. - M.`, { owner: 'nocturne' }),
      'contacts.txt': F('Faucon   -> antenne sud\nle Corbeau -> relais, accès admin\nNyssa    -> couverture presse\n', { owner: 'nocturne' }),
    }, { owner: 'nocturne', mode: 0o700 });
    home.children['notes.md'] = F('# Veille\n- Ne jamais réutiliser les clés.\n- La Confrérie écoute tout.\n', { owner: 'nocturne' });
    put(w, '/var/log/auth.log', F(
`Nov 18 22:01:07 nokturne sshd[2011]: session opened for user nocturne by (uid=0)
Nov 19 03:12:44 nokturne sshd[4120]: Accepted publickey for relais from 10.8.0.6 port 51044
Nov 19 03:12:44 nokturne sshd[4120]: session opened for user relais by (uid=0)
Nov 19 03:19:02 nokturne sshd[4120]: session closed for user relais
Nov 20 21:40:11 nokturne sshd[6600]: session opened for user nocturne by (uid=0)
`, { owner: 'root', group: 'adm', mode: 0o640 }));
    put(w, '/etc/passwd', F(read(w, '/etc/passwd').replace(/\n$/, '') + '\nrelais:x:1001:1001:relais (le Corbeau):/home/relais:/bin/bash\n', { owner: 'root' }));
    // marquage de lecture
    w.net = {};
  },
  on: {
    read: (d, w, g) => {
      if (d.path === '/home/nocturne/.veille/adieu.txt') g.state.flags.noteRead = true;
      if (d.path === '/var/log/auth.log') g.state.flags.sawLog = true;
    },
  },
  noise: () => null,
};

// ---------------------------------------------------------------------------
export const m2_negatif = {
  id: 'a1m2', act: 1, title: 'ACTE I · Le négatif',
  host: 'nokturne', user: 'nocturne',
  brief:
`Le Corbeau — relais, accès admin — travaille pour les Cendres.
Mara t'a laissé une dernière image avant de disparaître : elle photographiait
toujours ses points de chute. Une photo parle plus qu'un fichier texte :
elle porte en elle le lieu et l'heure. Retrouve le lieu du prochain contact.`,
  objectives: [
    { id: 'exif', label: 'Lire les métadonnées de la photo', check: (w) => w.game.state.flags.exifRead },
    { id: 'ville', label: 'Identifier la ville du point de chute (valider <ville>)',
      answer: { accept: ['cotonou'], success: 'Cotonou. Les coordonnées EXIF pointent sur le port. C’est là.' } },
    { id: 'message', label: 'Décoder le message dissimulé dans la légende (valider <mot>)',
      answer: { accept: ['sanctuaire', 'le sanctuaire'], success: 'Mot de passe de contact : SANCTUAIRE.' } },
  ],
  hints: [
    "Les images cachent des métadonnées EXIF : « exiftool contact.jpg ».",
    "Le champ GPS donne latitude/longitude. 6.36 N, 2.42 E, c'est une capitale côtière d'Afrique de l'Ouest.",
    "Le champ « Comment » est encodé. Récupère-le et passe-le dans « base64 -d ».",
  ],
  setup(w) {
    const home = node(w, '/home/nocturne');
    home.children['contact.jpg'] = F('\xff\xd8\xff\xe0JFIF....(binaire)....', {
      owner: 'nocturne', ftype: 'JPEG image data, Exif standard',
      meta: {
        exif: {
          'File Type': 'JPEG', 'Camera Model Name': 'Pixel 7',
          'Date/Time Original': '2026:11:23 21:00:00',
          'GPS Latitude': '6 deg 21\' 58.0" N', 'GPS Longitude': '2 deg 25\' 40.0" E',
          'GPS Position': '6.3661 N, 2.4278 E',
          'User Comment': b64enc('rdv port. mot: SANCTUAIRE'),
          'Image Description': 'quai 4, minuit',
        },
      },
    });
    w.tools.exiftool = makeExif();
  },
  on: { read: () => {} },
  noise: () => null,
};
// repère la lecture exif : exiftool pose un flag via wrapper
m2_negatif.setup = ((orig) => function (w, g) {
  orig(w, g);
  const base = w.tools.exiftool;
  w.tools.exiftool = (a, S) => { g.state.flags.exifRead = true; return base(a, S); };
})(m2_negatif.setup);

// ---------------------------------------------------------------------------
export const m3_clef = {
  id: 'a1m3', act: 1, title: 'ACTE I · La clé sous la pierre',
  host: 'nokturne', user: 'nocturne',
  brief:
`Avant de sortir dans la nuit, verrouille ta propre tanière.
Le Corbeau s'est connecté avec une clé : il a pu en semer d'autres.
Ta clé privée traîne, lisible par tout le monde — suicide.
Et il reste une porte dérobée à condamner. Mets de l'ordre.`,
  objectives: [
    { id: 'perm', label: 'Protéger ta clé privée (droits 600, lisible par toi seul)',
      check: (w) => mode(w, '/home/nocturne/.ssh/id_ed25519') === 0o600 },
    { id: 'backdoor', label: 'Trouver et neutraliser le binaire piégé (SUID root dans /tmp ou /opt)',
      check: (w) => {
        const b = node(w, '/opt/.cache/revshell');
        return !b || (b.mode & 0o4000) === 0; // retiré, ou bit SUID enlevé
      } },
    { id: 'seal', label: 'Sceller la tanière : créer ~/VEROUILLE avec le mot SANCTUAIRE dedans',
      check: (w) => /sanctuaire/i.test(read(w, '/home/nocturne/VEROUILLE')) },
  ],
  hints: [
    "Pour la clé : « chmod 600 ~/.ssh/id_ed25519 ». 600 = lecture/écriture pour toi, rien pour les autres.",
    "Cherche les binaires SUID : « find / -perm -4000 -type f 2>/dev/null ». L'intrus l'a planqué sous /opt/.cache.",
    "Il appartient à root : tu ne peux pas le « chmod ». Mais supprimer un fichier dépend des droits du DOSSIER, pas du fichier — et /opt/.cache t’appartient. Fais « rm /opt/.cache/revshell », puis « echo SANCTUAIRE > ~/VEROUILLE ».",
  ],
  setup(w) {
    const home = node(w, '/home/nocturne');
    home.children['.ssh'] = D({
      'id_ed25519': F('-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAA...MARA...\n-----END OPENSSH PRIVATE KEY-----\n', { owner: 'nocturne', mode: 0o666 }),
      'id_ed25519.pub': F('ssh-ed25519 AAAAC3Nz...MARA nocturne@nokturne\n', { owner: 'nocturne', mode: 0o644 }),
      'known_hosts': F('', { owner: 'nocturne', mode: 0o644 }),
    }, { owner: 'nocturne', mode: 0o700 });
    put(w, '/opt/.cache/revshell', F('\x7fELF  reverse shell implant  connect 10.8.0.6:4444', {
      owner: 'root', group: 'root', mode: 0o4755, ftype: 'ELF 64-bit LSB executable (porte dérobée)',
    }));
    const cache = node(w, '/opt/.cache');
    cache.mode = 0o777; cache.owner = 'nocturne'; // tu peux rm dedans
  },
  on: {},
  noise: () => null,
};

export const act1 = [m1_cendres, m2_negatif, m3_clef];
