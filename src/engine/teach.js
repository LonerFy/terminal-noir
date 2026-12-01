// Explications pédagogiques « pourquoi ça marche », déclenchées après une
// commande réussie quand le mode Apprentissage est actif. Chaque notion ne
// s'affiche qu'une fois par mission.

// Chaque règle : { id, when(cmd, args, line, world, res), text }
// - cmd  : premier mot (ex. 'find')
// - args : tableau des arguments
// - line : ligne complète saisie
// - res  : résultat du shell { out, err, code }
export const TEACH_RULES = [
  {
    id: 'ls-a',
    when: (c, a) => c === 'ls' && a.some((x) => /^-\w*a/.test(x)),
    text: "ls -a montre AUSSI les fichiers cachés (ceux dont le nom commence par un point). Sous Linux, un point en début de nom = fichier caché, souvent de la config… ou des secrets planqués.",
  },
  {
    id: 'pipe',
    when: (c, a, line) => / \| /.test(line),
    text: "Le pipe « | » branche la sortie d'une commande sur l'entrée de la suivante. C'est la philosophie Unix : de petits outils qu'on enchaîne (ex. cat fichier | grep motif | sort).",
  },
  {
    id: 'redirect',
    when: (c, a, line) => /[^|]>>?\s*\S/.test(line) && !/^echo .*\$/.test(line),
    text: "« > » écrit la sortie dans un fichier (en écrasant), « >> » ajoute à la fin. C'est ainsi qu'on sauvegarde un résultat au lieu de l'afficher.",
  },
  {
    id: 'grep',
    when: (c) => c === 'grep',
    text: "grep filtre les lignes qui contiennent un motif. -i ignore la casse, -r cherche dans tous les sous-dossiers, -n ajoute le n° de ligne, -v inverse (lignes qui NE contiennent PAS).",
  },
  {
    id: 'find-perm',
    when: (c, a, line) => c === 'find' && /-perm/.test(line),
    text: "find -perm -4000 liste les binaires SUID : des programmes qui s'exécutent avec les droits de leur PROPRIÉTAIRE (souvent root), pas les tiens. Mal configurés, ils ouvrent une élévation de privilèges.",
  },
  {
    id: 'find',
    when: (c, a, line) => c === 'find' && !/-perm/.test(line),
    text: "find parcourt l'arborescence. -name filtre par nom (avec * comme joker), -type f|d limite aux fichiers/dossiers, -user filtre par propriétaire.",
  },
  {
    id: 'chmod',
    when: (c) => c === 'chmod',
    text: "chmod change les droits. En octal : chiffre par classe (propriétaire, groupe, autres), chaque chiffre = r(4)+w(2)+x(1). Donc 600 = le propriétaire lit/écrit, personne d'autre n'a rien.",
  },
  {
    id: 'rm-dir',
    when: (c, a, line, w, res) => c === 'rm' && res.code === 0,
    text: "Détail clé Unix : pouvoir SUPPRIMER un fichier dépend des droits d'écriture sur le DOSSIER, pas sur le fichier. C'est pourquoi on efface parfois un fichier root qu'on ne peut même pas modifier.",
  },
  {
    id: 'exif',
    when: (c) => c === 'exiftool',
    text: "Les photos embarquent des métadonnées EXIF : modèle d'appareil, date, et surtout coordonnées GPS. En OSINT, une seule image peut révéler un lieu précis.",
  },
  {
    id: 'base64',
    when: (c, a, line) => c === 'base64' || / base64 /.test(line),
    text: "Le base64 n'est PAS du chiffrement : c'est juste un ré-encodage réversible. « base64 -d » le décode instantanément. On s'en sert pour transporter du binaire en texte — jamais pour cacher un secret.",
  },
  {
    id: 'nmap',
    when: (c) => c === 'nmap',
    text: "nmap scanne les ports ouverts d'une machine = ses portes d'entrée. -sV interroge chaque service pour deviner le logiciel et sa version — une version ancienne trahit souvent une faille connue.",
  },
  {
    id: 'john',
    when: (c) => c === 'john',
    text: "Un mot de passe n'est pas stocké en clair mais sous forme d'empreinte (hash). John tente des millions de mots d'un dictionnaire, les hache, et compare : c'est une attaque par dictionnaire. D'où l'importance de mots de passe non devinables.",
  },
  {
    id: 'ssh',
    when: (c) => c === 'ssh',
    text: "ssh ouvre un shell sur une machine distante, chiffré. L'authentification se fait par mot de passe ou par clé. Une clé privée lisible par d'autres (droits trop larges) est aussitôt rejetée par ssh.",
  },
  {
    id: 'sudo-l',
    when: (c, a) => c === 'sudo' && a[0] === '-l',
    text: "sudo -l liste ce que tu as le droit d'exécuter en root. Une règle trop permissive (un binaire qui lance un shell) = une élévation de privilèges offerte.",
  },
  {
    id: 'sqli',
    when: (c, a, line) => /union\s+select|'\s*or\s*'?1'?\s*=\s*'?1|or\s+1=1/i.test(line),
    text: "Injection SQL : l'appli colle ton texte dans sa requête sans le filtrer. « ' OR '1'='1 » rend la condition toujours vraie (contournement), « UNION SELECT » colle les résultats d'une 2ᵉ requête (vol de données). La parade : des requêtes paramétrées.",
  },
  {
    id: 'lfi',
    when: (c, a, line) => /\.\.\//.test(line) && /curl|wget/.test(c),
    text: "Traversée de chemin (LFI) : « ../ » remonte d'un dossier. Si une page ne filtre pas, « ../../../../etc/passwd » sort de la zone web et lit n'importe quel fichier du serveur.",
  },
  {
    id: 'rce',
    when: (c, a, line) => /curl|wget/.test(c) && /[;|&]\s*(whoami|cat|id|ls)/.test(line),
    text: "Injection de commande : l'appli passe ton texte à un shell système. « ; » enchaîne TA commande derrière la sienne — tu exécutes ce que tu veux sur le serveur. Ne jamais construire une commande shell avec une entrée utilisateur brute.",
  },
  {
    id: 'ss',
    when: (c, a, line) => c === 'ss' || c === 'netstat',
    text: "ss/netstat listent les connexions réseau. En réponse à incident, une connexion sortante vers une IP inconnue trahit souvent un canal de commande (C2) par lequel un implant exfiltre des données.",
  },
  {
    id: 'crontab',
    when: (c) => c === 'crontab',
    text: "cron planifie des tâches répétées. Les malwares s'en servent pour la PERSISTANCE : se relancer toutes les X minutes. Tuer le processus sans supprimer sa tâche cron = il renaît au tour suivant.",
  },
  {
    id: 'iptables',
    when: (c) => c === 'iptables',
    text: "iptables est le pare-feu du noyau. « -A INPUT -s IP -j DROP » jette tout paquet venant de cette IP : on coupe ainsi un canal C2 ou un attaquant, sans toucher au reste du trafic.",
  },
  {
    id: 'kill',
    when: (c) => c === 'kill',
    text: "kill envoie un signal à un processus par son PID (son numéro, vu avec ps). Par défaut il demande au processus de s'arrêter proprement ; kill -9 le force.",
  },
  {
    id: 'sha256',
    when: (c) => c === 'sha256sum',
    text: "sha256sum calcule une empreinte unique d'un fichier. Même empreinte = fichier identique au bit près. On s'en sert pour prouver l'intégrité d'une preuve (qu'elle n'a pas été altérée).",
  },
  {
    id: 'awk',
    when: (c) => c === 'awk',
    text: "awk découpe chaque ligne en champs (séparateur -F) et en affiche certains : $1 = 1ᵉʳ champ, $2 le 2ᵉ… Parfait pour extraire une colonne d'un fichier structuré (ex. awk -F: '{print $1}').",
  },
  {
    id: 'cut',
    when: (c) => c === 'cut',
    text: "cut extrait des colonnes : -d définit le séparateur, -f choisit les champs (ex. cut -d: -f2). Plus simple qu'awk quand on veut juste des colonnes.",
  },
];

/** Renvoie le texte à afficher pour cette commande, ou null. Marque la notion comme vue. */
export function teachFor(line, world, res, seen) {
  const parts = line.trim().split(/\s+/);
  const cmd = parts[0];
  const args = parts.slice(1);
  for (const r of TEACH_RULES) {
    if (seen[r.id]) continue;
    let hit = false;
    try { hit = r.when(cmd, args, line, world, res); } catch { hit = false; }
    if (hit) { seen[r.id] = true; return r.text; }
  }
  return null;
}
