# Brief éditorial — pack « Torah · 30 jours »

## Le principe
Chaque jour, une étude de Torah de **5 minutes**, en français, reçue chaque matin à 8 h.
Le lecteur lit, clique « J'ai fait mes 5 minutes », puis note le contenu (1 à 5) et peut laisser un avis.
Après 30 jours, les notes servent à comprendre quel type de contenu lui parle vraiment.

## Ton (impératif)
- Sérieux, calme, doux, direct, mature, propre. Un rituel quotidien apaisé, pas une appli qui crie.
- Tutoiement sobre. Jamais d'argot, jamais « frère », jamais le prénom du lecteur.
- Jamais de culpabilisation, jamais de gamification infantile, pas de points d'exclamation à répétition.
- Tout en français. Un mot hébreu est permis **seulement s'il est traduit immédiatement**, par exemple :
  bitahon (confiance en Hachem), kavana (intention), midot (traits de caractère), hessed (bonté active),
  halakha (loi juive pratique), lashon hara (parole négative interdite).
- Dire « Hachem » pour Dieu. Pas de Tehilim comme contenu principal.

## Structure de chaque jour (champs JSON)
| Champ | Contenu |
|---|---|
| `day_number` | 1 à 30 |
| `title` | Titre court et fort (3 à 8 mots), sans « Jour X » |
| `category` | Exactement une des 10 catégories ci-dessous (libellé exact) |
| `source_inspiration` | Source(s) précise(s) : livre, chapitre, verset ou michna (ex. « Pirkei Avot 1:6 ; Rambam, Hilkhot Déot 2:3 ») |
| `main_text` | **450 à 650 mots**. Paragraphes séparés par une ligne vide (`\n\n`). Mélange : une idée forte et courte, la psychologie de la Torah / la prise de décision humaine, le moussar (travail sur soi). Une ouverture qui accroche (situation concrète de la vie d'aujourd'hui), la source, l'analyse, une application concrète. On peut mettre **un** passage en gras avec `**...**` pour l'idée centrale, pas plus. Pas de titres internes, pas de listes à puces. |
| `reflection_question` | Une question personnelle, ouverte, une ou deux phrases. |
| `mini_action` | Une action concrète, faisable aujourd'hui en moins de 10 minutes, précise et vérifiable. |
| `practical_takeaway` | « Petite halakha pratique » : **80 à 150 mots**, le sujet de halakha indiqué pour ce jour. Exacte et prudente : règle générale du Choulhan Aroukh / Michna Beroura, mentionner brièvement quand l'usage séfarade et ashkénaze diffèrent. Terminer, quand c'est utile, par « Pour un cas particulier, consulter un rav. » |

## Les 10 catégories (libellés exacts)
1. Bitahon et lâcher-prise
2. Moussar et caractère
3. Paracha et psychologie
4. Pirkei Avot
5. Halakha au quotidien
6. Hessed et tsedaka
7. Parole et maîtrise de soi
8. Ambition et humilité
9. Famille et gratitude
10. Discipline et vérité

## Exactitude
- Ne jamais inventer une source, une citation ou un midrash. En cas de doute sur une référence exacte, citer plus largement
  (« d'après le Talmud, traité Berakhot ») plutôt que donner un faux numéro de page.
- Les citations traduites doivent être fidèles au sens. Pas de fausses statistiques ni de fausses études.

## Plan des 30 jours (catégorie — sujet — sujet de la halakha)
1. Bitahon et lâcher-prise — Le souci et la confiance : bitahon et hichtadlout (l'effort), d'après Hovot HaLevavot, Chaar HaBitahon — Halakha : Modé ani au réveil
2. Paracha et psychologie — Yossef et ses frères : relire sa propre histoire (« Vous aviez pensé le mal, Hachem l'a pensé pour le bien », Béréchit 50:20) — Halakha : netilat yadayim du matin
3. Parole et maîtrise de soi — Le poids des mots : le lashon hara, d'après le Hafets Haïm — Halakha : le lashon hara est interdit même quand c'est vrai, et l'écouter aussi
4. Pirkei Avot — « Qui est sage ? Celui qui apprend de chaque homme » (Avot 4:1) — Halakha : la brakha avant un fruit (Haèts) et un légume (Haadama)
5. Hessed et tsedaka — Avraham sous sa tente : le hessed qui va au-devant (Béréchit 18) — Halakha : raccompagner son invité (levaya)
6. Ambition et humilité — Moché, le plus humble des hommes : l'humilité n'est pas se rabaisser (Bamidbar 12:3) — Halakha : la mezouza, où et comment
7. Famille et gratitude — Léa nomme Yehouda : « Cette fois, je remercie Hachem » (Béréchit 29:35), la reconnaissance (hakarat hatov) — Halakha : le Birkat Hamazon après le pain
8. Discipline et vérité — « Fais de ton étude quelque chose de fixe » (Avot 1:15) : la régularité bat l'intensité — Halakha : le Chéma au coucher
9. Moussar et caractère — La colère, d'après le Rambam (Hilkhot Déot 2:3) — Halakha : l'interdit de faire honte à quelqu'un en public
10. Halakha au quotidien — Pourquoi bénir ? La brakha comme arrêt conscient (Berakhot 35a) — Halakha : la brakha Acher Yatsar
11. Bitahon et lâcher-prise — La manne : le pain de chaque jour, ne pas stocker l'inquiétude (Chemot 16) — Halakha : la Tefilat Haderekh (prière du voyage)
12. Paracha et psychologie — « Ayéka ? Où es-tu ? » (Béréchit 3:9) : responsabilité ou reproche — Halakha : la brakha sur le tonnerre et les éclairs
13. Parole et maîtrise de soi — Onaat devarim : blesser par les mots (Bava Metsia 58b) — Halakha : ne pas rappeler à quelqu'un ses fautes passées
14. Pirkei Avot — « Juge tout homme favorablement » (Avot 1:6) — Halakha : rendre un objet perdu (hachavat avéda)
15. Hessed et tsedaka — La tsedaka : les huit degrés du Rambam (Hilkhot Matanot Aniyim 10) — Halakha : le maasser (le dixième)
16. Ambition et humilité — « Si je ne suis pas pour moi, qui le sera ? Et si je suis pour moi seul, que suis-je ? » (Avot 1:14) — Halakha : la brakha Chéhéhiyanou
17. Famille et gratitude — Honorer ses parents (kiboud av vaèm) quand ce n'est pas simple — Halakha : ne pas s'asseoir à la place de son père, ne pas le contredire
18. Discipline et vérité — « Donne la vérité à Yaakov » (Mikha 7:20) : la vérité avec soi-même — Halakha : l'interdit de tromper (gnevat daat)
19. Moussar et caractère — « La jalousie, le désir et les honneurs font sortir l'homme du monde » (Avot 4:21) — Halakha : « Tu ne convoiteras pas » : ce que l'interdit vise concrètement
20. Halakha au quotidien — Préparer le Chabbat : honneur et plaisir (kavod et oneg) — Halakha : les préparatifs du vendredi et l'heure de l'allumage
21. Bitahon et lâcher-prise — « Gam zou letova » : Nahoum Ich Gamzou (Taanit 21a) — Halakha : la brakha Hatov Vehamétiv sur une bonne nouvelle
22. Paracha et psychologie — Yona : fuir sa mission (Yona 1) — Halakha : répondre Amen
23. Parole et maîtrise de soi — « Je n'ai rien trouvé de meilleur pour le corps que le silence » (Avot 1:17) — Halakha : ne pas parler entre la brakha et l'action (hefsek)
24. Pirkei Avot — « Ce n'est pas à toi de finir l'œuvre, mais tu n'es pas libre de t'en dispenser » (Avot 2:16) — Halakha : l'obligation d'étudier chaque jour, même un peu (Menahot 99b)
25. Hessed et tsedaka — Visiter les malades (bikour holim) — Halakha : les règles de la visite aux malades
26. Ambition et humilité — Chaoul : « Tu es petit à tes propres yeux » (Chemouel I 15:17) — Halakha : la brakha sur un parfum (bessamim)
27. Famille et gratitude — Aharon, qui aime la paix et la poursuit (Avot 1:12), la paix du foyer (chalom bayit) — Halakha : la lumière du Chabbat passe avant celle de Hanouka, pour la paix du foyer (Chabbat 23b)
28. Discipline et vérité — Le juste tombe sept fois et se relève (Michlé 24:16) : la techouva (retour) d'après le Rambam — Halakha : demander pardon à quelqu'un, jusqu'à trois fois
29. Moussar et caractère — « Qui est riche ? Celui qui se réjouit de sa part » (Avot 4:1) — Halakha : la brakha Mehayé Hamétim en revoyant un ami après douze mois
30. Halakha au quotidien — Commencer chaque matin : ce que trente jours ont construit, et comment continuer — Halakha : l'heure limite du Chéma du matin

Les jours 1, 2 et 3 testent volontairement trois styles différents (bitahon, psychologie de la paracha, parole) :
ils doivent chacun être excellents et bien distincts.
