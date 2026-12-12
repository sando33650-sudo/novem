# NOVEM — Sudoku roguelike · v1.2

Gravis les neuf sphères célestes : pose des tuiles sur une grille de sudoku, complète rangées, colonnes et régions, et fais exploser ton score (Chips × Mult) grâce aux talismans, arcanes, astres et reliques. Jeu inspiré de la structure de Balatro (épreuves, boutique, gardiens, synergies), avec ses propres règles, sa direction artistique, sa musique et ses sons.

## Installer sur iPhone ou iPad

Une application web (PWA) doit être servie en **HTTPS** pour s'installer avec son icône. Le dossier `novem/` est un site statique prêt à l'emploi.

1. **Héberger le dossier** (gratuit) :
   - **GitHub Pages** : crée un dépôt, dépose-y le contenu de `novem/` (via « Add file → Upload files », possible depuis un iPad), puis *Settings → Pages → Deploy from a branch → main / root*. Adresse obtenue : `https://<compte>.github.io/<dépôt>/`.
   - **Netlify Drop** : depuis un ordinateur, glisse le dossier `novem` sur app.netlify.com/drop.
   - **Cloudflare Pages** : « Upload assets » avec le dossier `novem`.
2. **Installer** : ouvre l'adresse dans **Safari** → bouton **Partager** → **Sur l'écran d'accueil** → **Ajouter**.
3. L'icône NOVEM apparaît sur l'écran d'accueil. Le jeu s'ouvre en plein écran, sans barre de navigation, et fonctionne **hors ligne** après la première ouverture.

Remarques :
- Sur iPhone, le jeu se joue en portrait. Sur iPad, portrait et paysage sont pris en charge.
- Le son suit le bouton silencieux de l'iPhone ; l'option « Son même en mode silencieux » le contourne.
- La sauvegarde (partie en cours, progression, collection) est locale à l'appareil.

## Règles en bref

- Chaque sphère compte 3 épreuves : Petite, Grande et un **Gardien** maudit. Atteins l'objectif avant d'avoir épuisé tes mains.
- Touche une tuile puis une case (ou glisse-la). Le chiffre doit être celui de la solution ; une erreur coûte une défausse (ou détruit la tuile).
- Pose jusqu'à 5 tuiles puis **Jouer**. Chaque rangée, colonne ou région complétée fait marquer ses 9 cases.
- Figures : Esquisse, Ligne, Bloc, Croix, Équerre, Parallèles, Triade, Constellation, Plénitude.
- Entre les épreuves, le **Bazar céleste** vend talismans, arcanes, astres, éclipses, reliques et paquets.

## Nouveautés de la v1.2 : direction artistique « codex enluminé »

- **Typographie** : titres en Cardo (capitales et petites capitales gravées), texte courant en Lora, chiffres de score en Bitter (empattements « tampon », plus lisibles que l'ancienne police condensée), chiffres des tuiles et de la grille en Lora. Polices embarquées en sous-ensembles renommés « Novem … » (licence SIL OFL, voir `fonts/LICENCES.txt`).
- **Ornements** : cartouches à double filet d'or, losange d'or sur l'épreuve à venir, fleurons ❧ autour des grands titres, glyphes astronomiques des sphères (☽ ☿ ♀ ☉ ♂ ♃ ♄), cadre de grille à double filet, plaques de prix en laiton, livre de comptes à points de conduite pour l'encaissement, reflet sur les boutons dorés.
- **Textes qui débordaient** : coffrets de l'écran « Nouvelle partie » écrasés sur les fenêtres basses (corrigé), noms tronqués dans le bandeau sur petit iPhone, options sur une seule colonne trop étroite, interlignes trop serrés qui rognaient accents et jambages.
- **Ordinateur** : écran « Nouvelle partie » centré avec coffrets en grille, plus de barres de défilement système, la molette fait défiler les rangées horizontales, plus d'invite « Tourne ton iPhone » sur une fenêtre d'ordinateur peu haute. Onglets de la collection sur plusieurs lignes.

## Nouveautés de la v1.1 : les Intelligences

Chaque sphère est gouvernée par une **Intelligence**, un automate céleste au visage animé sur écran cathodique, avec sa voix synthétique et son caractère. C'est l'adversaire à faire taire dans chaque monde.

| Sphère | Intelligence | Caractère |
|---|---|---|
| 1 · Luna | Séléné | rêveuse, mélancolique, parle en bâillant |
| 2 · Mercurius | Vif-Argent | marchand bavard et voleur, débit rapide |
| 3 · Venus | Vénuste | diva vaniteuse, exige l'harmonie |
| 4 · Sol | Hélios | roi tonitruant, parle EN MAJUSCULES quand il s'emporte |
| 5 · Mars | Martial | instructeur militaire, ordres secs |
| 6 · Iuppiter | Jovial | juge au rire énorme (« HO HO HO ! ») |
| 7 · Saturnus | Saturnin | le plus vieux, lent, obsédé par le temps |
| 8 · Firmamentum | Myriade | esprit collectif des étoiles, parle au « nous » |
| 9 · Primum Mobile | Primus | la machine finale, voix de terminal |

- **Présentation** à l'arrivée dans chaque sphère (dialogue plein écran, texte tapé lettre à lettre avec sa voix).
- **Pendant les épreuves** : bulles de réaction (début d'épreuve, gros coup, erreur, Plénitude, dernière main…), visage qui change d'expression (7 expressions, clignements, parasites).
- **Gardien** : l'Intelligence le convoque et annonce sa malédiction ; vaincue, elle s'éteint (animation de mise hors tension) et annonce la suivante.
- Fin de partie : l'Intelligence te nargue ; en cas de victoire, les neuf écrans sont éteints.
- **Collection** : nouvel onglet « Intelligences » (fiche, bio, réécoute de la présentation). Toucher le visage en haut à gauche ouvre aussi sa fiche.
- **Options → Dialogues des Intelligences** : Tous / Essentiels (présentations, Gardiens, défaites) / Aucun.
- Correctif : la musique pouvait s'arrêter au bout d'une vingtaine de secondes (indice d'arpège négatif) ; elle tourne désormais en continu.
- Les parties et la progression de la v1.0 sont conservées.

## Contenu de la v1.0

| Élément | Nombre |
|---|---|
| Figures (montées par les Astres) | 9 |
| Talismans (28 communs, 30 peu communs, 16 rares, 5 légendaires) | 79 |
| Arcanes (modifient les tuiles) | 22 |
| Astres | 9 |
| Éclipses (rares, avec contrepartie) | 11 |
| Reliques (bonus permanents, 13 paires) | 26 |
| Gardiens (dont 5 ultimes) | 29 |
| Présages (récompenses pour passer une épreuve) | 16 |
| Coffrets de départ (5 à débloquer) | 9 |
| Veilles (niveaux de difficulté) | 6 |
| Paquets | 15 |

Améliorations de tuiles (Gravée, Ardente, Cristal, Fer, Or, Fortune, Caméléon), sceaux (rouge, or, bleu, violet), éditions (Lunaire, Solaire, Stellaire, Néant), mode infini après la victoire, cabinet des curiosités (collection et statistiques), notes de sudoku et candidats automatiques, aide visuelle, vitesse de décompte réglable.

## Fichiers

- `index.html`, `novem.js`, `novem.css` : le jeu.
- `sw.js` : service worker (jeu hors ligne). `manifest.webmanifest` : nom, icônes, mode plein écran.
- `icons/` : icône d'écran d'accueil (180 px) et icônes 192/512 px. `fonts/` : polices et licences.

Archive des sources (`novem-sources-v1.2.zip`) : `src/` (code découpé par module), `tools/build.py` (assemblage et icônes), `test/` (bot de simulation pour l'équilibrage, tests navigateur). Reconstruire : `python3 tools/build.py`.

## Crédits

Code, graphismes vectoriels, musique générative et effets sonores (synthèse Web Audio) créés pour NOVEM. Polices : Cardo (David J. Perry), Lora (Cyreal) et Bitter (Huerta Tipográfica), sous licence SIL Open Font License 1.1, embarquées en sous-ensembles renommés (voir `fonts/LICENCES.txt`).
