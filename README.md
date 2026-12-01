# Terminal Noir

> Un thriller d'infiltration jouable dans un **vrai terminal Linux simulé**.
> Chaque niveau exige de vraies commandes — `grep`, `find`, `chmod`, `nmap`,
> `ssh`, `john`, `curl`, `iptables`, `kill`… — pour avancer dans une enquête
> OSINT puis une opération offensive complète. Univers noir, gothique, vampire.

13 missions réparties en 5 actes, du simple `ls` à l'injection SQL, l'élévation
de privilèges, l'éradication d'un implant et un assaut final en temps réel.

---

## Jouer tout de suite (web)

```bash
npm install
npm run dev
```

Ouvre l'URL affichée (mobile ou desktop). Rien d'autre à installer.

---

## Obtenir l'APK Android

Le build Android a besoin du SDK Android + Gradle. Trois voies, de la plus
simple à la plus manuelle.

### Voie 1 — GitHub Actions (recommandée, aucune install locale)

1. Pousse ce dépôt sur GitHub (compte **LonerFy**).
2. Onglet **Actions** → workflow **Build APK** → **Run workflow** (ou pousse sur `main`).
3. À la fin, télécharge l'artefact **`terminal-noir-debug-apk`** → `app-debug.apk`.
4. Pour une **Release** auto avec l'APK : pousse un tag `v1.0.0`.

Le workflow est déjà prêt dans `.github/workflows/android.yml`.

### Voie 2 — Build local en WSL (ton environnement habituel)

Prérequis : Node 18+, JDK 17, Android SDK (via Android Studio ou `sdkmanager`).

```bash
npm install
npm run build          # génère dist/
npx cap sync android   # copie dist/ dans le projet Android
cd android
./gradlew :app:assembleDebug
# APK → android/app/build/outputs/apk/debug/app-debug.apk
```

Installe-le : `adb install -r android/app/build/outputs/apk/debug/app-debug.apk`

### Voie 3 — Android Studio

`npx cap open android`, puis **Run** sur un appareil/émulateur, ou
**Build > Build APK(s)**.

---

## Déployer la version web (GitHub Pages)

`Settings > Pages > Source: GitHub Actions`. Le workflow `pages.yml` publie
`dist/` à chaque push sur `main`. Jouable depuis n'importe quel navigateur,
y compris mobile (PWA-friendly, plein écran).

---

## Structure

```
src/
  engine/
    fs.js       Système de fichiers virtuel (nœuds, permissions, chemins)
    shell.js    Shell simulé : pipes | , redirections > >>, &&/||/;, globs,
                substitution $(...), ~60 commandes POSIX
    util.js     Hash déterministe, base64, glob→regex, helpers
    game.js     Contrôleur : Trace/Intégrité, objectifs, indices, validation
  levels/
    helpers.js  Outils simulés : nmap, ssh, curl (web+SQLi/LFI/RCE), john, dig…
    act1.js     ACTE I  — L'Éveil        (OSINT & investigation)
    act2.js     ACTE II — Les Seuils     (recon, cassage, élévation)
    act3.js     ACTE III— Le Reliquaire  (injections SQL / LFI / commande)
    act4.js     ACTE IV — La Contagion   (réponse à incident, contre-virus)
    act5.js     ACTE V  — L'Assaut       (infiltration & assaut temps réel)
    index.js    Assemblage des 13 missions
  main.js       Interface mobile (écrans, terminal, méabres, sauvegarde)
  styles.css    Thème noir gothique monochrome
android/        Projet Capacitor (régénérable avec `npx cap add android`)
```

## Vérifier que tout est jouable

```bash
node test/walkthrough.mjs   # joue automatiquement les 13 missions
```

---

## Notes de conception

- **Vrai parsing shell** : quotes simples (littérales) vs doubles (expansion),
  globbing, permissions Unix réelles (lire/écrire/exécuter, SUID, propriétaire,
  groupe). Supprimer un fichier root dans un dossier qu'on possède **marche** ;
  le `chmod` dessus **échoue** — comme dans la vraie vie.
- **Deux jauges** : `Trace` (détection ennemie — monte avec les actions
  bruyantes, 100 % = repéré) et `Intégrité`. L'acte V fait monter la Trace à
  chaque tour : pression en temps réel.
- **Pédagogie réelle** : SQLi (`' OR '1'='1`, `UNION SELECT`), traversée de
  chemin (`../../etc/passwd`), injection de commande (`;whoami`), SUID
  (`find / -perm -4000`), persistance cron, blocage C2 (`iptables -j DROP`).
- Progression et meilleurs scores sauvegardés en local (`localStorage`).

Conçu pour être repris et étendu avec Claude Code — voir `CLAUDE.md`.
