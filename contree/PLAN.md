# Belote Contrée — plan de réalisation

Jeu de belote contrée jouable dans le navigateur (téléphone, tablette, ordinateur),
en solo contre une IA forte ou en ligne entre appareils, hébergé sur GitHub Pages
dans le dossier `/contree` de ce dépôt.

URL cible : `https://dov1906.github.io/dov1906/contree/`

## 1. Décisions prises

| Sujet | Décision |
|---|---|
| Règles | Mode « Contrée » de belote.com, pur : pas de Sans Atout / Tout Atout, pas d'annonces (sauf belote-rebelote) |
| En ligne | Sans compte : salons privés avec code, connexion directe WebRTC, relais public chiffré en secours |
| Style | Plusieurs thèmes : tapis vert (défaut), sombre premium, bleu ; deux dos de cartes |
| Hébergement | Dossier `/contree` de ce dépôt, mise en ligne par pull request vers `main` |
| Design | Entièrement original (cartes, table, sons). On reprend les règles de belote.com, pas son apparence |
| Langue | Français |

## 2. Règles (mode Contrée)

Toutes les valeurs chiffrées vivent dans un seul fichier (`js/engine/ruleset.js`) pour
pouvoir être corrigées sans toucher au reste.

- 32 cartes, 4 joueurs, 2 équipes (Nord-Sud / Est-Ouest), 8 cartes chacun, distribution 3-2-3,
  pas de battage entre les donnes (coupe uniquement), comme à une vraie table.
- Ordre et valeur à l'atout : V 20, 9 14, As 11, 10 10, R 4, D 3, 8 0, 7 0.
  Hors atout : As 11, 10 10, R 4, D 3, V 2, 9 0, 8 0, 7 0. Dix de der : 10. Total 162.
- Enchères : 80 à 160 par pas de 10, puis Capot, puis Générale ; chaque enchère nomme une couleur
  et doit dépasser la précédente. Passe autorisée. Quatre passes d'entrée : on redonne, le donneur tourne.
  Trois passes après une enchère : le contrat est fixé.
- Contre : par un adversaire du dernier enchérisseur ; il clôt les surenchères.
  Surcontre : par le camp preneur ; il clôt immédiatement les enchères.
- Jeu de la carte : fournir à la couleur ; sinon couper si le partenaire n'est pas maître ;
  monter à l'atout obligatoire ; pisser (défausser sous-atout) seulement si on ne peut pas monter ;
  si le partenaire est maître, défausse libre.
- Belote-rebelote : 20 points au détenteur du Roi et de la Dame d'atout, annoncée en les jouant.
- Capot : les 8 plis pour l'équipe. Générale : les 8 plis pour un seul joueur.
- Fin de partie : première équipe au score cible (choix à la création : 1000, 1500, 2000).
  Égalité : l'équipe qui gagne la dernière donne l'emporte.

### Barème (à verrouiller en phase 1)

Le tableau exact de belote.com est publié en image ; il sera relu et recopié en phase 1.
Valeurs de départ, d'après la page d'aide belote.com :

| Cas | Camp preneur | Défense |
|---|---|---|
| Contrat réussi | points faits + contrat (+ belote) | points faits (+ belote) |
| Contrat chuté | 0 (+ belote) | 162 + contrat (+ belote) |
| Contré réussi | points faits + contrat × 2 | 0 |
| Contré chuté | 0 | 162 + contrat × 2 |
| Surcontré | même logique, contrat × 4 | |

Le contrat est réussi dès que le camp preneur atteint la valeur annoncée (80 pile suffit pour 80).

### Points à confirmer avec toi

1. Sens du jeu : belote.com indique le sens des aiguilles d'une montre. Défaut retenu : celui de
   belote.com, avec un réglage pour inverser.
2. Score cible par défaut : 1000 (modifiable à la création de la table).
3. La belote compte-t-elle pour atteindre le contrat ? Défaut retenu : oui.
4. Valeur du Capot et de la Générale au barème : 250 / 500 par défaut, à recouper avec le tableau belote.com.

## 3. Architecture

Sans étape de build, comme `kanski/` : modules ES natifs, JavaScript avec JSDoc et `// @ts-check`
(vérifié par `tsc --noEmit` en développement), aucune dépendance chargée depuis un CDN.

```
contree/
  index.html  manifest.webmanifest  sw.js  icons/
  css/        base.css  table.css  cards.css  ui.css  themes.css
  js/
    engine/   ruleset.js  cards.js  rng.js  bidding.js  rules.js  scoring.js  game.js
    ai/       worker.js  infer.js  sampler.js  solver.js  play.js  bid.js  heuristics.js  levels.js
    net/      protocol.js  crypto.js  signaling.js  webrtc.js  relay.js  transport.js
              host.js  client.js  room.js
    ui/       app.js  lobby.js  table.js  hand.js  bidding-panel.js  scoreboard.js
              animations.js  cards-svg.js  sounds.js  settings.js  themes.js  rules-page.js
    store/    persist.js  stats.js
  vendor/     (bibliothèques embarquées, si nécessaires au relais)
  tests/      engine/  ai/  net/  e2e/
  tools/      selfplay.js  bench.js
```

Principe central : **le moteur est une fonction pure** `(état, action) → état`, déterministe,
avec un générateur aléatoire à graine. Le solo, l'hôte en ligne, l'IA et les tests utilisent
exactement le même moteur. L'interface ne fait qu'afficher une « vue joueur » filtrée
(sa main, les plis, les enchères), jamais l'état complet.

## 4. IA

Trois niveaux, tous sans triche (l'IA ne voit que ce qu'un joueur verrait).

- **Débutant** : règles simples, erreurs volontaires.
- **Confirmé** : heuristiques solides (comptage des atouts et des cartes maîtresses, appels, entames).
- **Expert** :
  - *Jeu de la carte* : Monte-Carlo à information parfaite. À chaque coup, tirage de mondes
    possibles compatibles avec tout ce qui est connu (cartes jouées, coupes et défausses révélant
    les absences, obligation de monter, belote annoncée, enchères de chacun), puis résolution
    de chaque monde par un solveur « double mort » alpha-bêta avec table de transposition.
    Le coup choisi maximise la probabilité de réussir ou faire chuter le contrat, puis l'espérance de score.
  - *Enchères* : pour chaque couleur, estimation de la distribution des points de l'équipe par
    simulation, en tenant compte des enchères du partenaire et des adversaires ; choix du palier
    selon la probabilité de réussite ; contre et surcontre décidés à l'espérance de gain ;
    détection des mains de capot.
  - Calcul dans un Web Worker avec budget de temps (réponse visée sous 1,5 s sur téléphone),
    délais « humains » à l'affichage.
- **Mesure** : banc d'essai en auto-jeu (`tools/selfplay.js`) sur donnes dupliquées.
  Critère d'acceptation : Expert bat Confirmé de façon statistiquement nette sur au moins 2000 donnes,
  et les seuils d'enchères sont calibrés sur ces parties (le solveur à cartes ouvertes surestime, on corrige).

## 5. Jeu en ligne

- **Salon privé** : un joueur crée la table, obtient un code court et un lien à partager (QR code inclus).
  Les sièges libres sont tenus par des bots. Choix des équipes et des sièges dans le salon.
- **Autorité de l'hôte** : l'appareil du créateur fait tourner le moteur, valide chaque action,
  et n'envoie à chaque joueur que sa propre vue. Les autres appareils ne reçoivent jamais les mains adverses.
- **Transport** (interface unique `Transport`, deux implémentations) :
  1. WebRTC DataChannel en étoile vers l'hôte (direct, latence minimale) ;
  2. relais de secours par le canal de signalisation quand le direct échoue (4G, pare-feu).
- **Signalisation** : relais publics en WebSocket, plusieurs en parallèle pour la redondance,
  messages dédupliqués. Tout est chiffré de bout en bout (AES-GCM, clé dérivée du code du salon) :
  les relais ne voient que du bruit.
- **Robustesse** : numéros de séquence et accusés de réception, resynchronisation complète à la demande,
  reconnexion automatique, reprise de siège après rechargement (identité stockée localement),
  bot de remplacement si un joueur disparaît, partie en pause et reprise si l'hôte revient
  (état sauvegardé sur son appareil), minuteur de tour optionnel.
- **Phase 0, essai réseau** : mesurer depuis de vrais appareils quels relais publics répondent
  le mieux, puis figer la liste. Limite assumée : des relais publics n'offrent pas de garantie de
  disponibilité ; l'interface `Transport` permet de brancher plus tard un serveur dédié sans rien réécrire.
- Limite assumée : l'hôte détient l'état complet sur son appareil ; convenable entre amis,
  pas pour de la compétition entre inconnus.

## 6. Interface

- Mise en page pensée d'abord pour le téléphone en portrait, puis paysage, tablette et ordinateur.
- Cartes françaises (R, D, V) dessinées en SVG original ; main en éventail, cartes jouables
  mises en évidence, glisser ou toucher pour jouer, tri automatique par couleur avec l'atout en tête.
- Animations : distribution 3-2-3, vol des cartes vers le centre, ramassage du pli vers le gagnant.
- Panneau d'enchères : paliers, couleurs, Passe, Contre, Surcontre ; bulles d'annonce par joueur ;
  rappel permanent du contrat, de l'atout et du preneur.
- Dernier pli consultable, feuille de marque détaillée donne par donne, écran de fin de partie.
- Trois thèmes, deux dos de cartes, sons synthétisés (aucun fichier audio tiers), vibrations, mode gaucher.
- Page de règles et d'aide intégrée ; statistiques personnelles ; reprise d'une partie solo interrompue.
- PWA : installable, solo jouable hors ligne.
- Accessibilité : contrastes vérifiés, option quatre couleurs, navigation clavier, mouvement réduit respecté.

## 7. Phases et critères d'acceptation

| Phase | Contenu | Terminé quand |
|---|---|---|
| 0 | Squelette, outillage de tests, essai réseau | Les tests tournent ; liste de relais figée |
| 1 | Moteur de règles complet | Tests unitaires de chaque règle ; 100 000 parties aléatoires sans état illégal ; total de 162 vérifié à chaque donne ; barème recoupé avec belote.com |
| 2 | Interface solo avec bots simples | Une partie complète jouable au téléphone et à l'ordinateur ; captures Playwright relues |
| 3 | IA Expert | Critère du banc d'essai atteint ; temps de réponse tenu |
| 4 | En ligne | Test Playwright à 4 navigateurs : partie complète, coupure et reconnexion d'un joueur, rechargement de l'hôte |
| 5 | Finitions | Thèmes, sons, PWA, règles, statistiques, accessibilité |
| 6 | Recette et mise en ligne | Revue de code, pull request vers `main`, vérification de l'URL publique |

Chaque phase se termine par un commit poussé sur la branche de travail.

## 8. Ce qui n'est pas prévu

- Matchmaking public entre inconnus, classement, comptes utilisateurs.
- Sans Atout, Tout Atout, annonces (tierce, cinquante, cent, carré).
- Discussion libre entre joueurs (seulement des réactions rapides prédéfinies).
