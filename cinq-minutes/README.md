# Cinq Minutes

Cinq minutes d’étude par jour, pendant trente jours. Un contenu sort chaque matin à 8 h ; on le lit, on clique
« J’ai fait mes 5 minutes », on le note une fois (1 à 5) et on peut laisser un avis. Après trente jours, les notes
montrent ce qui parle vraiment.

Adresse : <https://dov1906.github.io/dov1906/cinq-minutes/>
Version anglaise (*Five Minutes*) : <https://dov1906.github.io/dov1906/cinq-minutes/en/>

## Langues

L’interface existe en français et en anglais (`js/i18n.js`, fonction `L('français', 'English')`). La langue se choisit
dans Profil, dans l’accueil, ou par le lien `…/cinq-minutes/en/` (qui ouvre `?lang=en`) ; sinon elle suit l’appareil.
Le pack anglais est `data/packs/torah-30-en` (`node tools/build-pack.js torah-30-en`).

Premier pack : **Torah · 30 jours** (bitahon, moussar, psychologie de la paracha, Pirkei Avot, hessed, parole,
humilité, famille, discipline, et une petite halakha pratique chaque jour). La plateforme est générique : n’importe quel
sujet peut devenir un pack (médecine, droit, langues…).

## Les règles

| Règle | Comportement |
|---|---|
| Sortie du contenu | Chaque jour à 8 h (heure de la ville du profil). La journée d’étude dure jusqu’au lendemain 8 h. |
| Chabbat et Yom Tov | Pour les packs qui les respectent : aucun contenu, aucun rappel, la série n’est pas cassée, le contenu n’est pas consommé. Données Hebcal (16 villes), embarquées hors ligne et mises à jour en ligne. |
| Pas de rattrapage | Un jour passé non fait est « manqué ». On peut le relire depuis le calendrier, mais plus le valider. |
| Série | Jour fait : +1. Jour manqué : remise à zéro. Repos : neutre. |
| Note | Une seule fois par jour, verrouillée ensuite. |
| Rappels | Fichier calendrier (.ics) : l’annonce de 8 h et les créneaux choisis (9 h, 11 h, 13 h, 16 h, 19 h, 20 h), jamais pendant Chabbat ni après l’allumage des bougies la veille. |

## Sans serveur

Tout tourne dans le navigateur et sur GitHub Pages : pas de compte, pas de base de données, pas d’abonnement.
Les données restent sur l’appareil (`localStorage`). Plusieurs profils peuvent partager un appareil.
Pour changer d’appareil : **lien de transfert** (le profil encodé dans l’adresse) ou **sauvegarde** JSON.

## Créer un pack

Profil → Administration → « Créer un nouveau pack », puis au choix :
1. **Constructeur de prompt** : on répond à quelques questions, on copie le prompt dans une IA (Claude, ChatGPT…),
   on importe le JSON qu’elle renvoie ;
2. **Import JSON** direct (format ci-dessous ; `practical_halakha` est accepté comme ancien nom de `practical_takeaway`) ;
3. **Édition à la main**, jour par jour.

```json
{ "name": "…", "takeaway_label": "Perle clinique", "days": [
  { "day_number": 1, "title": "…", "category": "…", "source_inspiration": "…", "main_text": "…",
    "reflection_question": "…", "mini_action": "…", "practical_takeaway": "…", "image_url": "https://…" } ] }
```

Un pack créé dans l’application reste sur l’appareil. Pour le livrer à tout le monde, l’exporter et l’ajouter dans
`data/packs/` (+ une ligne dans `data/packs/index.json`).

## Le code

| Dossier | Rôle |
|---|---|
| `js/core/` | Logique pure, testée : dates et fuseaux (`dates.js`), déroulé d’un défi, séries, statistiques (`challenge.js`), Chabbat et fêtes (`jewish.js`), packs et import (`packs.js`), constructeur de prompt (`prompt.js`), fichier calendrier (`ics.js`), stockage, sauvegarde et transfert (`store.js`). |
| `js/ui/` | Écrans : Aujourd’hui, Calendrier, Stats, Profil, accueil, administration. |
| `data/packs/` | Packs intégrés. `torah-30/` : brief éditorial (`BRIEF.md`), textes (`part-*.json`), pack assemblé (`pack.json`). |
| `data/jewish/` | Fêtes et allumages par ville, 2026-2029 (Hebcal). |
| `tools/` | Serveur local, assemblage du pack, calendrier juif, liste du service worker. |
| `tests/` | Tests de la logique (`npm test`). |

Aucune dépendance, aucune compilation : modules JavaScript natifs.

```sh
npm test                 # tests
npm run serve            # http://localhost:8080/
npm run build:pack       # réassemble le pack Torah après une modification d’un part-*.json
npm run build:calendar   # régénère le calendrier juif embarqué
npm run build:sw         # à lancer avant chaque publication (cache hors ligne)
```

Les textes du pack Torah ont été rédigés puis relus (sources vérifiées sur Sefaria). Pour un cas de halakha
particulier, chaque jour renvoie vers un rav.
