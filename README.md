# Tactique Meta

Calcule 4 fois par jour les meilleurs builds jungle (runes, cœur d'objets, bottes, familier, ordre des
compétences) à partir des parties classées **Master, Grandmaster et Challenger** du patch en cours,
grâce à l'API officielle de Riot. Le résultat, `meta.json`, est lu par l'Analyseur Tactique
(Réglages → Mise à jour de la méta).

Une seconde méta, `meta-gold.json`, est calculée de la même façon à partir des parties **Or,
Platine et Émeraude** (par défaut sur `euw1` et `na1`, variable `GOLD_REGIONS`, `none` pour la
désactiver). L'app la prend pour les joueurs de ces rangs et garde la méta Master+ pour les
champions qui n'y ont pas encore assez de parties. Les deux collectes tournent en même temps et se
partagent les limites de la clé : sur `euw1` et `na1`, chacune a environ la moitié des requêtes.

**Tous les postes.** Les mêmes parties servent aux cinq postes, sans requête de plus : chaque partie
contient les dix joueurs. La jungle garde `meta.json` (et `meta-gold.json`) ; les autres postes ont
leur fichier : `meta-top.json`, `meta-mid.json`, `meta-bot.json`, `meta-support.json` (et
`meta-gold-top.json`…). Pour chaque poste, « l'adversaire direct » (`vs`, combats par période) est
le joueur d'en face au même poste ; le familier et le début de partie ne concernent que la jungle.
Variable `ROLES` pour limiter les postes collectés (ex. `jungle,mid`). Les compteurs sont dans
`state/<poste>/` (`state/gold/<poste>/` pour Or à Émeraude), la jungle restant dans `state/`.

**Postes de chaque champion** (`positions`, depuis le 28 décembre 2026) : nombre de parties de
chaque champion à chaque poste (`roles` : ordre des colonnes, `champs` : `{ "Trundle": [top, jungle,
mid, bot, support] }`), les mêmes dans toutes les métas d'un niveau. L'app attribue avec eux les cinq
postes de chaque équipe à la fois, dès la sélection : Trundle, qui ne joue jungle que dans 31 % de ses
parties, est reconnu comme le jungler d'une équipe où Yorick joue top. En partie, les postes donnés
par le jeu et le Châtiment priment.

**Publication.** Les métas sont publiées à chaque exécution sur la branche `meta`, réécrite à chaque
fois (l'app lit `https://raw.githubusercontent.com/NoeLanternier/tactique-meta/meta/meta.json` et
ses voisins) : l'historique du dépôt ne grossit pas. Une copie est faite sur `main` une fois par
jour (exécution de 04h17 UTC), pour les anciennes versions de l'app et comme secours.

**Contexte adverse.** Les taux « face à une équipe AP, AD, qui soigne, résistante, à contrôles »
sont classés d'après la composition adverse attendue : profils moyens des cinq champions adverses
(comme l'app pendant la draft), et non ce qui s'est passé dans la partie. Une équipe qui gagne
soigne et encaisse davantage : les valeurs observées liaient le contexte à l'issue de la partie
(tous les champions avaient ~28 % « face aux soins »).

## Fonctionnement

1. Récupère les joueurs Master+ de chaque région (`euw1`, `kr`, `na1`, `sg2` par défaut : une
   région par grande zone, chacune a ses propres limites de requêtes).
2. Lit leurs parties classées solo du patch en cours (les remakes et parties < 15 min sont ignorés).
3. Pour chaque joueur (tous les postes) : page de runes complète, ordre réel d'achat (timeline), bottes, familier (jungle),
   ordre de montée des compétences, victoire ou défaite.
4. Choisit pour chaque champion les options au **meilleur taux de victoire estimé** parmi celles
   jouées dans au moins 8 à 15 % des parties. Le lissage est **mesuré sur les données** (voir
   « Lissage mesuré » plus bas) : une option peu jouée ne passe devant l'option habituelle que si
   son avantage est établi. Pour les runes, la clé de voûte est choisie d'abord (toutes ses pages
   réunies), puis la meilleure page de cette clé.
5. Mesure le vrai profil de chaque champion, tous postes confondus (part de dégâts magiques,
   résistance, contrôles, soins, boucliers, objets critiques et de vitesse d'attaque, part magique
   habituelle de ses objets), et la performance des objets selon le contexte adverse (équipe très
   AP, très AD, beaucoup de soins, très résistante, beaucoup de contrôles). En partie, l'app compare
   les vrais objets de chaque adversaire à ce profil : un build inhabituel (Miss Fortune létalité,
   Varus AP) change l'analyse au fur et à mesure de ses achats.
6. Calcule le taux de victoire de chaque jungler, de chaque affrontement de junglers, avec chaque
   champion allié et contre chaque adversaire, selon la composition adverse (équipe très AP, très
   AD, soins, résistante, contrôles), et son taux de bannissement (conseils de pick et de ban dans
   l'app, qui ne tiennent compte que des champions déjà choisis pendant la draft). Pour les
   affrontements, alliés et adversaires, seul l'écart propre au champion compte (voir « Lissage
   mesuré »), et l'équilibre de l'équipe (dégâts, ligne de front) est mesuré à part.
7. Mesure l'effet de chaque objet **par rapport aux autres objets achetés au même rang** (4e, 5e…
   objet) **et dans le même état de la partie** (équipe en avance, à égalité ou en retard d'au
   moins 5 % d'or au moment de l'achat), et sa minute moyenne d'achat. Sans cela, les objets
   tardifs ou « de luxe » paraîtraient gagnants simplement parce qu'on les achète quand on gagne
   déjà, et les objets défensifs ou anti-soins perdants parce qu'on les achète quand ça va mal.
   La **part** de chaque objet face à chaque type d'équipe, et quand on est en avance ou en
   retard, est publiée aussi : c'est le signal le plus fiable de ce que les joueurs adaptent.
8. Repère les **familles de build** de chaque champion (même premier objet, au moins 12 % des
   parties) avec leur cœur, leurs runes et leur taux de victoire par contexte adverse : l'app
   choisit la famille adaptée à la partie, puis suit celle qui a été commencée.
   **Formes (Kayn).** Le build de Kayn dépend de sa forme : Rhaast (forme rouge, que remplissent
   les dégâts aux champions de mêlée) ou Assassin de l'ombre (forme bleue, dégâts aux champions à
   distance). Riot enregistre la forme prise dans chaque partie (`championTransform`, seul Kayn s'en
   sert). Pour lui, les variantes sont **une par forme** (`variants[].form` : `slayer` ou
   `assassin`, build calculé sur les seules parties de cette forme) au lieu des familles d'objets :
   son premier objet, souvent acheté avant la transformation, ne dit pas quelle forme suivra. Les
   parties terminées avant la transformation ne comptent pour aucune forme. `forms.byRanged` donne,
   selon le nombre d'adversaires à distance (0 à 5), les parties et le taux de victoire de chaque
   forme : l'app en tire la forme probable dès la sélection. Tant qu'une des deux formes n'a pas
   assez de parties (début de patch), les familles d'objets restent publiées.
9. Mesure, tous champions du poste confondus, chaque objet **face à chaque champion adverse et
   face aux objets adverses** (anti-soins, dégâts en % des PV, boucliers, stase / anti-sorts,
   pénétration, armure, RM, vol de vie, critiques), en retirant l'effet que cet adversaire a sur tout le
   monde. Les objets adverses sont ceux **déjà achetés au moment de chaque achat** (ce que l'app voit
   en partie), et l'achat est jugé à avance égale (victoires en plus de l'attente selon l'écart d'or) ;
   tant qu'il n'y a pas 20 000 achats mesurés ainsi sur le patch, ce sont les objets de fin de partie.
   Les **sorts d'invocateur et clés de voûte adverses** sont mesurés de la même façon (`#cleanse`,
   `#exhaust`, `#ignite`, et par effet : `#ksHeal` soins, `#ksAs` vitesse d'attaque, `#ksBurst`,
   `#ksTank`) : l'API en jeu les donne à l'app dès le début de la partie.
   Ces écarts sont publiés déjà lissés, et seulement s'ils dépassent 0,4 point. Le hasard y est
   corrigé comme pour les autres lissages (`priors.noise`, mesuré sur les paires d'alliés) et, pour
   les achats jugés à avance égale, selon la vraie variance d'une victoire en plus de l'attente
   (e(1 − e), `nowVar`) : sans cela, les parties reprises du patch précédent faisaient paraître nuls
   tous ces écarts en début de patch (aucun publié sur la Faille du 18 au 24 novembre 2026). Publie
   aussi tous les champions vus dans l'équipe adverse, quel que soit leur poste (`threats` :
   parties, taux de victoire de leur équipe, taux de ban), pour les conseils de ban.
10. **Backtest** : chaque nouvelle partie est comparée à la méta précédente avant d'être ajoutée
    (famille recommandée suivie ou non, choisie comme l'app, objets du cœur face aux adversaires
    compris depuis le 1er décembre 2026 ; chaque achat du 4e au 6e objet parmi les objets
    conseillés à ce moment, ou non, comparés au même rang ; et le conseil d'objet suivant, à or
    égal, voir « Objet suivant » ; et les runes, bottes, départ, compétences, familier, moment des
    bottes et sorts que l'app aurait conseillés, voir « Choix de début de partie »). Le taux de
    victoire des groupes est publié dans `meta.json` (`backtest`) et dans le journal.
11. Mesure par contexte adverse les **options courantes** de chaque champion (pages de runes, aussi
    par famille de build ; bottes ; familier, aussi selon le jungler adverse ; ordre des
    compétences) : l'app garde le choix du build sauf si une autre option gagne nettement plus.
12. Mesure les **combats entre les deux junglers** (éliminations où l'autre a participé) par
    période (avant 6 min, 6 à 14 min, après), et le **début de partie** de chaque jungler (côté de
    la carte à 2 minutes, minute et voie de sa première élimination). Affiché avant la partie.
13. Calcule les repères Master+ de chaque jungler (farm et or à 10/15 min, minute des deux
   premiers objets, participation, vision) utilisés par le bilan d'après-partie de l'app.
14. **Réglage automatique du moteur** : sur les mêmes nouvelles parties (évaluées avec la méta de
    la veille), mesure combien chaque critère du moteur de l'app prédit réellement la victoire
    (force du champion, jungler adverse, alliés et adversaires, composition adverse, équilibre de
    l'équipe, famille de build, runes / bottes / familier / compétences, objets face aux
    adversaires). Chaque critère reçoit un coefficient (1 = poids actuel, borné entre 0 et 5,
    rapproché de 1 s'il est mal mesuré), publié dans `meta.json` (`tuning`) dès 2 000 parties :
    l'app multiplie chaque critère par son coefficient. Un critère ajouté (composition adverse et
    équilibre de l'équipe, 1er décembre 2026) garde les parties déjà comptées et se mesure sur les
    suivantes. Le backtest publie aussi la preuve du choix du champion (`backtest.draft`) :
    parties où la draft le favorisait d'au moins 0,5 point contre celles où elle le défavorisait,
    et champions forts contre faibles (1 point), victoires en plus observées et prévues.
15. **Contrôle des données** : si les runes, les objets, les compétences ou les positions ne sont
    plus trouvés pour la plupart des junglers (format des réponses de Riot changé), la collecte
    échoue sans rien publier. GitHub envoie alors un e-mail d'échec du workflow.
16. Écrit `meta.json` (et `meta-gold.json`). Les champions qui n'ont pas encore assez de parties sur le nouveau patch
   gardent leur build du patch précédent (l'app prend alors les runes recommandées par Riot).

Les compteurs du patch sont conservés dans `state/` (`state/gold/` pour la méta Or à Émeraude), sur la branche `data` du dépôt (réécrite à chaque exécution pour ne pas alourdir l'historique de `main` ; fichiers compressés en `.json.gz`, car GitHub refuse les fichiers de plus de 100 Mo) : chaque exécution ajoute de nouvelles parties,
les données s'affinent donc de jour en jour jusqu'au patch suivant. Au changement de patch, les
données du patch précédent sont reprises avec un poids de 25 % pour des builds stables dès le
premier jour, sans les « miettes » (cases valant moins d'une demi-partie une fois reprises : pages
de runes et combinaisons vues une seule fois). Sans cela, chaque patch transmettait toute sa traîne
au suivant et l'état ne faisait que grossir.
En cours de patch, ces miettes ne sont retirées que si un état dépasse 250 Mo. Les métas sont
publiées avant l'enregistrement de l'état : si celui-ci échoue, l'app reçoit quand même la
nouvelle méta.

## Lissage mesuré

Un taux de victoire observé sur n parties s'écarte du vrai taux d'environ 50 / √n points : ±5
points sur 100 parties. Or les vrais écarts entre deux options (pages de runes, objets,
affrontements…) sont de l'ordre de **1 point**. Choisir « le meilleur taux observé » revient donc
souvent à choisir l'option la plus chanceuse.

Pour chaque famille de statistiques, la collecte mesure donc sur ses propres données la taille des
vrais écarts (variance observée − variance due au hasard), ce qui donne un nombre de parties
« a priori » k. Un écart observé sur n parties est ensuite retenu pour n / (n + k) de sa valeur.
Ces forces sont publiées dans `meta.json` (`priors`) et l'app applique le même calcul
(`src/stats.mjs`, `src/priors.mjs`). Mesures de novembre 2026 (patch 16.22) :

| Statistique | Vrai écart (écart-type) | k |
| --- | --- | --- |
| Force d'un champion à son poste | ≈ 1,5 point | ≈ 1 000 |
| Affrontement direct (voie), propre au champion | 1 à 2,7 points | 350 à 2 500 |
| Synergie avec un allié | non mesurable | maximum |
| Contre un adversaire hors voie, propre au champion | 0,6 à 0,8 point | 4 000 à 7 000 |
| Équilibre de l'équipe (magique / physique, ligne de front) | jusqu'à 2 points | mesuré à part |
| Champion selon la composition adverse | 0 à 2 points | 600 à maximum |
| Famille de build, clé de voûte | 0,4 à 1 point | 2 500 à 15 000 |
| Page de runes, bottes, compétences, départ | 0,5 à 1,8 point | 700 à 6 500 |
| Objet comparé aux autres au même rang | ≈ 1,6 point | ≈ 1 000 |
| Runes / bottes / objets selon la composition adverse | non mesurable à ce volume | maximum |
| Objet face à un champion adverse précis | non mesurable à ce volume | maximum |

« Non mesurable » ne veut pas dire que l'effet n'existe pas en jeu, mais qu'il est trop petit pour
être distingué du hasard avec ce nombre de parties : il ne pèse alors presque rien, et pèsera
davantage de lui-même quand il y aura plus de parties (clé de production).

**Écart propre au champion.** Un champion fort fait perdre tous ses adversaires : « 45 % contre
Fizz » ne dit rien d'un pick si tous les champions du poste font 45 % contre Fizz. Pour les
affrontements, les alliés et les adversaires, la collecte retire donc l'effet général de chaque
partenaire (sa moyenne sur tous les champions du poste) et ne mesure que ce qui reste ; l'app fait
de même. C'est le seul écart qui se retrouve sur les parties suivantes.

**Mesure regroupée.** Chaque force est mesurée sur chaque poste et niveau, puis rapprochée de la
même mesure faite sur les six métas ensemble (bien plus précise) selon son incertitude. Le hasard
est aussi corrigé pour les compteurs repris du patch précédent avec un poids réduit, plus précis
que leur nombre de parties ne le laisse croire (champ `noise` de `priors`).

**Équilibre de l'équipe** (`fit` dans `meta.json`) : régression des écarts propres aux paires
d'alliés sur le produit des profils (dégâts magiques × dégâts magiques, résistance × résistance).
Une équipe toute magique ou toute physique, ou une deuxième ligne de front, gagne moins ; l'app
en déduit l'effet de chaque pick selon les alliés déjà choisis, dès le premier.

Validation hors échantillon (parties du 9 au 12 novembre prédites avec les métas du 9, six métas) :
l'équilibre de l'équipe prédit les parties suivantes à 88 % de sa taille (z = 6,7) ; les
affrontements directs et les adversaires hors voie sont prédits eux aussi (z = 6,2 et 5,3), les
synergies avec un allié ne le sont pas (z = 0,7).

Validation hors échantillon (parties du 10 et 11 novembre prédites avec la méta du 9) : avec
l'ancien lissage fixe, l'effet prédit d'un affrontement direct était 4 à 20 fois trop fort, et la
prédiction était moins bonne que de ne rien prédire ; avec le lissage mesuré, elle est calibrée.

## Objet suivant (2e au 6e objet)

Chaque achat du 2e au 6e objet légendaire est mesuré **selon ce qui est déjà possédé et selon la
partie**, à **or égal** (`src/nextItems.mjs`, publié dans `builds[].next` ; 2e objet ajouté le
24 novembre 2026). Les 2e et 3e objets complètent le cœur : l'app ne remplace le 3e que si un autre
gagne nettement plus après les deux premiers dans cette partie (par exemple face à un adversaire très
en avance), et le 2e seulement si la preuve du 2e objet (`backtest.next.ranks['1']`) est nettement
positive, avec un écart plus grand (≈ 2 points).

- **À or égal.** Un objet acheté surtout en menant gagne souvent… parce qu'on menait. Chaque achat
  est donc comparé à la victoire attendue à ce moment : seules les victoires en plus comptent.
  Depuis le 18 décembre 2026 (état v8), cette attente est plus stricte (`expectedWin`) : écart d'or
  des équipes par tranches de 2,5 points (de -20 % à +20 %, `leadFine`), puis, dans chaque tranche,
  **situation du joueur lui-même** (`leadSelf`) : son or face à son adversaire direct (`itemSelf`,
  tranches de ±5, 15 et 30 %) et s'il est mort dans les 3 dernières minutes (`itemDied`) ; chaque
  niveau est ramené vers le précédent quand il a peu d'achats (30 parties). Avec les 7 tranches
  d'écart des équipes seules (courbe toujours publiée dans `lead`), un objet qu'on s'offre quand tout
  va bien gardait un avantage qui venait de la situation : l'Ange gardien ressortait à +2,5 points
  pour tous les champions, trois fois plus que tout autre objet, et entrait dans le cœur de six
  junglers. Le passage à v8 ne garde que 10 % des mesures faites avec l'ancienne attente (objet
  suivant, objets face aux objets adverses, défense) : les nouveaux achats prennent vite le dessus.
  La même attente sert au **3e objet du cœur** (`c3x`, voir `selectBuild` : à avance égale dès 150
  achats mesurés ainsi après les deux premiers objets, au taux brut avant) et aux **effets d'objets**
  (`slx`, dans `situational` et l'effet regroupé : à avance égale dès 300 achats du champion).
- **Après les objets possédés.** Pour chaque objet déjà acheté, l'écart d'un objet suivant par
  rapport à son écart habituel (interaction), pondéré par ce que cet objet distingue : un objet que
  presque tout le monde a déjà ne dit rien de plus. Un objet presque jamais pris après un objet
  possédé (moins de 5 achats sur au moins 300) est écarté.
- **Selon la partie.** Mêmes interactions avec la composition adverse (dégâts magiques ou
  physiques et équipe critique **au moment de l'achat**, d'après les objets que les adversaires ont
  déjà achetés à cette minute, comme l'app les voit en partie ; soins, résistance, contrôles) et
  alliée (voir « Équipe alliée »), avec l'avance ou le
  retard au moment de l'achat, et avec une **menace** à ce moment, définie exactement comme dans
  l'app (`threatContexts`) : l'adversaire qui a le plus d'objets (or dépensé), s'il en a au moins
  30 % de plus que la moyenne de son équipe et 1 500 pièces d'or de plus, ou celui qui cause la
  plupart de tes morts récentes (1 par mort, 0,5 par assistance, moitié moins toutes les 10 minutes,
  au moins la moitié, `itemFocus`), selon ses dégâts du moment (profil corrigé par ses objets ;
  `fedAp` : surtout magiques, `fedAd` : surtout physiques). L'app n'impose un objet anti-soins
  face à une équipe qui soigne beaucoup que si la collecte mesure qu'il y fait gagner (voir
  « Défense face à une menace » ; d'office jusqu'au 1er décembre 2026).
- **Lissage mesuré**, comme le reste (`priors.nx0`, `nxJ`, `nxC`) : l'écart propre est rapproché
  de l'écart moyen de l'objet sur tous les champions, les interactions sont rapprochées de 0.

L'app reprend la même estimation (`engine/nextItems.ts`, vérifiée par un test de parité) et choisit
les objets un par un : le suivant est celui qui gagne le plus après les objets déjà prévus, parmi
ceux que ce champion achète au moins 100 fois à ce stade (en dessous, l'estimation serait celle des
autres champions), corrigé par des mesures seulement depuis le 1er décembre 2026 : objets face aux
adversaires précis (écarts × coefficient du réglage), défense face à une menace (gain mesuré, là où
il est nettement positif), tes parties. Le backtest juge ce même conseil (`adviceExtra`).

**Preuve hors échantillon.** Chaque nuit, avant d'ajouter les nouvelles parties, chaque achat du
3e au 6e objet est comparé au conseil de la méta de la veille (`backtest.next` dans `meta.json`) :

- victoires en plus des achats conformes au conseil moins celles des autres achats (`gain`, avec
  son erreur type `se`), pour plusieurs poids de la popularité (`gamma` : part des joueurs qui
  prennent l'objet après les mêmes objets, de 0 à 1) ;
- calibration : victoires en plus observées par point d'écart prévu (1 : prévisions exactes) ;
- pour chaque poids, l'écart prévu entre les achats conformes et les autres (`predicted`) et la
  « pente de décision » : gain observé ÷ écart prévu (`slope`, `se`, dès 1 000 achats de chaque
  côté) ;
- l'ancien conseil (objets les plus construits selon le contexte), jugé de la même façon sur les
  achats du 4e au 6e objet (`old`) ;
- le gain par rang avec le poids retenu (`ranks` : '1' = 2e objet… '5' = 6e objet) ;
- le gain des seuls achats jugés depuis la dernière version du conseil (`since` : `v`, `start`,
  `gain`, `se`) : le backtest du patch mélange sinon l'ancien et le nouveau conseil.

**Défense face à une menace** (`meta.defense`) : quand une menace fait surtout des dégâts magiques
(`fedAp`) ou physiques (`fedAd`), ou quand l'équipe est en retard (`behind`), les achats défensifs
adaptés (RM, armure ; en retard, armure, RM ou PV) sont comparés aux autres achats faits dans la
même situation, à avance égale (`gain`, `se`). De même pour l'anti-soins face à une équipe qui
soigne beaucoup (`heal`, depuis le 1er décembre 2026). Depuis cette date, l'app ajoute ce gain mesuré
aux objets adaptés (et impose l'anti-soins) là seulement où il est nettement positif, au lieu des
règles écrites à la main ; ailleurs, l'objet suivant mesuré, qui tient compte de ces situations,
décide seul.

**Échanges en fin de build** (`backtest.swap`) : au 5e objet légendaire, l'échange le plus rentable
d'après l'objet suivant (vendre un objet, hors deux premiers objets du cœur, en acheter un autre) est
calculé avec la méta de la veille. Quand un échange était conseillé (écart d'au moins 2 points), les
joueurs qui ont acheté l'objet conseillé après une revente sont comparés à ceux qui n'ont rien changé,
à avance égale (`gain`, avec son erreur type). L'app ne propose ces échanges que s'ils font nettement
gagner (gain moins deux erreurs types au-dessus de 0, sur au moins 100 échanges suivis). Novembre
2026 : sur la Faille, tous les échanges vont avec la défaite (−6 points pour l'échange conseillé,
−8 à −10 pour les autres, +1 pour rien changer), donc aucun n'est proposé.

Dès 1 000 achats vérifiés, `nextModel` publie le poids de popularité qui a le mieux réussi et la
pente (rapprochée de 1 selon son incertitude, bornée entre 0 et 2) : l'app multiplie les écarts par
cette pente. C'est la pente de décision dès qu'elle est mesurée (la question que pose l'app : suivre
le conseil rapporte-t-il autant que prévu ?), sinon la pente de calibration de tous les achats, plus
sensible aux objets rares (bot Master+, novembre 2026 : calibration 0,2 alors que le conseil
rapportait +2,9 points, ce qui réduisait son poids à un tiers). Si les écarts ne se vérifient pas le lendemain (pente proche de 0), les
règles reprennent la main et l'app n'affiche plus d'explication tirée de ces mesures. Le résultat
est affiché dans l'app (Réglages, « Qualité du moteur », et Bilan, « L'app t'aide-t-elle ? »).

Mesure sur les vraies parties avant ce modèle (backtest publié par les six métas) : acheter un
des trois objets les plus construits selon le contexte ne gagnait pas plus que les autres achats
(de −0,5 à +0,8 point selon la méta), d'où ce modèle.

### Variantes du conseil (depuis le 14 décembre 2026)

Le conseil de l'app ajoute trois pièces à l'objet suivant mesuré : un seuil (100 achats de l'objet par
ce champion à ce stade), les objets face aux adversaires précis et la défense mesurée face à une
menace. Chaque achat jugé l'est aussi avec quatre variantes : « brut » (objet suivant mesuré seul, le
conseil d'avant le 1er décembre), « sansSeuil », « sansContres » et « sansDefense ». Pour chacune,
`backtest.next.variants.vs` publie son gain et l'écart avec le conseil de l'app (`diff`) sur les
mêmes achats, avec une erreur type appariée, bien plus précise que deux gains comparés séparément.

Après chaque collecte, les écarts des 10 métas sont regroupés (`advice.tests`). Une variante ne
remplace le conseil de l'app (`meta.advice`, publié dans chaque méta et lu par l'app) que si elle
gagne nettement plus (écart moins deux erreurs types au-dessus de 0) sur au moins 300 000 achats ;
sinon le conseil est gardé, y compris au changement de patch. Les comparaisons se font toujours
face à la version en cours : si elle change, elles repartent de zéro, et `since` aussi.

Pourquoi : au début du patch 16.24, le gain du conseil était d'environ 0,6 point sous celui du
16.23 au même âge du patch (+1,6 contre +2,2 au 5e jour), alors qu'en fin de 16.23, à moment égal,
la mise à jour « règles » n'avait rien coûté. Les variantes disent si une pièce en est la cause ou si
c'est le patch. (Le gain d'un patch est plus haut ses premiers jours puis redescend : on le compare
au même âge, jamais au cumul d'un autre patch.)

## Choix de début de partie

Runes, bottes, départ, ordre des compétences, familier, moment des bottes et sorts d'invocateur :
chaque nuit, chaque partie est comparée à l'option que l'app aurait conseillée avec la méta de la
veille (celle du build, ou une autre si elle gagne nettement plus dans les contextes de la partie,
calculée comme l'app : `backtest.mjs recommendedChoice`). Publié dans `backtest.choices` : victoires
en plus du taux du champion, conseil suivi moins autres (`gain`, `se`), et `switched` : la même
mesure dans les parties où l'app aurait changé d'option. L'app remplace l'option du build par la
plus jouée si elle est nettement perdante (sur au moins 1 000 parties de chaque côté), et cesse de
changer d'option selon la partie si ce changement est nettement perdant.

## Adversaire direct, équipe alliée et moment des bottes

**Adversaire direct** (le jungler adverse pour un jungler, le joueur d'en face sinon). Le départ,
les bottes, la clé de voûte, la famille de build (1er objet), le moment des bottes et le familier
sont mesurés face à chaque adversaire (`opp` dans `builds[].choices` et `builds[].variants`) :
écart du taux de victoire de l'option face à lui, une fois retirés le taux habituel de l'option et
l'effet de cet adversaire sur le champion (un adversaire fort fait perdre toutes les options : cela
n'en distingue aucune). Écarts lissés avec la force mesurée (`priors.choiceVs`), publiés à partir
de 0,3 point. Le backtest de la famille et le réglage du moteur en tiennent compte.

**Équipe alliée.** Deux contextes de plus, tirés de la composition attendue des quatre alliés :
`allyAp` (alliés surtout magiques, au moins 55 % de dégâts magiques) et `allyAd` (surtout physiques,
35 % au plus). Ils comptent partout comme la composition adverse : familles de build (un champion
qui joue AP ou AD, comme Kai'Sa ou Varus), runes et autres choix, objets, objet suivant. L'app
n'utilise plus sa règle manuelle des dégâts qui manquent à l'équipe dès que la méta mesure ces
contextes.

**Type d'adversaire direct** : à distance ou de mêlée (portée d'attaque Data Dragon), dégâts surtout
magiques ou physiques (profil mesuré) : contextes `vsRanged`, `vsMelee`, `vsAp`, `vsAd` pour le départ,
les bottes, les runes, la famille de build, le moment des bottes et les sorts. Bien plus de parties
par cellule qu'un adversaire précis : mesurable dès maintenant, sans attendre la clé de production.

**Sorts d'invocateur** (`builds[].choices.spells`) : paires de sorts mesurées selon la composition, le
type d'adversaire direct et l'adversaire précis ; l'app conseille la paire la plus jouée sauf si une
autre gagne nettement plus dans la partie.

**Moment des bottes** (`builds[].choices.bootsT`) : avant le 1er objet légendaire (`early`), entre le
1er et le 2e (`first`) ou après (`later`), selon la composition et l'adversaire direct. L'app place
les bottes au moment le plus courant pour le champion, sauf si un autre gagne nettement plus.

Ces mesures demandent beaucoup de parties par adversaire : avec peu de données, l'écart lissé est
proche de zéro et l'app garde le choix habituel. La clé de production multipliera les données.

## Classé seulement

Depuis le 3 décembre 2026, la collecte ne lit plus que des parties classées (solo/duo) : l'app ne
sert plus que la ranked, et l'ARAM, ARAM Mayhem et les modes temporaires ne lui apprennent rien.
`meta-aram.json`, `meta-augments.json` et l'état `state/modes/` ne sont plus produits (le workflow
retire les anciens fichiers de la branche `meta` et l'ancien état de la branche `data`). Toutes les
requêtes de la clé vont au classé (avant, les modes en prenaient jusqu'à 25 %, 40 % avec une clé de
production).

## Commandes

```powershell
$env:RIOT_API_KEY = "RGAPI-..."   # votre clé
npm run test-rapide               # 3 minutes sur EUW, résultat dans test-local/
npm start                         # collecte complète (90 min par défaut ; sur GitHub, 300 min toutes les 6 heures)
npm test                          # tests sur données simulées
```

Options : `--minutes 90`, `--roles jungle,mid`, `--regions euw1,kr,na1`, `--gold-regions euw1` (vide : pas de méta Or), `--min-games 40`, `--out dossier`.

## Limites

- Mémoire : les machines de GitHub ont 16 Go, Node est limité à 8 Go (workflow). Le journal note la
  mémoire utilisée toutes les 30 minutes et au plus fort (« [Mémoire] ») : si une collecte s'arrête
  net (« The hosted runner lost communication with the server », 25 novembre 2026), il dit si la
  mémoire montait.
- Les limites de requêtes sont lues dans les réponses de Riot et le journal indique le type de clé
  (« Limites de la clé … → clé production »). Clé personnelle : 100 requêtes / 2 minutes par région,
  soit environ 1 500 parties par heure et par région. Sur GitHub, 4 collectes de 5 heures par jour
  (toutes les 6 heures) utilisent la clé environ 20 heures sur 24. Clé de production : en général 500 requêtes /
  10 secondes, la collecte va alors bien plus vite.
- GitHub peut désactiver une tâche planifiée d'un dépôt public après 60 jours sans activité. Si vous
  recevez l'e-mail d'avertissement, ouvrez l'onglet Actions et cliquez sur « Enable workflow ».
