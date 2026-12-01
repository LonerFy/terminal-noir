# CLAUDE.md — Terminal Noir

Contexte pour reprendre le projet avec Claude Code.

## Ce que c'est
Jeu web (Vite, JS pur, sans framework) empaqueté en APK Android via Capacitor.
Un faux terminal Linux où le joueur tape de vraies commandes pour progresser
dans une histoire d'infiltration/cybersécurité. Univers noir gothique-vampire
(« mon univers » : noir monochrome, accent rouge sang, mode sombre).

## Architecture (voir README pour l'arbre complet)
- `src/engine/` — cœur **sans DOM**, testable sous Node :
  - `fs.js` FS virtuel + permissions ; `shell.js` parseur + commandes ;
    `game.js` contrôleur de mission (jauges, objectifs, indices, validation).
- `src/levels/` — contenu. Une mission = un objet `{ id, act, title, brief,
  objectives[], hints[], setup(world,game), on{}, noise(), commands{} }`.
  `helpers.js` fournit les simulateurs d'outils (`makeNmap`, `makeSsh`,
  `makeCurl`, `makeJohn`, `makeDig`, `sshEnter`…).
- `src/main.js` + `src/styles.css` — UI mobile.

## Règles d'or pour modifier
1. **Toute logique de jeu reste dans `engine/` + `levels/` (zéro DOM)** pour
   que `node test/walkthrough.mjs` continue de tout valider.
2. Après **chaque** changement de gameplay, lance `node test/walkthrough.mjs` :
   il doit afficher « TOUTES LES MISSIONS SONT JOUABLES ». Ajoute la solution
   de toute nouvelle mission dans `test/walkthrough.mjs` (objet `SOL`).
3. Un objectif se valide de 2 façons :
   - `check(world, shell, state) -> bool` (état du FS / processus / pare-feu),
   - ou `answer: { accept:[...], test? , success }` validé par `valider <x>`.
4. Rendre une commande « bruyante » : `noise(cmd, args, world)` renvoie
   `{ amount, reason }` pour faire monter la Trace. Temps réel : `onTurn`.
5. Garde les textes en français, le ton sobre et gothique.

## Ajouter une mission
1. Crée l'objet mission dans le bon `actN.js`, exporte-le, ajoute-le au tableau
   de l'acte.
2. Ajoute son entrée `SOL` dans `test/walkthrough.mjs`.
3. `node test/walkthrough.mjs` → vert.
4. `npm run build` pour revalider le bundle.

## Build
- Web : `npm run dev` / `npm run build`.
- APK : `npm run build && npx cap sync android && (cd android && ./gradlew :app:assembleDebug)`.
  (Nécessite JDK 17 + Android SDK. Sinon, GitHub Actions « Build APK ».)
- `appId` = `com.lonerfy.terminalnoir` (voir `capacitor.config.json`).

## À faire / idées d'extension
- Acte VI (post-exploitation : pivot multi-hôtes, tunnels).
- Sauvegarde cloud / classement.
- Mode « bac à sable » : terminal libre sans mission.
- Son d'ambiance (dark ambient) togglable.
- Localisation EN (Donald est bilingue ; viser le Play Store international).

Préférences : pas de trailer « Co-Authored-By / Claude-Session » dans les
commits. Messages d'équipe/Play Store en anglais ; ce README/CLAUDE en français.
