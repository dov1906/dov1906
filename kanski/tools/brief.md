# Brief — rédaction de fiches de révision (chapitre Glaucome du Kanski, édition française)

Tu rédiges des fiches de révision pour un interne d'ophtalmologie (3e semestre) qui veut balayer le Kanski pour être meilleur en stage. Ce sont ses fiches de cours personnelles, utilisées dans une application de révision privée (style « une session de 10 min = une fiche + un quiz »).

## Sources (les seules autorisées)
- Texte du chapitre, une page du livre par fichier : `/tmp/claude-0/s/232369495027/scratchpad/ch11/p<PAGE>.txt` (PAGE = numéro de page du livre, 345 à 422). Texte brut sur deux colonnes : l'ordre des paragraphes peut être un peu mélangé, les tableaux sont aplatis.
- Le PDF, pour voir les figures et les tableaux : `/root/.claude/uploads/f5c87c2c-d49b-5179-89a9-1d3245dddcea/ee16b764-Kanski_-_Ophtalmologie_clinique_-_2022-1_1-301-602.pdf` — outil Read avec `pages`, où **page PDF = page du livre − 284** (ex. livre p. 370 → `pages: "86"`). Regarde les pages de tes fiches : les figures et tableaux contiennent beaucoup d'information utile.
- Lis une page avant et une page après ta plage : les sections débordent.

Tout le contenu médical doit venir de ces pages. N'ajoute aucun fait extérieur au livre. Si le livre est ambigu ou incomplet, reste au plus près de ce qu'il dit.

## Style
- Français, ton direct, télégraphique, utile au lit du malade. Synthèse reformulée : on condense et on hiérarchise, on ne recopie pas des paragraphes.
- Garde exacts : chiffres, seuils, doses, durées, noms de molécules, noms d'études, classifications.
- Un item = une idée, 25 mots maximum (limite dure : 34). Mets en **gras** (markdown `**…**`) les 1 à 3 mots-clés de l'item. Aucun autre markdown.
- Développe les abréviations à leur première apparition dans la fiche (PIO, GPAO, ECC…).
- Priorité à ce qui change la pratique : comment reconnaître, quoi faire en premier, quoi ne pas rater.

## Format : un fichier JSON par fiche
Écris chaque fiche dans `/tmp/claude-0/s/232369495027/scratchpad/content/glaucome/<id>.json` (UTF-8, JSON strict).

```json
{
  "id": "glc-13-crise-aigue-diagnostic",
  "bloc": "glaucome",
  "ordre": 13,
  "titre": "Crise aiguë de fermeture de l'angle : diagnostic",
  "accroche": "Œil rouge, douloureux, dur comme une bille : à reconnaître en 30 secondes.",
  "tour": 1,
  "urgence": true,
  "duree": 10,
  "pages": "374-376",
  "symptomes": ["oeil-rouge-douloureux", "halos-colores"],
  "resume": "Une ou deux phrases : ce que c'est et pourquoi c'est important.",
  "sections": [
    { "cle": "terrain", "titre": "Terrain et mécanisme",
      "items": [ "Item simple avec **mot-clé**.",
                 { "t": "Item avec sous-points :", "sous": ["sous-point 1", "sous-point 2"] } ] },
    { "cle": "traitement", "titre": "Traitement",
      "items": ["…"],
      "tableau": { "colonnes": ["Classe", "Mécanisme", "À savoir"], "lignes": [["…", "…", "…"]] } }
  ],
  "aRetenir": ["2 à 5 messages clés, dont les encadrés « À RETENIR » du livre présents sur ces pages (reformulés)."],
  "mnemo": { "titre": "Nom court", "texte": "Moyen mnémotechnique que tu inventes, s'il aide vraiment." },
  "figures": [ { "num": "11.32", "legende": "Ce qu'on voit et pourquoi c'est utile, avec tes mots." } ],
  "quiz": [
    { "type": "qcu", "q": "Question ?", "options": ["A", "B", "C", "D"], "bonnes": [2], "explication": "Pourquoi." },
    { "type": "qcm", "q": "Lesquelles… ? (plusieurs réponses)", "options": ["A", "B", "C", "D", "E"], "bonnes": [0, 3], "explication": "…" },
    { "type": "vf", "q": "Affirmation à juger.", "vrai": false, "explication": "…" },
    { "type": "cas", "vignette": "Femme de 68 ans, hypermétrope, …", "q": "Quel est votre premier geste ?", "options": ["…"], "bonnes": [1], "explication": "…" },
    { "type": "qcu", "figure": "11.32", "q": "Que montre cette image ?", "options": ["…"], "bonnes": [0], "explication": "…" }
  ],
  "cartes": [ { "recto": "Question courte", "verso": "Réponse courte" } ]
}
```

### Champs
- `titre` ≤ 52 caractères ; `accroche` ≤ 110 ; `resume` ≤ 330.
- `tour` : 1 = utile tout de suite en stage et en garde ; 2 = classique ; 3 = rareté. Une valeur t'est proposée, ajuste si le contenu le justifie.
- `urgence` : true si urgence diagnostique ou thérapeutique.
- `duree` : minutes de lecture + quiz, entre 6 et 15.
- `pages` : pages du livre réellement couvertes.
- `symptomes` : motifs de consultation par lesquels un patient atteint se présente (0 à 4), uniquement dans cette liste :
  oeil-rouge-douloureux, oeil-rouge-indolore, bav-brutale, bav-progressive, halos-colores, cephalees, douleur-oculaire, photophobie, larmoiement, deficit-champ-visuel, asymptomatique, vision-floue-transitoire, buphtalmie, leucocorie, anisocorie, diplopie, exophtalmie, ptosis, myodesopsies-phosphenes, metamorphopsies, hemeralopie, traumatisme, nausees-vomissements, cornee-trouble, hyphema, heterochromie, post-operatoire.
  (bav = baisse d'acuité visuelle). Fiches purement techniques ou pharmacologiques : tableau vide.
- `sections` : 3 à 6, dans un ordre logique pour le sujet, 1 à 8 items chacune. `cle` dans cette liste :
  terrain, physiologie, classification, symptomes, signes, mesure, bilan, diagnostic-differentiel, indications, technique, molecules, effets-secondaires, traitement, complications, suivi, pronostic, pieges.
  `titre` libre et court. `tableau` facultatif (≤ 5 colonnes) quand une comparaison s'y prête (classes de collyres, grades, critères).
- `aRetenir` : 2 à 5.
- `mnemo` : `null` si rien de vraiment utile ; n'en force pas.
- `figures` : 1 à 4 figures du livre situées sur tes pages, les plus parlantes (numéro tel qu'imprimé, « 11.x »). Légende avec tes mots. Tableau vide si aucune.
- `quiz` : 6 à 8 questions, au moins 3 types différents, dont au moins un `cas` quand le sujet est clinique. Une question peut porter un champ `figure` : l'image sera affichée sans sa légende, n'en mets que si l'image seule permet de répondre.
- `cartes` : 4 à 6 cartes recto-verso, réponses courtes, faits à mémoriser par cœur (seuils, triades, premier traitement).

### Qualité du quiz
- Chaque question a sa réponse dans la fiche (ou dans le passage du livre couvert).
- Distracteurs plausibles, de longueur comparable à la bonne réponse ; pas de « toutes les réponses » ni de négations piégeuses.
- Varie la position des bonnes réponses.
- `explication` : 1 à 3 phrases, dit pourquoi c'est juste et pourquoi le distracteur le plus tentant est faux.

## Fin de tâche
1. Valide : `node /tmp/claude-0/s/232369495027/scratchpad/scripts/validate.mjs <tes fichiers>` et corrige jusqu'à ce que tout passe.
2. Relis chaque fiche contre le texte du livre : aucun chiffre, seuil ou nom de molécule ne doit différer.
3. N'écris que tes fichiers de fiches ; ne modifie rien d'autre.
4. Réponds en 5 lignes maximum : fiches écrites, et tout point où le livre était ambigu ou le texte extrait illisible.
