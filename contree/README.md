# Contrée — belote contrée

Jeu de belote contrée dans le navigateur, sur téléphone, tablette ou ordinateur :

- **contre l'ordinateur**, avec trois niveaux d'IA (Débutant, Confirmé, Expert) ;
- **en ligne entre amis**, sans compte : une table privée, un code ou un lien à partager, l'IA sur les sièges libres ;
- **en défi** : les mêmes donnes pour tout le monde le même jour (1, 10 ou 20 donnes). L'Expert rejoue chaque donne
  à ta place et analyse chacun de tes coups ; tu obtiens un niveau, une revue coup par coup, et tu peux signaler
  les coups où l'Expert se trompe (remarques exportables).

Règles du mode « Contrée » de belote.com : enchères de 80 à 160, Capot et Générale, contre et surcontre,
belote-rebelote, pas d'annonces. Partie en 1000, 1500 ou 2000 points.
Une différence, règle de la maison : **pas de sous-coupe obligatoire**. Qui ne peut pas surcouper joue la carte
qu'il veut (`sousCoupe` dans `js/engine/ruleset.js` pour revenir à la règle officielle).

Adresse : <https://dov1906.github.io/dov1906/contree/>

## Ce qu'il y a dedans

| Dossier | Rôle |
|---|---|
| `js/engine/` | Moteur de règles pur et déterministe (enchères, jeu de la carte, décompte). Valeurs du barème dans `ruleset.js`. |
| `js/host/` | `TableHost` : fait tourner une table (moteur, bots, rythme). Même code en solo et pour l'hôte en ligne. |
| `js/ai/` | IA : heuristiques de joueur confirmé, et pour l'Expert, Monte-Carlo sur des donnes plausibles résolues par un solveur « double mort ». Tourne dans un Web Worker. |
| `js/defi/` | Mode défi : séries de donnes fixées, analyse des coups par l'Expert, note, revue, remarques. |
| `js/net/` | Jeu en ligne : relais publics chiffrés (Nostr et MQTT, en parallèle), connexion directe WebRTC quand c'est possible. |
| `js/ui/` | Interface : table animée, cartes dessinées en SVG, panneau d'enchères, écrans, sons synthétisés. |
| `css/` | Styles, trois thèmes (tapis vert, nuit, océan). |
| `tests/` | Tests du moteur, de l'IA, du réseau (Node) et de bout en bout dans Chromium (`tests/e2e`). |
| `tools/` | Serveur statique, relais MQTT local, auto-jeu de l'IA, calibrage, génération du service worker. |

Aucune dépendance à installer pour jouer : modules JavaScript natifs, pas d'étape de compilation.
Bibliothèques embarquées dans `vendor/` : `qrcode-generator` (MIT) et `@noble/curves` (MIT).

## Jeu en ligne : comment ça marche

1. Le créateur de la table (l'hôte) obtient un code de 6 caractères et un lien (avec QR code).
2. Les invités ouvrent le lien et choisissent un siège. Les sièges vides sont tenus par l'IA.
3. L'appareil de l'hôte fait tourner la partie et n'envoie à chaque joueur que **sa propre vue** :
   personne ne reçoit les cartes des autres.
4. Les messages passent par plusieurs relais publics à la fois, chiffrés de bout en bout (AES-GCM, clé
   dérivée du code de la table) ; quand les appareils peuvent se joindre directement (WebRTC), ils le font.
5. Un joueur qui perd la connexion est remplacé par l'IA, puis reprend sa place en rouvrant le lien.
   Si l'hôte recharge la page, la partie reprend là où elle en était.

Limites assumées : l'appareil de l'hôte doit rester ouvert pendant la partie (l'écran est maintenu allumé) ;
les relais publics n'offrent pas de garantie de disponibilité (plusieurs sont utilisés en parallèle) ;
l'hôte détient toute la donne sur son appareil, ce qui convient entre amis.

## La note du défi

À chaque carte jouée, l'Expert simule des répartitions possibles des cartes cachées (compatibles avec les
enchères et les plis déjà joués) et estime ce que rapporte chaque carte jouable, en points de la donne.
La perte d'un coup est l'écart avec la meilleure carte. Le niveau se lit sur les points perdus par donne,
repères mesurés sur 120 donnes (`tools/defi-calibrate.js`) :

| IA à la place du joueur | Points perdus / donne | Cartes jouées comme l'Expert |
|---|---|---|
| Expert | 11 (bruit de la mesure) | 85 % |
| Confirmé | 30 | 71 % |
| Débutant | 50 | 65 % |

Le score comparé à l'Expert qui rejoue tes donnes (duplicate) est affiché mais ne sert pas à la note : sur 10 ou
20 donnes il dépend encore trop de la chance des cartes.

## L'IA ne triche pas

Chaque joueur, humain ou IA, ne reçoit que sa vue (`js/engine/view.js`) : sa main, les enchères, les plis
joués, le nombre de cartes des autres. L'IA tourne dans un Web Worker qui ne reçoit que cette vue. Pour les
cartes cachées, elle tire des répartitions plausibles, pondérées par ce que disent les enchères.

- `tests/ai/nocheat.test.js` redistribue au hasard les cartes cachées des autres joueurs, à chaque décision de
  40 donnes : la vue reste identique octet pour octet, et la décision de l'Expert aux enchères aussi.
- `node tools/nocheat-stats.js 600` regarde, quand l'Expert annonce sans le valet d'atout, qui l'a.
  Sur 600 donnes :
  - si le partenaire n'a pas annoncé la couleur, il a le valet dans 29 % des cas (le hasard donne environ 1/3) ;
  - s'il l'a annoncée, il l'a dans 90 % des cas. C'est l'enchère du partenaire qui le dit.

## Développement

```sh
cd contree
node tools/serve.js 8080          # puis http://localhost:8080/
npm test                          # moteur, IA, réseau (NO_NETWORK=1 pour sauter les relais réels)
node tests/e2e/run.cjs            # parties complètes dans Chromium (solo + en ligne)
node tools/selfplay.js --help     # matchs IA contre IA
node tools/defi-calibrate.js 120  # repères de la note du défi (chaque niveau d'IA à la place du joueur)
node tools/build-sw.js            # à lancer avant publication : met à jour le cache hors ligne
```

Paramètres d'URL utiles pour les tests : `?relay=ws://localhost:8799` (relais local, voir
`tools/broker.js`), `?nortc=1` (désactive la connexion directe).
