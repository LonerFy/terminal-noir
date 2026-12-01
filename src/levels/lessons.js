// Leçons affichées avant le premier acte (mode Apprentissage).
// Chaque leçon : notions clés + exemples concrets, dans le ton du jeu.

export const LESSONS = {
  1: {
    title: 'Leçon I — Lire une machine',
    intro: "Avant de forcer quoi que ce soit, un opérateur OBSERVE. Ces commandes servent à explorer un système et à en extraire l'information.",
    cards: [
      { c: 'Se repérer', b: 'ls liste un dossier, cd y entre, pwd dit où tu es, cat affiche un fichier.', e: 'ls -la      # tout, détaillé\ncd .veille  # entrer\ncat note.txt' },
      { c: 'Fichiers cachés', b: 'Un nom qui commence par un point est caché. Les secrets s’y planquent.', e: 'ls -la   # révèle .ssh, .veille…' },
      { c: 'Filtrer avec grep', b: 'grep garde les lignes contenant un motif. -i ignore la casse, -n numérote.', e: "grep -n 03:12 auth.log" },
      { c: 'Enchaîner avec |', b: 'Le pipe branche une sortie sur l’entrée suivante. Petits outils combinés.', e: 'cat data | grep cible | cut -d: -f2' },
      { c: 'Métadonnées & encodage', b: 'Les images cachent du GPS (exiftool). Le base64 se décode (ce n’est pas du chiffrement).', e: 'exiftool photo.jpg\necho … | base64 -d' },
    ],
  },
  2: {
    title: 'Leçon II — Entrer',
    intro: "Passer d'observateur à intrus : cartographier le réseau, casser une authentification, puis grimper en privilèges.",
    cards: [
      { c: 'Scanner', b: 'nmap révèle les ports ouverts (les portes). -sV devine le logiciel et sa version.', e: 'nmap -sV 10.66.0.40' },
      { c: 'Casser un hash', b: 'Les mots de passe sont stockés hachés. john essaie un dictionnaire contre le hash.', e: 'john --wordlist=noms.txt hashes.txt\njohn --show hashes.txt' },
      { c: 'Se connecter', b: 'ssh ouvre un shell distant. Par mot de passe ou par clé.', e: 'ssh -p motdepasse relais@10.66.0.40' },
      { c: 'Élever ses droits', b: 'find -perm -4000 trouve les binaires SUID (exécutés en root). sudo -l montre tes droits root.', e: 'find / -perm -4000 -type f\nsudo -l' },
    ],
  },
  3: {
    title: 'Leçon III — Injecter',
    intro: "Les failles web naissent d'une seule erreur : faire confiance à l'entrée de l'utilisateur. Trois façons d'en abuser.",
    cards: [
      { c: 'curl, ton navigateur en ligne', b: '-d envoie des données (POST), ?clé=valeur passe des paramètres.', e: 'curl -d "user=a&pass=b" http://site/login' },
      { c: 'Injection SQL', b: "Glisser du SQL dans un champ. ' OR '1'='1 rend la condition vraie ; UNION SELECT vole d’autres tables.", e: `curl "http://site/search?q=x' UNION SELECT user,pass FROM comptes-- "` },
      { c: 'Traversée de chemin', b: '../ remonte d’un dossier. Non filtré, on lit tout le serveur.', e: 'curl "http://site/lire?doc=../../../etc/passwd"' },
      { c: 'Injection de commande', b: '; enchaîne ta commande derrière celle du serveur.', e: 'curl "http://site/diag?host=x;whoami"' },
    ],
  },
  4: {
    title: 'Leçon IV — Nettoyer',
    intro: "Côté défense maintenant. Détecter un implant, comprendre comment il survit, puis l'éradiquer dans le bon ordre.",
    cards: [
      { c: 'Voir les processus', b: 'ps aux liste tout ce qui tourne. Une charge CPU anormale ou un chemin louche (/tmp/.x) = suspect.', e: 'ps aux' },
      { c: 'Repérer le canal C2', b: 'ss / netstat montrent les connexions. Une IP sortante inconnue = exfiltration.', e: 'ss -l' },
      { c: 'La persistance', b: 'crontab -l liste les tâches planifiées. Un malware s’y réinstalle toutes les X min.', e: 'crontab -l' },
      { c: 'Éradiquer dans l’ordre', b: 'Couper (iptables) → persistance (rm cron) → tuer (kill) → effacer. Sinon il renaît.', e: 'iptables -A INPUT -s IP -j DROP\nkill 1337' },
    ],
  },
  5: {
    title: 'Leçon V — Frapper vite',
    intro: "L'assaut final est chronométré : la jauge Trace monte à chaque action. Efficacité et enchaînements font la différence.",
    cards: [
      { c: 'La pression', b: 'Chaque commande te rapproche de la détection (Trace 100 % = repéré). Pas d’action perdue.', e: 'statut   # voir ta trace' },
      { c: 'Enchaîner', b: '&& enchaîne deux commandes en une saisie : la 2ᵉ ne part que si la 1ʳᵉ réussit.', e: 'cp preuve.txt butin/ && sha256sum butin/preuve.txt > h' },
      { c: 'Exfiltrer proprement', b: 'cp copie, sha256sum prouve l’intégrité de la preuve.', e: 'sha256sum preuve.txt > preuve.sha256' },
      { c: 'Effacer ses traces', b: ': > fichier vide un fichier sans le supprimer (le journal reste, mais propre).', e: ': > /var/log/auth.log' },
    ],
  },
};

export const SANDBOX_INTRO = `Terminal libre — aucune mission, aucune Trace.
Un petit système d'entraînement est monté sous /home/apprenti.
Teste tout ce que tu veux : ls, grep, find, chmod, pipes, awk…
Tape « aide » pour la liste des commandes, « defis » pour des petits défis.`;
