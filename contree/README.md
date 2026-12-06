# Contrée — belote contrée

Jeu de belote contrée dans le navigateur, sur téléphone, tablette ou ordinateur :

- **contre l'ordinateur**, avec trois niveaux d'IA qui jouent « en direct » comme des joueurs (Débutant, Confirmé,
  Expert), et en option la Machine, qui simule des centaines de donnes à chaque carte ;
- **en ligne entre amis**, sans compte : une table privée, un code ou un lien à partager, l'IA sur les sièges libres ;
- **en défi** : les mêmes donnes pour tout le monde le même jour (1, 10 ou 20 donnes), avec trois Experts.
  L'Expert rejoue chaque donne à ta place et l'analyse juge chacun de tes coups ; tu obtiens un niveau, une revue
  coup par coup, et tu peux signaler les coups où l'analyse se trompe (remarques exportables).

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

À chaque carte jouée, l'analyse (le calcul de la Machine) simule des répartitions possibles des cartes cachées
(compatibles avec les enchères et les plis déjà joués) et estime ce que rapporte chaque carte jouable, en points
de la donne. La perte d'un coup est l'écart avec la meilleure carte. Le niveau se lit sur les points perdus par
donne, repères mesurés sur 120 donnes (`tools/defi-calibrate.js`) :

| IA à la place du joueur | Points perdus / donne | Cartes jouées comme l'analyse |
|---|---|---|
| Machine | 15 (bruit de la mesure) | 85 % |
| Expert | 31 | 74 % |
| Confirmé | 37 | 73 % |
| Débutant | 56 | 64 % |

L'Expert joue en humain, sans simuler : il gagne plus de points que le Confirmé (+5 par donne en duplicate)
sans jouer beaucoup plus comme la Machine. Le score comparé à l'Expert qui rejoue tes donnes (duplicate) est
affiché mais ne sert pas à la note : sur 10 ou 20 donnes il dépend encore trop de la chance des cartes.

## Les niveaux d'IA

| Niveau | Comment il joue |
|---|---|
| Débutant | Regarde sa main sans tenir compte du partenaire aux enchères. Joue des réflexes simples, une carte au hasard une fois sur quatre. |
| Confirmé | Compte les cartes tombées, sait qui est maître et qui n'a plus d'une couleur ou d'atout. Tire les atouts, charge son partenaire, défausse ses couleurs courtes. |
| Expert | Comme un très bon joueur, en direct : lit les défausses du partenaire, coupe au plus juste, garde son dernier petit atout, joue atout pour son partenaire preneur, et compte la fin de donne quand il sait où sont les cartes. Aucune simulation (`js/ai/human.js`). |
| Machine (option) | L'ancien Expert : à chaque carte, il tire des centaines de répartitions possibles des cartes cachées et calcule la meilleure carte en moyenne (`js/ai/expert.js`). Bien plus fort qu'un humain. Il sert aussi de juge dans le défi. |

Mesures en duplicate (mêmes donnes, équipes inversées), en points par donne, jeu de la carte seul :

- Expert contre Confirmé : +5 (8 000 donnes) ;
- Machine contre Confirmé : +42 (300 donnes).

Chaque règle de l'Expert a été gardée parce qu'elle gagne des points sur des milliers de donnes
(`node tools/selfplay.js "confirme>expert:fnom=0" confirme 8000` pour en mesurer une). L'analyse de la Machine
n'est pas suivie aveuglément : « encaisser ses as avant de tirer l'atout », qu'elle préfère souvent, fait perdre
3 points par donne à l'Expert.

## L'IA ne triche pas

Chaque joueur, humain ou IA, ne reçoit que sa vue (`js/engine/view.js`) : sa main, les enchères, les plis
joués, le nombre de cartes des autres. L'IA tourne dans un Web Worker qui ne reçoit que cette vue. La Machine,
pour les cartes cachées, tire des répartitions plausibles, pondérées par ce que disent les enchères.

- `tests/ai/nocheat.test.js` redistribue au hasard les cartes cachées des autres joueurs, à chaque décision de
  40 donnes : la vue reste identique octet pour octet, et la décision de la Machine aux enchères aussi.
- `tests/ai/human.test.js` vérifie que les fins de donne que l'Expert déduit par le compte sont exactes.
- `node tools/nocheat-stats.js 600` regarde, quand la Machine annonce sans le valet d'atout, qui l'a.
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
