# NOVEM — Sudoku roguelike · v1.5.1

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
- Touche une tuile puis une case (ou glisse-la). Le chiffre doit être celui de la solution ; une erreur coûte une défausse ; sans défausse, la tuile est écartée jusqu'à l'épreuve suivante.
- Pose jusqu'à 5 tuiles puis **Jouer**. Chaque rangée, colonne ou carré complété fait marquer ses 9 cases.
- Figures : Pose simple, Ligne, Carré, Trio, Croix, Ligne et carré, Double, Quatuor, Triple, Quadruple, Grande ligne, Quintette, Diagonale, Quatre coins, Plénitude.
- Entre les épreuves, le **Bazar céleste** vend talismans, arcanes, astres, éclipses, reliques et paquets.

## v1.5.1 : une erreur ne détruit plus de tuile

- Sans défausse, une tuile mal posée est écartée jusqu'à la fin de l'épreuve, puis revient dans le sac. « Mes tuiles » indique combien de tuiles sont écartées.
- Si les erreurs vident la main, une main est perdue et une nouvelle est piochée (la dernière main n'est jamais perdue ainsi).
- Charognard ne compte donc plus ces erreurs. Le Fou gagne au plus 5 fois par épreuve, sinon les erreurs sans coût le feraient grandir sans limite.
- Tests : `test/t_err.js` (règles), `test/v151.py` (écrans).

## v1.5 : empilement et Plénitude

- Quand les 9 cases d'un chiffre sont remplies, ses tuiles se posent par-dessus celles de la grille. Elles marquent et comptent pour Trio, Quatuor et Quintette. La tuile recouverte va dans la défausse. Une ligne ou un carré déjà terminé n'est pas recomplété.
- **Finir la grille** : après un Gardien vaincu, s'il reste 20 cases vides ou moins, 4 mains de 5 tuiles pour tout remplir. Ces mains ne marquent pas, talismans et consommables se reposent, les tuiles posées reviennent, le jeu prête les chiffres absents du sac. Réussite : $10 et +1 niveau à toutes les figures. Échec : rien n'est perdu.
- Talismans (108) : Faussaire (empile sans attendre les 9 cases), Tour de Babel (×0,05 Mult par tuile empilée), Enlumineur (révèle une case après chaque main).
- Tests : `test/t_stack.js` et `test/t_plen.js` (règles), `test/v150.py` et `test/v150plen.py` (écrans).

## v1.4.5 : main toujours visible

- Avec un petit sac et une pioche vide, une tuile défaussée revient aussitôt en main. Elle restait transparente et la main paraissait vide : elle s'affiche maintenant normalement, avec un message qui l'explique. Test : `test/v145.py`.

## v1.4.4 : carrés alignés

- **Trois nouvelles figures**, 15 au total. Elles comptent quand la main termine au moins un carré de l'alignement ; les autres peuvent déjà être pleins :
  - **Grande ligne** (110 × 9) : 3 carrés pleins à l'horizontale ou à la verticale ;
  - **Diagonale** (125 × 10) : 3 carrés pleins en diagonale ;
  - **Quatre coins** (140 × 11) : les 4 carrés de coin pleins.
- Leurs Astres : Uranus, Neptunus, Iuno. Les carrés concernés s'illuminent avant et pendant le coup.
- L'Œil et La Bouche : si un coup vaut plusieurs figures, le jeu retient celle que le Gardien autorise au lieu de refuser la main.
- **Valeur réelle des talismans** : Fonderie, Écho, Monomanie, Dépouillement, Thésauriseur, Crescendo et Brevet affichent leur bonus actuel sur la carte et dans leur fiche. La fiche donne aussi le total des multiplicateurs de tous les talismans.
- Le mot « unité » disparaît des talismans, remplacé par « ligne, colonne ou carré » (Sablier d'argent, Élan, Astrologue, Diptyque, Trinité, Grand Architecte).

## v1.4.3 : plus jamais à court de tuiles

- Quand la pioche se vide, les tuiles posées dans des lignes, colonnes ou carrés déjà terminés reviennent dans la pioche (la case garde son chiffre, comme un indice).
- Quand une grille est remplacée (Plénitude, grille épuisée), toutes les tuiles posées dessus reviennent dans la pioche.
- Si tout le sac est sur la grille, une nouvelle grille arrive et les tuiles reviennent : on ne perd plus une épreuve faute de tuiles.
- Palimpseste : les tuiles restées sur la grille gardée ne sont plus aussi dans la pioche.

## v1.4.2 : effets des tuiles expliqués

- Nouveau guide **Effets des tuiles** (menu Pause, Comment jouer, écran de sphère, Mes tuiles) : les 10 améliorations, les 4 sceaux et les 4 éditions, chacun avec un exemple de tuile, une description complète et où le trouver.
- Sous la main, la description de la tuile choisie s'affiche **en entier** (deux lignes, trois si la tuile a trois effets), avec des phrases plus claires.
- Dans Mes tuiles, toucher une tuile spéciale ouvre directement son effet dans le guide.

## v1.4.1 : confort sur iPhone

- Les tuiles de la main sont nettement séparées des boutons **Jouer** et **Défausser** (zone neutre entre les deux, pastilles des boutons non cliquables) : toucher une tuile du bord ne déclenche plus le bouton voisin.
- La description de la tuile choisie s'affiche sur sa propre ligne, sous la main : elle ne cache plus la ligne du bas de la grille.

## Nouveautés de la v1.4 : défis, succès et sacs « triche »

- **Trio, Quatuor, Quintette** : trois nouvelles figures. Poser 3, 4 ou 5 tuiles (ou plus) du même chiffre dans une même main. Comme au sudoku, chacune va dans sa propre rangée, sa colonne et son carré. Si un coup réussit aussi des lignes ou des carrés, la figure la plus forte compte. Leurs Astres : Vesta, Pallas, Cérès. Une 6ᵉ leçon interactive, « Le trio ».
- **La grille s'accorde au sac** : plus le sac contient d'un chiffre, plus la grille laisse de cases vides pour ce chiffre. Quand plus aucune tuile du sac ne trouve sa place, une nouvelle grille arrive. Un sac « que des 7 » devient une vraie stratégie, comme un jeu « que des As » dans Balatro.
- **26 talismans** (105 au total) : accords (Chœur, Pupitre, L'Unisson, Canon, Harmonie, Résonance, Chef d'orchestre, Tête-bêche), chiffres (Dyade, Triade, Tétractys, Pentacle, Hexagramme, Lemniscate, Monarque), composition du sac (Monomanie, Dépouillement, Neuvaine, Fonderie, Brevet de maîtrise, Copiste, Aimant, Ducat), règles (Palimpseste : la grille reste d'une épreuve à l'autre dans une sphère, la Plénitude devient atteignable ; Constellation) et une légendaire, L'Ennéade.
- **3 nouvelles tuiles** : Miroir (compte double dans un accord), Ambre (ses Chips grandissent à chaque fois), Bouture (peut se copier dans le sac). Créées par les **4 As** des Arcanes mineurs, l'As d'Épées convertit des tuiles du sac.
- **12 défis** (menu principal) : Monocorde, Pythagore, Musée d'ambre, Cœur de fer, Double ou rien, Le Palimpseste, Petit sac, Brouillard éternel, Chronomètre, Inflation, Funambule, Ascèse. Les quatre derniers se débloquent en réussissant les autres.
- **43 succès** avec progression, annoncés en jeu. Ceux déjà mérités par la progression existante sont débloqués à la mise à jour.
- Mise à jour sans perte : la partie en cours et le profil des versions précédentes se rechargent tels quels.

## Nouveautés de la v1.3 : un jeu plus facile à comprendre

- **Mes tuiles** : l'équivalent du jeu de cartes de Balatro. Toutes tes tuiles rangées par chiffre, avec ce qui reste dans la pioche, ce qui est en main et ce qui est déjà joué, plus la liste de tes tuiles spéciales et de leurs effets. Bouton « Tuiles » à côté de « Jouer », dans le choix des épreuves, au Bazar et dans le menu.
- **Figures plus claires** : noms explicites (Pose simple, Ligne, Carré, Croix, Ligne et carré, Double, Triple, Quadruple, Plénitude), pictogramme de chaque figure, guide « Les figures » accessible en touchant le nom de la figure en cours.
- **Aperçu en direct** : pendant que tu poses tes tuiles, les cases que ton coup va compléter s'allument en doré.
- **Leçons interactives** (facultatives, 2 minutes) : Ligne, Carré, Croix, Triple et Plénitude sur une vraie grille. Proposées une fois au lancement de la première partie, puis disponibles dans « Comment jouer ». Elles ne touchent pas à la partie en cours.
- Vocabulaire unifié : on parle de **carrés** 3×3 partout (plus de « région »).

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

Archive des sources (`novem-sources-v1.3.zip`) : `src/` (code découpé par module), `tools/build.py` (assemblage et icônes), `test/` (bot de simulation pour l'équilibrage, tests navigateur). Reconstruire : `python3 tools/build.py`.

## Crédits

Code, graphismes vectoriels, musique générative et effets sonores (synthèse Web Audio) créés pour NOVEM. Polices : Cardo (David J. Perry), Lora (Cyreal) et Bitter (Huerta Tipográfica), sous licence SIL Open Font License 1.1, embarquées en sous-ensembles renommés (voir `fonts/LICENCES.txt`).
