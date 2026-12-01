// Bac à sable : terminal libre, sans mission ni Trace. Pour s'entraîner.
import { F, D, put, getNode, contentOf } from './helpers.js';
import { SANDBOX_INTRO } from './lessons.js';

const node = (w, p) => getNode(w.root, p);

export const sandbox = {
  id: 'sandbox', act: 0, sandbox: true,
  title: 'Bac à sable', host: 'atelier', user: 'apprenti',
  home: '/home/apprenti', cwd: '/home/apprenti',
  motd: 'ATELIER — terminal d’entraînement. Rien à craindre ici.',
  brief: SANDBOX_INTRO,
  objectives: [], hints: [],
  setup(w) {
    const home = node(w, '/home/apprenti');
    home.children['lisez-moi.txt'] = F(
`Bienvenue dans l'atelier.
Essaie par exemple :
  ls -la
  cat agents.csv
  grep actif agents.csv
  cat agents.csv | awk -F, '{print $1}'
  cut -d, -f2 agents.csv
  find . -name "*.txt"
  echo "test" > essai.txt && cat essai.txt
  chmod 600 journal/secret.txt ; ls -la journal
Tape « defis » pour de petits exercices guidés.
`, { owner: 'apprenti' });
    home.children['agents.csv'] = F(
`nom,statut,ville\nMara,disparu,Cotonou\nCorbeau,traitre,Porto-Novo\nNyssa,actif,Cotonou\nFaucon,actif,Lagos\n`, { owner: 'apprenti' });
    home.children['journal'] = D({
      'jour1.log': F('[ok] reveil\n[ok] cafe\n[FAIL] motivation\n[ok] code\n', { owner: 'apprenti' }),
      'secret.txt': F('rien d\'important ici, c\'est pour s\'entrainer sur chmod\n', { owner: 'apprenti', mode: 0o644 }),
    }, { owner: 'apprenti' });
    home.children['notes'] = D({
      'linux.md': F('# Mémo\n- tout est fichier\n- | enchaine\n- > redirige\n', { owner: 'apprenti' }),
      'todo.txt': F('apprendre grep\napprendre find\napprendre awk\napprendre chmod\n', { owner: 'apprenti' }),
    }, { owner: 'apprenti' });
    put(w, '/opt/coffre/tresor.txt', F('bravo, tu sais explorer !\n', { owner: 'apprenti', mode: 0o644 }));
    put(w, '/var/log/acces.log', F('192.168.1.10 - GET /\n192.168.1.99 - POST /login\n192.168.1.10 - GET /img\n', { owner: 'apprenti' }));
  },
  // petits défis facultatifs
  commands: {
    defis(args, w) {
      const lines = [
        '— Défis d’entraînement (aucune validation, juste pour pratiquer) —',
        '',
        '1. Affiche uniquement la colonne « ville » de agents.csv.',
        '   (indice : cut -d, -f3   ou   awk -F, \'{print $3}\')',
        '2. Liste les agents « actif » seulement.',
        '   (indice : grep actif agents.csv)',
        '3. Compte les lignes [FAIL] dans journal/jour1.log.',
        '   (indice : grep -c FAIL journal/jour1.log)',
        '4. Trouve tous les fichiers .txt sous ton dossier.',
        '   (indice : find . -name "*.txt")',
        '5. Rends journal/secret.txt lisible par toi seul (600), puis vérifie.',
        '   (indice : chmod 600 journal/secret.txt ; ls -la journal)',
        '6. Trouve le fichier « tresor.txt » quelque part sur le système.',
        '   (indice : find / -name tresor.txt 2>/dev/null)',
        '',
        'Reviens au menu quand tu veux : bouton ‹ en haut à gauche.',
      ];
      return { out: lines.join('\n') + '\n', err: '', code: 0 };
    },
  },
  noise: () => null,
};
