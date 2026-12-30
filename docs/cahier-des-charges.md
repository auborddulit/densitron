# Cahier des charges — Densitron, générateur de BeerJSON

*Ce fichier est le cahier des charges de Densitron : il fait foi, et se met à jour avec le code. Dernière mise à jour le 4 décembre 2026, pour dire ce qui a été fait réellement ; ce qui était prévu et ne l'est pas est dit comme tel. Le rangement du code est décrit dans [architecture.md](architecture.md).*

## Contexte et objectifs

L'appli sert à concevoir des recettes de bière, et à rien d'autre. Une fois prête, la recette part en fichier BeerJSON vers le logiciel qui gère le brassage, les stocks et le suivi. Les recettes vivent sur ton Nextcloud, lues et écrites directement par WebDAV, comme un coffre KeePass.

Le parcours d'une recette :

1. Conception dans l'appli, sur téléphone ou ordinateur.
2. Enregistrement en `.beerjson` dans le dossier Nextcloud.
3. Import du fichier dans ce logiciel.
4. Brassage, stocks et suivi dans ce logiciel.

Objectifs :

1. Les mêmes recettes sur le téléphone et l'ordinateur.
2. Des fichiers BeerJSON valides au schéma officiel (`@beerjson/beerjson` 1.0.2), pour qu'un autre logiciel les importe sans retouche.
3. Une appli utilisable hors ligne, qui resynchronise ensuite.

| Projet | Licence | Rôle |
| --- | --- | --- |
| [Werb](https://github.com/werb-dev/werb) | MIT | Moteur de calcul et passage BeerJSON, seuls repris |
| [Brewtarget](https://github.com/Brewtarget/brewtarget) | GPL v3 | Catalogue des ingrédients, repris ; modèle pour les densités, les moments d'ajout et l'empâtage ; recettes de contrôle des calculs, à venir |
| [Joliebulle 3](https://www.linuxlinks.com/joliebulle-brewing-assistant-beer-recipe-design-software/) | GPL v3 | Simplicité, vocabulaire français |

## Périmètre

L'appli conçoit des recettes prêtes à brasser ; tout ce qui se passe à partir du brassage appartient au logiciel de brassage.

| Dans l'appli | Dans le logiciel de brassage, donc hors de l'appli |
| --- | --- |
| Connexion à un compte Nextcloud par WebDAV | Stocks, achats, rapprochement des ingrédients avec les matières |
| Liste, recherche et lecture des recettes | Lancement et conduite du brassage, fiche de brassage |
| Création, modification, duplication, suppression d'une recette | Suivi de fermentation, mesures, journal |
| Calculs : DI, DF, ABV, IBU, couleur EBC, comparaison au style | Coût de revient, correction du houblon selon l'acide alpha du lot |
| Conception de l'empâtage : paliers, volumes, températures d'eau | Mise en contenant, douane, ventes |
| Mode hors ligne avec resynchronisation |  |
| Import de BeerXML et BeerJSON existants |  |
| Export en BeerXML, partage en Markdown et en BeerJSON |  |
| Eau de brassage : sels, acide, pH d'empâtage estimé |  |
| Réglages et matériel, partagés par les appareils |  |

Un seul utilisateur, un seul compte Nextcloud par appareil. De Werb, seuls les calculs sont repris : son interface et ses écrans de brassage restent de côté.

## Socle technique

Choix retenu le 2 décembre 2026 : un dépôt neuf, Densitron, qui ne reprend de Werb que son moteur de calcul. L'appli tourne dans Tauri 2, sur Android et Linux ; iOS, Windows et macOS ne sont pas construits.

| Dossier | Origine | Contenu |
| --- | --- | --- |
| `moteur/` | Copie des paquets `calc`, `adapters`, `validate` et `types` de Werb (MIT), avec leurs tests | IBU (Tinseth, Rager), couleur (Morey, Daniels), densités, ABV, volumes d'eau, température d'empâtage, rinçage, passage BeerJSON, validation |
| `interface/` | Neuf, React et TypeScript | Les écrans (liste, fiche, éditeur, empâtage, eau, réglages, Nextcloud) et ce qu'ils affichent ; fichiers et versions, alertes, import et export ; stockage de l'appareil et synchronisation WebDAV avec ETag (`interface/nextcloud/`) |
| `src-tauri/` | Neuf, Rust et un module Kotlin | Coquille Tauri 2, sur Android et Linux : passerelles vers le Nextcloud et Hub'eau, coffre du système, relais local pour l'onglet du navigateur |

Conventions du projet :

- Le français pour le code métier, les tests, les commits et la documentation. Le moteur garde son anglais d'origine ; ses essais neufs et sa documentation sont en français.
- Licence AGPL-3.0-or-later, en-tête SPDX dans chaque fichier neuf ; le moteur garde sa licence MIT.
- Le moins de bibliothèques possible, chaque ajout justifié.

Le dossier `stockage/` prévu au départ n'existe pas : le stockage de l'appareil et la synchronisation vivent dans `interface/`. Le détail du rangement est dans [architecture.md](architecture.md).

Laissé de côté : l'interface de Werb, ses écrans de brassage, sa bibliothèque PDF et sa chaîne Rust compilée pour le navigateur. L'import BeerXML, prévu en dernier, est fait (étape 7).

Points d'attention :

- L'équipe Tauri reconnaît dans [l'annonce de la version 2](https://v2.tauri.app/blog/tauri-2-0-0-release-candidate/) que le mobile est moins abouti que le bureau.
- Les requêtes WebDAV partent du côté natif, par quelques commandes Rust propres à Densitron (bibliothèque reqwest) : pas de blocage CORS. L'extension HTTP de Tauri, prévue au départ, est écartée (3 décembre 2026).

Distribution :

- Android : un APK pour les téléphones ARM 64 bits, construit et signé par GitHub, installé directement. La publication sur F-Droid reste possible ; elle n'est pas faite.
- Linux : AppImage et .deb, construits par GitHub. Sur l'ordinateur, l'appli s'ouvre par défaut dans un onglet du navigateur, à côté des autres outils, servi par son relais local ; une fenêtre reste possible (3 décembre 2026).
- Plus tard, iOS : compilation sur un Mac obligatoire ; sans compte développeur Apple payant, l'appli installée expire au bout de 7 jours. Windows et macOS : pas faits non plus.

## Stockage sur Nextcloud

Chaque recette est un fichier BeerJSON dans un dossier Nextcloud choisi par l'utilisateur, et ce même fichier s'importe tel quel dans le logiciel de brassage. L'appli garde une copie locale pour travailler hors ligne. Les ETags WebDAV empêchent d'écraser une modification faite ailleurs.

### Arborescence

```
Brassage/                          (dossier proposé ; il se choisit en naviguant dans le Nextcloud)
  recettes/
    brouillons/                    (un sous-dossier par statut)
      saison-printemps.beerjson
    essais/
      oatmeal-stout-v2.beerjson
      oatmeal-stout-v2 (conflit téléphone 2026-12-03).beerjson    (copie de conflit, le temps de choisir)
    production/
      west-coast-ipa-v3.beerjson
    archives/
  materiel/
    salle-10hl.beerjson            (objet equipment de BeerJSON, une entrée par cuve)
  reglages-densitron.json          (les réglages, partagés par les appareils)
```

La bibliothèque d'ingrédients personnelle (`bibliotheque/ingredients.beerjson`), prévue au départ, n'est pas faite : le catalogue est embarqué dans l'appli (les ingrédients courants, puis le catalogue de Brewtarget), et le choix d'un ingrédient propose d'abord ceux de vos recettes.

- Contenu d'un fichier recette : `{"beerjson": {"version": 2.06, "recipes": [une seule recette]}}`, comme l'export de Werb. Les six recettes d'exemple de Werb passent la validation par le schéma officiel `@beerjson/beerjson` 1.0.2.
- Le schéma officiel refuse tout champ inconnu, dans la recette comme à la racine. Aucune donnée propre à l'appli n'entre donc dans un fichier recette. Ce qui est propre à Densitron se garde à côté : les réglages dans `reglages-densitron.json`, et le choix du traitement de l'eau (calculé ou à la main, goût voulu) sur l'appareil.
- Hopstand : BeerJSON n'a pas de valeur « whirlpool » pour un ajout. L'ébullition reçoit une étape `boil_steps` « Hopstand » à sa température (par exemple 80 °C, 20 min), et le houblon y renvoie par `timing.step`, avec `use: add_to_boil`. Jamais `add_to_whirlpool`, extension de Werb, absente du schéma officiel.
- Une recette BeerJSON exige un nom, un type, un auteur, un rendement, un volume et des ingrédients. L'appli refuse d'enregistrer sans eux. Elle vérifie chaque fichier par le schéma officiel avant de l'enregistrer, avec un validateur compilé d'avance : l'appli ne fabrique aucun code à la volée, ce que sa politique de sécurité interdit (3 décembre 2026).
- Chaque valeur porte son unité (`{"value": 5, "unit": "kg"}`). L'affichage est métrique ; seule la couleur se choisit, en EBC ou en SRM.
- Nom de fichier : celui de la recette, en minuscules sans accents, des tirets entre les mots (« -2 », « -3 » si une autre recette porte déjà ce nom), suivi de « -v2 », « -v3 »… à partir de la deuxième version. Le fichier suit le nom de la recette : la renommer renomme ses fichiers, toutes versions comprises (même figées : seul le nom change), et la synchronisation les déplace sur le Nextcloud sans les recréer (3 décembre 2026, à la place du nom figé à 4 caractères aléatoires).
- Le dossier se choisit en naviguant dans le Nextcloud, dès la connexion. En changer déplace tout (`recettes/`, `materiel/`, les réglages) sans rien recréer ; une destination qui contient déjà des fichiers Densitron ne reçoit rien, elle peut seulement être adoptée telle quelle, pour les autres appareils (3 décembre 2026).

### Synchronisation

1. Au lancement, après chaque enregistrement, au retour du réseau et à la demande, l'appli liste les quatre dossiers de `recettes/` par PROPFIND (profondeur 1) et récupère l'ETag de chaque fichier.
2. Elle ne télécharge que les fichiers dont l'ETag a changé, puis met à jour sa copie locale.
3. Une modification s'écrit d'abord sur l'appareil, puis part par PUT avec l'en-tête `If-Match: <ETag connu>`.
4. Hors ligne, chaque fichier modifié reste marqué « à envoyer », et part au retour du réseau. « À envoyer » compte tout ce qui attend (recettes, matériels, réglages, suppressions) : « Synchronisé » ne s'affiche que quand plus rien n'attend, et la déconnexion prévient tant qu'il reste quelque chose (4 décembre 2026). La fiche d'une recette dit son état (« À jour sur le Nextcloud », « À envoyer », ou « Deux versions : choisir laquelle garder ») et, en bas, le chemin de son fichier ; enregistrer annonce « Enregistrée sur cet appareil. », puis « Enregistrée et envoyée. » quand ce fichier est arrivé sur le Nextcloud (4 décembre 2026, ticket n° 54).
5. Le matériel et les réglages se synchronisent de la même façon, après les recettes.

La couche de stockage est écrite à neuf autour de l'ETag, pour tenir le tableau ci-dessous.

| Situation | Requête | Comportement |
| --- | --- | --- |
| Nouvelle recette | PUT avec `If-None-Match: *` | Crée le fichier, refuse d'en écraser un existant |
| Modification, fichier inchangé ailleurs | PUT avec `If-Match` | Enregistré, nouvel ETag gardé en cache |
| Modification, fichier changé ailleurs entre-temps | PUT refusé (412) | Aucun écrasement : la version locale est enregistrée à côté sous « nom (conflit téléphone AAAA-MM-JJ).beerjson » et l'utilisateur choisit |
| Suppression | DELETE avec `If-Match` | Le fichier part dans la corbeille Nextcloud, récupérable |
| Changement de statut ou de nom | MOVE avec `If-Match` et `Overwrite: F` | Le fichier est déplacé sans être recréé ; rien n'est écrasé |
| Suppression, fichier changé ailleurs entre-temps | DELETE refusé (412) | Il n'est pas jeté : il revient sur l'appareil |
| Fichier supprimé ailleurs | Absent du PROPFIND | Retiré de l'appareil, sauf s'il a des modifications locales non envoyées |
| Beaucoup de fichiers disparus d'un coup : un dossier de statut entier, ou au moins deux recettes et plus de la moitié | Absents du PROPFIND | Rien n'est retiré : l'appli demande s'il faut les renvoyer sur le Nextcloud ou les retirer de l'appareil (4 décembre 2026) |
| Matériels disparus d'un coup : le dossier `materiel/`, ou au moins deux matériels et plus de la moitié | Absents du PROPFIND | La même règle que pour les recettes : rien n'est retiré, l'appli demande s'il faut les renvoyer ou les retirer. Un matériel supprimé ailleurs se retire (4 décembre 2026) |
| Réglages disparus du Nextcloud | Absents du PROPFIND | Jamais effacés de l'appareil : renvoyés par PUT avec `If-None-Match: *` (4 décembre 2026) |
| ETag inconnu | Aucun envoi par-dessus | La version de l'appareil va à côté, en copie de conflit (4 décembre 2026) |
| Suppression ou déplacement, ETag inconnu | GET, comparaison avec ce que l'appareil a, puis DELETE ou MOVE avec `If-Match` (l'ETag de la version lue) | Aucun DELETE ni MOVE ne part sans `If-Match`. Le même contenu : la requête part. Un autre : rien n'est supprimé ni déplacé ; une recette ou un matériel supprimé ici revient sur l'appareil ; une recette seulement déplacée ici prend le contenu du Nextcloud puis se déplace, et part en copie de conflit si elle a aussi été modifiée ici ; une copie de conflit qui n'est plus celle montrée ne bouge pas, et l'appli demande de synchroniser. Si le Nextcloud ne donne aucun ETag, rien ne part, et la synchronisation suivante réessaie. Le changement de dossier de Densitron garde ses propres règles (4 décembre 2026, ticket n° 50) |
| Réglages changés sur deux appareils | PUT avec `If-Match` | Fusionnés réglage par réglage : chaque appareil garde ceux qu'il a changés |
| Matériel changé sur deux appareils | PUT avec `If-None-Match: *` | Les deux versions sont gardées, la seconde nommée d'après son appareil |

La passerelle qui fait ces requêtes ne lit, n'écrit, ne jette et ne déplace que les fichiers de cette arborescence ; elle ne touche pas au reste du Nextcloud (4 décembre 2026).

## Fonction 1 : lire et créer des recettes

L'utilisateur consulte, crée et modifie ses recettes, et les chiffres clés se recalculent à chaque changement d'ingrédient. L'affichage est en unités métriques (kg, g, L, °C), les densités en degrés Plato et la couleur en EBC, ou SRM au choix ; pas d'unités US (3 décembre 2026).

### Écrans

| Écran | Contenu |
| --- | --- |
| Liste des recettes | Recherche par nom, style et ingrédient ; tri par « Récentes » (les dernières modifiées d'abord, à l'ouverture), par nom ou par style ; la date de modification se garde à côté de la recette, jamais dans son fichier : celle de l'appareil tant que la recette attend d'être envoyée, celle du Nextcloud ensuite, et ni un changement de statut ni le déplacement d'un fichier ne la changent (ticket n° 72) ; filtre par statut ; petite pastille de couleur à côté de la valeur EBC ; badges de statut et d'alertes ; état de synchronisation ; import BeerXML et BeerJSON |
| Fiche recette (lecture) | DI, DF, ABV, IBU, EBC en tête ; ingrédients par sorte (fermentescibles, houblons, divers, levure), comme le prototype (4 décembre 2026) ; paliers d'empâtage et volumes d'eau ; nuancier de couleur ; points d'attention ; statut et version ; eau, fermentation, notes |
| Éditeur | Volume, rendement, style, fermentescibles, houblons (ébullition, hopstand à sa température, à cru), levure, divers, empâtage, eau, fermentation et carbonatation, notes ; ajout d'ingrédient depuis le catalogue. Le matériel ne se choisit pas par recette : il se règle une fois, dans les Réglages |
| Comparaison au style | La plage BJCP du style sous chaque chiffre (DI, DF, ABV, IBU, EBC), en rouge quand il en sort ; pas de jauge |
| À propos | Depuis les Réglages : version, licence, ce qui est repris d'autres projets, sources, textes des licences |

Actions : créer, dupliquer, supprimer, mettre à l'échelle d'un autre volume, importer un BeerXML ou un BeerJSON existant (plusieurs recettes d'un coup, découpées en un fichier chacune), exporter en BeerXML pour d'autres logiciels, partager en Markdown et en BeerJSON (sans votre commune ni votre matériel), télécharger le fichier de la recette. Une recette importée arrive en brouillon. À l'import, le genre de chaque fermentescible (grain, sucre, extrait…) se lit avec tolérance : majuscules, accents, mots français courants (« Sucre », « Extrait », « Extrait sec », « Céréale »). Un genre absent ou inconnu reste un grain, et l'import le signale en nommant l'ingrédient (« Genre inconnu pour "Sucre candi" : lu comme un grain, à vérifier ») ; il se corrige ensuite dans l'éditeur. Un sucre, un extrait ou du miel que le fichier place à l'empâtage passe à l'ébullition, 15 minutes avant la fin, et l'import l'annonce (« 1 sucre placé à l'ébullition : Sucre candi »). Un fermentescible sans moment prend le moment habituel de son genre, celui du catalogue : un sucre 15 minutes avant la fin de l'ébullition, du miel à la fin, un extrait 60 minutes avant la fin (ou au début d'une ébullition plus courte), un fruit ou un jus en fermentation, des flocons et autres à l'empâtage ; l'import l'annonce par une phrase par sorte (« 1 miel placé à l'ébullition : Miel de fleurs », « 1 fruit placé en fermentation : Purée de mûre », « 1 ingrédient (flocons et autres) placé à l'empâtage : Flocons d'avoine »), sauf pour un grain, qui reste empâté (4 décembre 2026, ticket n° 82). Les signalements s'affichent sous chaque recette avant l'import, et l'annonce de l'import les répète. Aucun export particulier pour le logiciel de brassage : le fichier .beerjson du dossier s'y importe tel quel.

### Calculs

Notations : m en kg, V = volume dans le fermenteur en L, Y = rendement de l'ingrédient en % (champ yield de BeerJSON), η = rendement de l'équipement (1 pour les sucres et extraits).

Densité initiale (DI) :

```math
(DI - 1) \times 1000 = \frac{\sum m \cdot \frac{Y}{100} \cdot 384 \cdot \eta}{V}
```

Les densités se comptent comme dans Brewtarget, sauf avant ébullition : la DI, tout ce qui passe par la chaudière ; l'alcool et la DF comptent en plus les ajouts de fermentation. Un grain infusé au lieu d'être empâté rend 60 % de son extrait.

La densité d'avant ébullition est la densité à viser après filtration : celle qu'on vérifie au densimètre, le jour du brassage, sur le moût qui sort de la filtration, avant d'ajouter quoi que ce soit. Elle ne compte que la maische, grains empâtés et infusés, et se calcule au volume d'avant ébullition, donc avant évaporation : aucun sucre, extrait ou miel ajouté ensuite n'y entre, quel que soit son moment. Densitron s'écarte ici de Brewtarget, qui y compte aussi ce qui entre dès le début de l'ébullition (décidé le 4 décembre 2026). L'onglet Empâtage lui donne sa propre ligne, « Densité à viser après filtration », avec la phrase « Sans les sucres ajoutés à l'ébullition », à côté de celle du volume d'avant ébullition ; une recette tout en extraits, sans maische, ne l'affiche pas.

Densité finale (DF), avec A = atténuation de la levure en % :

```math
DF = 1 + (DI - 1)\left(1 - \frac{A}{100}\right)
```

Taux d'alcool :

```math
ABV = (DI - DF) \times 131{,}25
```

Amertume, méthode Tinseth, pour chaque ajout de houblon (α = acides alpha en fraction, m\_h en g, t = temps d'ébullition en min, G = densité initiale, comme dans Werb) :

```math
IBU = \sum 1{,}65 \times 0{,}000125^{(G-1)} \times \frac{1 - e^{-0{,}04\,t}}{4{,}15} \times \frac{\alpha \cdot m_h \cdot 1000}{V}
```

Le houblon de premier moût compte comme une ébullition complète majorée de 10 %, et le houblon à l'empâtage pour 20 % d'une ébullition complète ; à cru ou au conditionnement, aucune amertume. Ces deux parts se règlent (Réglages › Avancé).

Couleur, méthode Morey (°L : la couleur du grain en degrés Lovibond ; le moteur y convertit celle de chaque malt, notée en SRM, avant le calcul ; un fermentescible sans couleur reste à 0 °L) :

```math
{}^{\circ}L = \frac{SRM_{malt} + 0{,}76}{1{,}3546} \qquad MCU = \frac{\sum {}^{\circ}L \cdot m \cdot 8{,}345}{V} \qquad SRM = 1{,}4922 \cdot MCU^{0{,}6859} \qquad EBC = 1{,}97 \cdot SRM
```

La même conversion vaut pour la méthode de Daniels, qui attend aussi du Lovibond. La formule de Morey reste une estimation, peu fiable pour les bières très foncées.

Ces calculs viennent, testés, de `packages/calc` de Werb, qui propose aussi Rager pour l'IBU et Daniels pour la couleur : les deux se choisissent dans Réglages › Avancé. Le contrôle contre Brewtarget sur une dizaine de recettes de référence, avec un écart toléré de 1 point de densité, 1 IBU et 1 EBC, reste à faire : il attend les chiffres de référence (ticket n° 68).

Hopstand : l'isomérisation ralentit sous 100 °C. Sous cette température, le moteur de Werb ne prend plus Tinseth mais la cinétique de Malowicki : formation et dégradation des acides iso-alpha, chacune à sa vitesse à la température du hopstand. La vitesse de formation suit la loi d'Arrhenius (T en kelvins) ; à 80 °C, elle vaut 0,17 fois celle de l'ébullition.

```math
\frac{k(T)}{k(373{,}15)} = e^{-11\,858\left(\frac{1}{T} - \frac{1}{373{,}15}\right)}
```

## Fonction 2 : assistant d'empâtage

L'assistant transforme les paliers voulus en consignes chiffrées : quelle quantité d'eau, à quelle température, à quel moment. Il s'inspire du concepteur d'empâtage de Brewtarget et s'appuie sur les calculs de température et de rinçage de Werb. Les paliers sont enregistrés dans la recette, dans l'objet `mash` et ses `mash_steps` de BeerJSON (température, durée, volume, ratio eau/grain, température d'infusion) ; le logiciel de brassage les reprend à l'import avec l'eau d'empâtage.

### Ce que l'utilisateur saisit

- Les paliers, un à un : l'éditeur part d'un palier unique à 66 °C, et on en ajoute. Les profils tout faits (BIAB, profil enregistré) ne sont pas faits.
- Pour chaque palier : son type (infusion ou chauffe ; une décoction déjà écrite dans une recette importée est gardée), la température visée, la durée. Le rinçage est une étape à part, que l'assistant d'eau écrit.
- La température du grain et le ratio eau/grain du premier palier.
- Le matériel (Réglages › Matériel), une fois pour toutes : contenance et pertes de la cuve d'empâtage, de la chaudière, du fermenteur et de la cuve d'eau chaude, eau retenue par le grain, évaporation par heure. La cuve d'empâtage a deux volumes sous le grain : le volume sous le faux fond, au-dessus de la sortie, qui ressort avec le moût, et la perte, sous la sortie, qui reste dans la cuve et s'écrit dans le `loss` de BeerJSON. BeerJSON n'a pas de champ pour le premier : il se garde dans les réglages, une valeur par matériel rattachée au nom de son fichier, jamais dans le fichier du matériel ni de la recette ; renommer le matériel la garde, le supprimer la supprime, et la copie d'un matériel changé sur deux appareils la reprend. Un matériel enregistré avant, sans cette valeur et avec une perte, porte « Vérifiez ces deux volumes : la perte ne compte plus que ce qui reste sous la sortie. », jusqu'à ce qu'on modifie l'un des deux ou qu'on l'enregistre (15 décembre 2026, ticket n° 105). La masse et la capacité thermique de la cuve ne sont pas prises en compte. Sans matériel, les volumes ne se calculent pas, et la fiche le dit.

### Ce que l'assistant calcule

Température de l'eau d'empâtage (formule de Palmer en métrique ; T1 = température du grain, T2 = température visée, r = ratio en L/kg) :

```math
T_{eau} = \frac{0{,}41}{r}\,(T_2 - T_1) + T_2
```

Eau bouillante à ajouter pour monter d'un palier (G = masse de grain en kg, W\_m = eau déjà dans la cuve en L, T\_w = température de l'eau ajoutée) :

```math
W_a = \frac{(T_2 - T_1)\,(0{,}41\,G + W_m)}{T_w - T_2}
```

Volumes du jour :

- Eau d'empâtage = ratio × masse de grain + volume sous le faux fond + perte de la cuve d'empâtage : elle remplit d'abord la cuve sous le grain, et toute cette eau chauffe avec la maische (sa température, ses sels et la contenance de la cuve se comptent avec elle). Le fichier de la recette l'écrit sur son premier palier, avec le rapport eau / grain du grain seul. L'eau bouillante des infusions suivantes est prise sur le rinçage : le total d'eau ne change pas.
- Volume avant ébullition = (volume final + pertes de fin d'ébullition) ÷ 0,96 + évaporation × durée : le moût chaud perd 4 % de son volume en refroidissant, et la chaudière doit en tenir compte.
- Eau de rinçage = volume avant ébullition + absorption du grain − ratio × masse de grain − volume sous le faux fond. L'eau totale vaut volume avant ébullition + absorption + perte. L'absorption par kg de grain est un réglage de l'équipement. C'est un maximum : l'onglet Empâtage dit de s'arrêter à la densité à viser après filtration (15 décembre 2026, ticket n° 105, le modèle de Brewtarget).
- Décoction : le volume de moût épais à prélever n'est pas calculé.

### Ce que l'assistant affiche

- Un récapitulatif des consignes, par exemple « Eau d'empâtage : 15,2 L à 72,4 °C » puis « Palier 66 °C pendant 60 min ». Les minuteurs et la conduite du brassage restent dans le logiciel de brassage.
- Les paliers seulement : la courbe température/temps n'est pas faite (3 décembre 2026).
- Des alertes : cuve d'empâtage ou chaudière trop pleine, ratio eau/grain hors de la plage réglée, pas d'eau de rinçage, température de saccharification inhabituelle. L'alerte sur une eau d'infusion au-delà de 100 °C n'est pas faite.

La comparaison avec le concepteur d'empâtage de Brewtarget, à 0,5 °C et 0,2 L près, reste à faire : elle attend les chiffres de référence (ticket n° 68).

## Fonction 3 : eau de brassage

L'assistant d'eau calcule seul ce qu'il faut ajouter à l'eau pour qu'elle convienne au style de la recette, sur le modèle de monEauDeBrassage.fr (3 décembre 2026). L'écran donne d'abord la réponse : les grammes de chaque sel et les millilitres d'acide, pour l'eau d'empâtage et pour l'eau de rinçage, et le pH d'empâtage attendu. Suivent trois étapes numérotées : votre eau, ce que demande le style, vérifier l'eau obtenue. Vos produits se cochent une fois, dans les Réglages. « Ajuster à la main » fige les quantités et montre les − / + ; « Revenir au calcul automatique » les recalcule.

- Eau de départ : l'analyse saisie (calcium, magnésium, sodium, sulfates, chlorures, bicarbonates, en mg/L), ou, en option, l'eau de la commune sur Hub'eau, le service public de données sur l'eau potable : on choisit son réseau, et l'eau reprend, pour chaque ion, le dernier résultat ou la moyenne des prélèvements des deux dernières années. Sans réseau, saisie à la main. Votre eau se règle une fois, dans les Réglages ; sans elle, l'onglet Eau dit où la choisir : il n'y a ni eau ni matériel d'exemple (3 décembre 2026).
- Ce que demande le style : les tableaux 18 et 19 de « Water » (Palmer et Kaminski, 2013). Seize rangées croisent la fermentation (lager ou ale), la force (densité initiale en points : légère de 30 à 45, moyenne de 45 à 65, forte au-delà), la couleur (pâle sous 9 SRM, ambrée de 9 à 18, foncée au-delà) et, pour les ales moyennes et pâles, l'amertume. Chacune donne des plages de calcium, d'alcalinité, de sulfates et de chlorures, l'alcalinité résiduelle et s'il faut acidifier. Les styles que le livre nomme sont rangés comme lui. Les styles que le livre ne nomme pas sont rangés d'après le milieu des plages du style ; ceux qu'il range dans deux rangées (une claire, une foncée), d'après la couleur de la recette. L'onglet Eau dit pourquoi le style reçoit ce profil, et, pour un style rangé dans deux rangées, que le profil suit la couleur de la recette. La NEIPA, que le livre ignore, garde le rapport 1:2 de Brewfather. Les auteurs donnent ces plages comme un point de départ à essayer, pas comme une règle. Un curseur, de plus malté à plus amer, change le rapport sulfates / chlorures, et « Revenir à la recommandation » le remet ; il ne se règle que dans l'éditeur, la fiche montre le goût choisi et dit où le changer. Un graphique en étoile montre la plage, votre eau et l'eau traitée ; le tableau marque chaque ion dans la plage, à la limite (à moins de 10 %) ou hors plage, et dit pourquoi quand l'eau de départ ne permet pas mieux. Les bicarbonates ne se visent pas : l'acide les règle pour tenir le pH, qui juge à leur place
- Sels, séparément pour l'empâtage et pour le rinçage : gypse, chlorure de calcium, sel d'Epsom, sel de table, bicarbonate de soude, craie. Un interrupteur par sel et par acide dit si on l'a : ce réglage est gardé une fois pour toutes, et l'assistant ne propose que les produits cochés. Comme monEauDeBrassage, le calcul vise le bas des plages, avec au moins 50 mg/L de sulfates et de chlorures, le minimum qui se goûte d'après les auteurs : c'est le moins de sels possible. Il respecte la plage de calcium de la rangée et les plafonds du livre : magnésium 30, sodium 100, sulfates 500, chlorures 200 mg/L ; sortir d'une plage lui coûte 25 fois plus que s'écarter de la cible. Une eau déjà trop riche pour le style (du calcium au-delà de 75 pour un stout, par exemple) ne peut pas y entrer sans dilution : l'écran le dit. Le calcul se refait seul dès que la recette, l'eau, le curseur, les produits ou le calcium minimum changent ; une recette en production garde les quantités enregistrées. Quand les sels écrits dans une recette ne sont plus ceux que l'appli proposerait aujourd'hui, quelle que soit leur origine, la fiche le dit et montre la proposition du jour, sauf un écart invisible à l'arrondi affiché ; l'éditeur, qui les recalcule, le dit aussi, avec les sels d'avant, jusqu'à l'enregistrement ; une recette en production passe par une nouvelle version (ticket #52)
- Arrondi des sels (15 décembre 2026, ticket #105) : les grammes à peser s'arrondissent au dixième de gramme sous 100 L d'eau, au gramme à partir de 100 L. Quand l'arrondi le plus proche fait passer un ion sous le bas de sa plage, un seul sel monte d'un cran (0,1 g, ou 1 g) : un sel que la proposition contient déjà, qui apporte cet ion et ne fait sortir aucun ion du haut de sa plage, lue au sens strict ; entre plusieurs, celui qui change le moins les autres ions. Sans sel qui convienne, l'arrondi au plus proche reste, et l'ion reste juste sous sa plage. La correction n'ajoute jamais un produit et ne crée jamais de dépassement.
- Calcium minimum (Réglages › Produits pour l'eau, 4 décembre 2026) : le calcul des sels monte le calcium jusqu'à ce minimum, 50 mg/L par défaut, réglable entre 50 et 150. À 50, le bas des plages du livre, rien ne change : le calcul tient déjà le calcium dans la plage de la rangée. Au-delà, sulfates et chlorures sont visés plus haut, ensemble, jusqu'à ce que le calcium y soit : aucun sel n'apporte du calcium seul, et le curseur reste le seul maître du goût. Seuls les produits cochés servent, et les plafonds du livre tiennent ; une eau déjà au-dessus du minimum ne reçoit rien de plus. Le même minimum vaut pour toutes les bières, lagers comprises, et pour l'eau de rinçage. Quand il fait sortir le calcium, les sulfates ou les chlorures de la plage du style, l'onglet Eau le dit ; il dit aussi quand les produits cochés n'y mènent pas, et pourquoi : aucun sel de calcium coché, ou plafonds du livre atteints. Les sources (Palmer, Brewfather, Bru'n Water, beoir.org) conseillent de 50 à 100 mg/L et plus selon ce qu'on cherche, sans essais comparés : voir le ticket #18
- Acide lactique ou phosphorique, à la concentration écrite sur le bidon : elle se règle (80 % et 75 % par défaut), et la force de l'acide en découle (4 décembre 2026). La quantité proposée vise le pH d'empâtage choisi, entre 4,8 et 6,0 (4 décembre 2026) ; 5,2 à 5,6 reste la plage du point d'attention ; pour le rinçage, elle neutralise 85 % de l'alcalinité.
- Dans le fichier : l'eau en `water_additions`, les sels et l'acide en `miscellaneous_additions` de type traitement de l'eau, l'acide sous son nom et sa concentration (« Acide lactique 80 % »), le pH visé en `start_ph` du premier palier. Un acide déjà écrit dans une recette garde la concentration que son nom annonce.

pH estimé (modèle simplifié de Troester) : pH à l'eau distillée de chaque malt selon sa catégorie et sa couleur, pondéré par sa masse, déplacé par l'alcalinité résiduelle RA de l'eau (mEq/L), le rapport eau / grain r (L/kg) et l'acide A (mEq), avec un pouvoir tampon de 35 mEq par kg et par unité de pH. À contrôler contre des mesures avant la version 1.

```math
pH = pH_{DI} + \frac{RA \times r}{35} - \frac{A}{35 \times m_{grain}}
```

Source choisie le 3 décembre 2026, après comparaison avec Brewfather (plages pour quelques familles seulement), la grille couleur × goût de Palmer (sans plages), Captain Brew (valeurs fixes, sans source) et monEauDeBrassage (plages par style, source non publiée). Rangées des styles d'exemple, en mg/L (alcalinité en CaCO₃) :

| Rangée | Styles | Calcium | Alcalinité | Sulfates | Chlorures | Acidifier |
| --- | --- | --- | --- | --- | --- | --- |
| Ale moyenne, pâle, amère | American Pale Ale, IPA, Double IPA, Saison | 50 à 150 | 40 à 120 | 100 à 400 | 0 à 100 | peut-être |
| Ale moyenne, pâle, douce | Weissbier, Blonde Ale | 50 à 100 | 0 à 80 | 0 à 50 | 0 à 100 | oui |
| Ale moyenne, foncée | Oatmeal Stout | 50 à 75 | 80 à 160 | 50 à 150 | 50 à 150 | non |
| Ale forte, pâle | Hazy IPA (par la règle) | 50 à 100 | 0 à 40 | 50 à 100 | 50 à 100 | peut-être |
| Lager légère, pâle | Munich Helles | 50 | 0 à 40 | 0 à 50 | 50 à 100 | oui |
| Lager moyenne, pâle | German Pils | 50 à 75 | 0 à 40 | 50 à 150 | 50 à 100 | oui |

## Classement des recettes

Une recette a quatre statuts, chacun son sous-dossier de `recettes/` : changer de statut déplace le fichier (3 décembre 2026). BeerJSON n'a pas de champ de statut, le dossier le porte et le fichier reste valide au schéma.

| Statut | Dossier | Ce qu'on peut faire |
| --- | --- | --- |
| Brouillon | `brouillons/` | Modifier librement ; passer en test |
| En test | `essais/` | Modifier ; passer en production, ou revenir en brouillon |
| En production | `production/` | Figée : la modifier crée la version suivante, en test ; archiver |
| Archivée | `archives/` | Lecture seule ; reprendre dans une nouvelle version |

- Version : son numéro termine le nom du fichier (`-v2`). Quand une version passe en production, celle qui y était part dans les archives.
- Passage en production : il rappelle les points « à corriger » restants sans les bloquer ; la mise à l'échelle prévue à ce moment est abandonnée : tout se brasse sur un seul matériel, sans pilote, et la production garde les quantités de l'essai. « Mettre à l'échelle » reste une action à part, une copie à un autre volume (3 décembre 2026).
- Supprimer : une version à la fois, vers la corbeille du Nextcloud ; une recette en production s'archive d'abord (3 décembre 2026).

Sans Nextcloud, l'arborescence `recettes/` vit sur l'appareil, et la fiche de chaque recette télécharge son fichier .beerjson, pour l'essayer dans le logiciel de brassage (3 décembre 2026). Les six recettes d'exemple y sont rangées comme dans le prototype : un brouillon, deux essais, deux recettes en production, une archive. À la première connexion au Nextcloud, celles qu'on n'a jamais touchées quittent l'appareil.

## Alertes

Chaque recette est vérifiée à chaque modification ; une alerte n'empêche jamais d'enregistrer ni de passer en production (3 décembre 2026).

| Niveau | Badge | Exemples |
| --- | --- | --- |
| À corriger | rouge | Cuve d'empâtage ou chaudière qui déborde ; malt à plus d'une fois et demie son taux conseillé ; recette sans fermentescible ou sans levure |
| À vérifier | orange | Malt au-delà de son taux conseillé ; plus de 10 % de malts torréfiés, de 15 % de crystal, de 30 % d'avoine, blé et seigle ; pH d'empâtage hors de 5,2 à 5,6 ; Pilsner et moins de 60 min d'ébullition ; houblonnage à cru au-delà de 15 g/L ; alcool ou température hors de la plage de la levure |
| Hors style | neutre | DI, DF, alcool, amertume ou couleur hors des plages du style : un simple signalement, rien à vérifier |

- Seuils par défaut, les mêmes pour tous les styles, réglables dans Réglages › Alertes ; chaque règle se désactive.
- Le taux conseillé d'un malt (`max_in_batch`) et la tolérance d'une levure (`alcohol_tolerance`) sont des champs BeerJSON officiels ; le catalogue de Brewtarget les remplit en grande partie.
- Dix-sept règles. Où on les voit : de petits signes sur la carte de la liste, le détail sur la fiche, en direct dans l'éditeur, et dans l'aperçu d'un ingrédient avant son ajout.

## Architecture

L'appli est une page web dans une coquille native. Tout le métier vit dans la page ; la coquille lui prête ce qu'une page ne peut pas faire seule : joindre le Nextcloud, garder un mot de passe, enregistrer un fichier sur Android.

- Les écrans affichent, sans calculer : ce qu'ils montrent d'une recette se prépare à part, sans écran ni réseau, et se teste là.
- Les calculs viennent du moteur de Werb (`calc`, `adapters`, `validate`), déjà testé. Le contrôle contre des recettes de référence sorties de Brewtarget reste à faire (ticket n° 68).
- La page ne parle jamais au réseau. Toute requête passe par une passerelle de la coquille, qui ne joint que le Nextcloud configuré (et Hub'eau, pour l'eau de la commune) et ne touche qu'aux fichiers de Densitron.
- L'appareil garde une copie des recettes, pour travailler hors ligne ; la synchronisation, écrite à neuf autour de l'ETag, la met d'accord avec le Nextcloud.
- Sur l'ordinateur, l'appli sert aussi la page à un onglet du navigateur, par un relais local.

Le schéma des couches, le chemin d'une recette et ce que chaque passerelle refuse sont dans [architecture.md](architecture.md).

## Sécurité et authentification

L'appli ne connaît jamais le mot de passe principal Nextcloud : elle obtient un mot de passe d'application, révocable, et le garde dans le coffre de secrets du système.

- Connexion par le « Login Flow v2 » de Nextcloud : l'appli ouvre le navigateur, l'utilisateur se connecte (double authentification comprise), Nextcloud renvoie un mot de passe d'application.
- C'est la seule façon de se connecter : la saisie à la main d'un mot de passe d'application, gardée d'abord en secours, est retirée (30 décembre 2026, ticket n° 115).
- Se déconnecter retire le mot de passe d'application du Nextcloud, au mieux : sans réseau, il y reste, et l'utilisateur peut le retirer dans Nextcloud → Paramètres personnels → Sécurité (30 décembre 2026).
- Une connexion en cours (page, adresse de sondage, jeton, heure limite de vingt minutes) dort dans le coffre du système : l'appli fermée pendant que le navigateur est ouvert reprend son attente au lancement. Elle s'efface dès qu'elle aboutit, qu'on y renonce ou qu'elle expire ; sans coffre, rien n'est gardé (30 décembre 2026).
- Stockage du secret : Keystore sur Android (un petit module Kotlin à nous), Secret Service sur Linux. Sans Secret Service, le mot de passe reste en mémoire et la connexion est à refaire à chaque lancement, par le navigateur. Le Trousseau de macOS et le Gestionnaire d'identification de Windows sont prévus dans le code, sans que l'appli y soit construite ; rien pour iOS.
- HTTPS obligatoire. HTTP accepté seulement après confirmation explicite, pour un serveur sur le réseau local. Un certificat auto-signé est accepté si l'utilisateur valide son empreinte, ensuite mémorisée. Ces deux cas sont reportés (3 décembre 2026) : le Nextcloud utilisé a un vrai certificat, et la passerelle n'accepte d'ici là que le HTTPS vérifié par les autorités de Mozilla.
- Aucune télémétrie. L'appli ne parle qu'au Nextcloud configuré et, en option, à Hub'eau pour l'eau de la commune : seul le nom de la commune part, puis le code du réseau choisi (3 décembre 2026).
- Le cache local reste dans l'espace privé de l'appli, non chiffré (des recettes de bière ne sont pas des données sensibles). Déconnexion = cache et secret effacés.
- La passerelle vers le Nextcloud est étroite : le seul serveur configuré, six méthodes WebDAV, quelques en-têtes, et les seuls fichiers de Densitron (recettes, matériel, réglages) ; elle ne lit ni ne touche le reste du compte (4 décembre 2026). Une réponse de plus de 16 Mio est refusée.
- Le mot de passe d'application ne passe jamais par la page : le Login Flow le remet à la passerelle.
- Le relais local de l'ordinateur n'écoute que l'ordinateur lui-même, n'accepte que son propre nom d'hôte et sa propre origine, et demande un jeton pour toute commande ; il ne lit le corps d'une requête qu'après l'avoir acceptée (4 décembre 2026). Sur un ordinateur partagé, ce jeton reste lisible par les autres comptes au lancement : mis de côté (voir « Décisions »).
- La page ne charge rien hors d'elle-même et n'exécute aucun code fabriqué à la volée (politique de sécurité du contenu).

## Licences et réutilisation de code

Choix retenu : **AGPL-3.0-or-later**. Le code de Werb, sous MIT, peut entrer dans un projet AGPL à condition de garder sa mention de copyright et le texte de sa licence.

| Ce qu'on reprend | Contrainte |
| --- | --- |
| Le moteur de Werb (MIT, © 2026 Nicolas Dreno) | Garder sa mention de copyright et le texte MIT dans le dépôt ; les deux sont aussi dans l'appli (À propos) |
| Des idées, des écrans, des formules publiées (Tinseth, Morey, Palmer) | Aucune : seul le code est protégé |
| Les noms, numéros et chiffres des styles du BJCP (lignes directrices de 2021) | Le BJCP demande, dans l'appli elle-même, son copyright et l'adresse de la version à jour (c'est fait, dans À propos), et une permission à lui demander (pas encore fait) |
| La base d'ingrédients de Brewtarget (GPL v3), dont une part vient de beer-analytics.com (CC BY-SA 4.0) : reprise, pour le catalogue complet | Compatible avec l'AGPL v3 ; sources et licences citées dans le `README.md` |
| Du code de Brewtarget ou de Joliebulle 3 (GPL v3) | Compatible avec l'AGPL v3 ; rien n'en est repris |
| Les schémas officiels BeerJSON (MIT) et la police Schibsted Grotesk (OFL) | Garder le texte de leur licence dans le dépôt ; leur mention est aussi dans l'appli (À propos) |

La licence MIT n'est plus possible : le catalogue de Brewtarget, sous GPL v3, est repris. Ce tableau est un repère, pas un avis juridique. Ce qu'il faut faire pour publier l'appli en respectant ces licences reste à écrire (voir « Encore ouverts »).

## Décisions

Les choix faits du 2 au 4 décembre 2026 sont dans le tableau ci-dessous ; trois points restent ouverts, listés à sa suite.

| Décision | Choix |
| --- | --- |
| Forme du projet | Dépôt neuf ; de Werb, seul le moteur de calcul est repris |
| Licence | AGPL-3.0-or-later ; la mention MIT de Werb est conservée pour le code repris |
| Appareils prioritaires | Android et Linux ; iOS, Windows et macOS ensuite |
| Nom | Densitron, dépôt auborddulit/densitron, public depuis le 4 décembre 2026 |
| Identité | Sous-titre « générateur de BeerJSON » (3 décembre 2026). Logo Whirlpool, tourbillon de bulles ; taupe, un gris chaud : #CBB8A7 sur fond sombre, #6B5A4C sur fond clair. Il remplace le bleu Ciel (3 décembre 2026). La couleur d'accent de l'interface se règle depuis l'étape 7 ; le logo reste taupe. |
| Disposition sur ordinateur | Dès 900 px de large, la liste des recettes reste à gauche sur tous les écrans (liste, fiche, éditeur, choix d'un ingrédient), dans une colonne de 460 px : assez large pour que les chiffres d'une carte (°P, %, IBU, EBC) tiennent sur une ligne à côté de ses badges ; l'écran ouvert prend toute la largeur restante. Ouvrir une autre recette pendant l'édition demande d'abord si on abandonne les modifications (3 décembre 2026). |
| Schéma dans l'appli | Validateur BeerJSON compilé d'avance (npm run validateur), sans code fabriqué à la volée ; un fichier qui ne passe pas le schéma n'est pas enregistré (3 décembre 2026) |
| Fichiers avant le Nextcloud | Arborescence recettes/ sur l'appareil, fichier téléchargeable depuis la fiche ; mise à l'échelle au passage en production reportée à l'étape 7 (3 décembre 2026) |
| Réseau dans l'appli | La page ne parle pas au Nextcloud (CORS) : quelques commandes Rust propres à Densitron, sur la bibliothèque reqwest, font les requêtes WebDAV, vers le seul serveur configuré. Elles seules savent retenir l'empreinte d'un certificat auto-signé ; l'extension HTTP de Tauri est écartée (3 décembre 2026) |
| Étape 6 en deux demandes | 6a : synchronisation WebDAV (liste, envoi, conflits, hors ligne) avec un mot de passe d'application saisi à la main. 6b : Login Flow v2, coffre du système (Keystore d'Android compris, vérifié sur le téléphone par l'administrateur), certificats auto-signés (reportés depuis, voir plus bas). L'étape 6 attend la fusion de l'étape 5 (3 décembre 2026) |
| Mot de passe en 6a | Saisi à la main et gardé en mémoire seulement, dans la passerelle : rien ne s'écrit, l'appli le redemande à chaque lancement jusqu'au coffre du système (6b) (3 décembre 2026) |
| Première connexion | Seules les recettes créées ou modifiées sur l'appareil partent sur le Nextcloud ; les exemples jamais touchés quittent l'appareil. Dossier proposé : Brassage, modifiable à la connexion (3 décembre 2026) |
| Conflit | La version de l'appareil va à côté, en « nom (conflit téléphone AAAA-MM-JJ).beerjson » ; l'écran « Deux versions » du prototype montre la date de chaque version et propose de garder celle du Nextcloud, celle de l'appareil, ou les deux ; la version écartée part dans la corbeille de Nextcloud. Garder celle de l'appareil : la version du Nextcloud part d'abord à la corbeille (DELETE avec `If-Match` ; changée ou partie de sa place entre-temps, ou sans ETag connu, rien ne bouge et l'appli demande de synchroniser ; une panne de réseau pendant la suppression marque la recette « à envoyer »), puis la copie prend sa place par déplacement (MOVE, `Overwrite: F`) ; arrêtée au milieu, l'opération ne perd rien : la recette retourne sur le Nextcloud à côté de la copie, et le conflit se représente. Tant qu'un conflit attend, sa recette ne quitte pas l'appareil (4 décembre 2026, ticket n° 48). Une copie laissée par un autre appareil se règle de la même façon (3 décembre 2026) |
| Nom des fichiers | Le fichier suit le nom de la recette, sans caractères au hasard ; renommer renomme toute la famille de versions ; le logiciel de brassage n'en dépend pas, il importe sous un nom libre (3 décembre 2026) |
| Connexion en 6b | « Se connecter avec Nextcloud » : le Login Flow v2 ouvre la page de connexion de Nextcloud dans le navigateur du système, et le mot de passe d'application va droit dans la passerelle, sans passer par la page ; la saisie à la main reste en secours (remplacé le 30 décembre 2026, ligne suivante). La passerelle refuse une page de connexion ou une réponse venue d'un autre serveur (3 décembre 2026) |
| Connexion alignée sur Indiana Notes | Le Login Flow v2 est la seule façon de se connecter : la saisie à la main est retirée. Se déconnecter retire le mot de passe d'application du Nextcloud. La connexion en cours dort dans le coffre et reprend au lancement (30 décembre 2026, ticket n° 115) |
| Coffre sur Android | Un petit module Kotlin à nous : le mot de passe chiffré (AES-GCM) par une clé du Keystore, qui ne quitte pas le téléphone ; sur ordinateur, la bibliothèque keyring (Secret Service sur Linux) (3 décembre 2026) |
| Sans coffre | Sur un Linux sans Secret Service, le mot de passe reste en mémoire et la connexion est à refaire à chaque lancement ; l'écran Nextcloud le dit (3 décembre 2026) |
| Certificats auto-signés et HTTP local | Reportés : le Nextcloud utilisé a un vrai certificat. Écart assumé avec la section Sécurité, à reprendre si un autre serveur le demande (3 décembre 2026) |
| Mise à l'échelle au passage en production | Abandonnée : tout se brasse sur un seul matériel, sans pilote ; la production garde les quantités de l'essai. « Mettre à l'échelle » reste une action à part : une copie à un autre volume, au même rendement (3 décembre 2026) |
| Réglages | Sur le Nextcloud, dans reglages-densitron.json à côté de recettes/, partagés par tous les appareils et fusionnés réglage par réglage ; jamais dans un fichier recette. La couleur d'accent reste propre à chaque appareil (3 décembre 2026) |
| Couleur d'accent | Six teintes à nous, lisibles en clair et en sombre (contraste vérifié par un essai) : taupe par défaut, houblon, brique, prune, lie-de-vin, ardoise ; ni ambre ni bleu ; le logo garde le taupe (3 décembre 2026) |
| Catalogue complet | Celui de Brewtarget, après les ingrédients courants : noms commerciaux d'origine, type et chiffres en français, descriptions non reprises (3 décembre 2026) |
| Hub'eau | Les réseaux de la commune s'affichent avec l'année de leur dernière analyse, et l'utilisateur choisit le sien ; les prélèvements des deux dernières années s'affichent, et l'eau reprend, pour chaque ion, le dernier résultat ou la moyenne ; sans bicarbonates mesurés, le TAC les donne (3 décembre 2026). Selon les conditions d'utilisation de Hub'eau, relues le 4 décembre 2026 : l'appli cite l'auteur des données (le ministère chargé de la Santé, sous Licence Ouverte) et ne demande qu'une période, trois ans au plus avant la dernière année connue du réseau ; la compression des réponses n'est pas demandée, pour ne pas ajouter de bibliothèques |
| Supprimer une recette | Une version à la fois, vers la corbeille de Nextcloud (30 jours) ; une recette en production s'archive d'abord ; modifiée ailleurs entre-temps, elle revient au lieu d'être jetée (3 décembre 2026) |
| Fin du plan | L'étape 7 et le relais local en deux demandes de fusion, construites d'affilée ; l'administrateur teste tout à la fin (3 décembre 2026) |
| Forme du relais local | Dans l'appli de bureau : elle sert aussi l'onglet du navigateur (« Ouvrir dans le navigateur »), avec la même connexion et le même coffre ; l'appli doit rester ouverte (3 décembre 2026) |
| Unités | Densités en °P ; couleur en EBC ou SRM ; pas d'unités US |
| Police | Schibsted Grotesk, embarquée dans l'appli |
| Couleur de la bière | Pastille à côté de la valeur EBC dans la liste, nuancier sur la fiche |
| Matériel | Objet `equipment` de BeerJSON, une entrée par cuve, dans `Brassage/materiel/` |
| Dossier par défaut | `Brassage`, proposé au départ de la navigation dans le Nextcloud |
| Hopstand | Étape de l'ébullition à sa température, à laquelle le houblon renvoie par `step` ; jamais `add_to_whirlpool` |
| Validation dans l'appli | ajv produit son code de validation à la construction (mode autonome) : rien n'est fabriqué à la volée, la règle de sécurité reste stricte |
| Catalogue d'ingrédients | Repris de Brewtarget (GPL v3), source citée |
| Eau | Module complet sur le modèle de monEauDeBrassage : eau de départ (Hub'eau en option, ou analyse saisie), curseur d'équilibre sulfates / chlorures, produits cochés, sels d'empâtage et de rinçage, acide, pH estimé |
| Classement | Quatre statuts, un sous-dossier chacun ; production figée, versions |
| Alertes | Seuils par défaut, les mêmes pour tous les styles, aucun blocage ; hors style = simple signalement |
| Volumes réels de la salle | Saisis dans l'appli, jamais dans le dépôt |
| Sur l'ordinateur | Densitron dans un onglet du navigateur, à côté des autres outils, par un petit relais local (localhost) qui sert l'interface et transmet le WebDAV à ce seul Nextcloud : le Nextcloud ne se règle pas pour accepter une page venue d'ailleurs (CORS) ; rien à héberger, le mot de passe d'application ne quitte pas l'ordinateur. Après l'étape 6 |
| Recettes avant le Nextcloud | Gardées sur l'appareil (stockage local), en BeerJSON, jusqu'aux fichiers sur le Nextcloud |
| Ingrédients en attendant le catalogue | Petit catalogue intégré, repris du prototype, et saisie libre d'un ingrédient ; les 17 règles d'alerte du prototype, seuils fixes jusqu'aux réglages |
| Produits pour l'eau par défaut | Gypse, chlorure de calcium, sel d'Epsom, sel de table, bicarbonate, acide lactique : sur une eau déjà riche en calcium, Epsom et sel montent sulfates et chlorures sans en ajouter |
| Traitement de l'eau dans le fichier | En BeerJSON standard : sels et acide en « water agent » (ceux du rinçage renvoient à une étape « sparge » nommée Rinçage), eau de départ en water\_additions, pH visé en start\_ph du premier palier ; le logiciel de brassage les reçoit comme des ingrédients ; un sel de l'eau de rinçage y arrive au moment « rinçage » (décidé le 3 décembre 2026) |
| Réglages propres à Densitron | Traitement automatique ou à la main, rapport sulfates / chlorures visé : gardés à côté de la recette, jamais dans son fichier |
| Empâtage dans l'éditeur | Paliers seulement, sans courbe des températures ; un palier monté par infusion reçoit l'eau bouillante de la formule de Palmer, prise sur le rinçage |
| Sur l'ordinateur, au lancement | Un onglet du navigateur par défaut, une fenêtre au choix (Réglages › « Sur l'ordinateur ») ; une icône dans la barre du système ; une seule appli à la fois, la relancer rouvre un onglet (3 décembre 2026) |
| Connexion commune | Sur l'ordinateur, la fenêtre et l'onglet suivent la même connexion : un dossier changé d'un côté est repris de l'autre ; une déconnexion faite ailleurs n'efface rien, un autre compte ne s'adopte pas en silence (4 décembre 2026) |
| Dossier de Densitron | Choisi en naviguant dans le Nextcloud, dès la connexion ; en changer déplace tout, après avoir tout envoyé ; une destination qui contient déjà des fichiers Densitron ne reçoit rien, elle s'adopte telle quelle ; une panne au milieu remet en place ce qui avait bougé (3 décembre 2026) |
| Ni matériel ni eau d'exemple | Sans votre matériel, les volumes ne se calculent pas ; sans votre eau, l'onglet Eau dit où la choisir (3 décembre 2026) |
| Calcium minimum | Un réglage, dans Réglages › Produits pour l'eau : 50 mg/L par défaut (rien ne change), de 50 à 150 ; le calcul des sels monte le calcium jusque-là au rapport sulfates / chlorures du goût choisi, avec les seuls produits cochés, à l'empâtage comme au rinçage, pour toutes les bières ; l'onglet Eau signale ce qui sort alors de la plage du style (4 décembre 2026, ticket #18) |
| Onglet Eau | La roue des minéraux dans l'onglet Eau, jamais dans les Réglages ; le curseur malté ↔ amer dans l'éditeur seulement, la fiche montre le goût choisi (4 décembre 2026, après essai : réglable dans la fiche, il changeait le profil d'eau sans qu'on soit entré dans la modification ; il y était depuis le 3 décembre) ; des sels écrits dans la recette se disent comme tels, avec la proposition calculée pour votre eau ; un ion déjà trop haut se signale ; le « profil visé » d'un fichier partagé n'est jamais une eau de départ (3 décembre 2026) |
| Éditeur, onglet Recette | « Général » se replie en une ligne qui résume la recette (« Oatmeal Stout · 16B · 20 L · 70 % · 60 min ») ; un appui l'ouvre ; il est replié à chaque ouverture de l'éditeur, sauf pour une recette nouvelle ou sans nom, sur téléphone comme sur ordinateur. Les malts et les houblons n'ont plus de cadre intérieur : chaque ligne va d'un bord à l'autre de sa partie, avec le nom, un petit texte, la quantité (toujours modifiable sur la ligne) et une croix qui retire. Un « ▾ » termine le petit texte quand la ligne peut s'ouvrir (« 120 EBC · 6 % · Empâté ▾ », « Ébullition, 60 min · 22 IBU ▾ ») : un appui sur le nom ouvre le genre et le moment d'un fermentescible, les acides alpha et le moment d'un houblon. La ligne d'un fermentescible s'ouvre donc toujours, même celle d'un malt de base (« 6 EBC · 75 % · Empâté ▾ ») : elle montre son genre (grain, flocons et autres, sucre, extrait liquide, extrait sec, miel, fruit, jus) et permet de le changer, ce qui lui donne le moment habituel de ce genre (4 décembre 2026, ticket n° 39). Retirer ne demande pas de confirmation : l'annonce « Maris Otter Pale retiré » porte un bouton « Annuler » tant qu'elle est affichée, qui remet l'ingrédient à sa place avec sa quantité et son moment. Ce dessin remplace celui du 3 décembre pour les houblons, où « Retirer » était dans la ligne ouverte (4 décembre 2026, sur maquette). Les divers le prennent aussi : leur petit texte dit leur moment, puis leur genre (« Ébullition, 15 min · clarifiant ▾ »), « Sans moment » quand ils n'en ont pas ; un appui sur le nom ouvre le moment, ou « Donner un moment » ; même retrait, avec « Annuler » (4 décembre 2026, sur maquette, ticket n° 32) |
| Genre d'un fermentescible | Il se voit et se change dans la ligne ouverte de l'éditeur ; la saisie à la main le demande, « grain » par défaut ; l'import le lit avec tolérance et signale celui qu'il ne reconnaît pas. Seuls les grains et les « flocons et autres » passent par l'empâtage et son rendement : un sucre ne compte ni dans l'eau d'empâtage ni dans le rendement de la cuve. Un sucre s'ajoute 15 minutes avant la fin de l'ébullition, partout : choisi dans le catalogue (au lieu de 10), saisi à la main, importé sans moment ou sorti de l'empâtage, ramené à « Ébullition » dans la liste des moments (les autres ingrédients y gardent 10). Les recettes déjà enregistrées ne changent pas (4 décembre 2026, tickets n° 39 et 82). La saisie à la main propose une couleur et un rendement de départ selon le genre : grain 10 EBC et 78 %, flocons et autres 2 et 70, sucre 0 et 100, extrait liquide 10 et 78, extrait sec 15 et 95, miel 4 et 76, fruit et jus 10 et 10 ; changer de genre les remplace tant qu'on ne les a pas modifiés soi-même, et tout reste modifiable (4 décembre 2026, ticket n° 82) |
| Thème | Système, Clair ou Sombre, choisi sur chaque appareil (3 décembre 2026). Sur Android, les icônes de la barre d'état et de la barre de navigation suivent le thème affiché : foncées sur clair, claires sur sombre ; avec « Système », elles suivent le téléphone, même s'il change pendant que l'appli est ouverte (4 décembre 2026) |
| Téléchargement sur Android | Le fichier s'enregistre dans Téléchargements/Densitron : la page ne peut pas le télécharger elle-même (3 décembre 2026) |
| Taille du texte | 13 px au minimum, roue des minéraux comprise ; sur Android, la taille du texte du téléphone s'applique (3 et 4 décembre 2026) |
| Passerelle confinée | Elle ne lit, n'écrit, ne jette et ne déplace que les fichiers de Densitron, reconnus à leur forme ; naviguer et créer un dossier restent permis partout (4 décembre 2026) |
| Garde-fous de synchronisation | Rien ne quitte l'appareil en masse sans qu'on le demande ; sans ETag connu, rien ne part par-dessus ; un stockage plein se dit (4 décembre 2026) |
| Bornes du relais | La tête d'une requête est bornée, le corps ne se lit qu'après le jeton ; une réponse du Nextcloud ne dépasse pas 16 Mio (4 décembre 2026) |
| Concentration des acides | Réglable, en % comme sur le bidon ; 80 % (lactique) et 75 % (phosphorique) par défaut, avec la force qui leur correspond : 10,5 et 12,1 mEq/mL, au lieu de 11,8 et 11,4 (4 décembre 2026) |
| Couleur en Lovibond dans le moteur | Corrigée : la conversion suit 1,3546 × °L − 0,76 et ne descend plus sous 0 ; modification du moteur notée, et proposée à Werb (4 décembre 2026) |
| Couleur des malts dans Morey et Daniels | Le moteur convertit la couleur de chaque malt en Lovibond avant le calcul, par l'inverse de la conversion ci-dessus : °L = (SRM + 0,76) ÷ 1,3546 ; un sucre sans couleur reste à 0. Werb y met le SRM tel quel, ce qui fonce les bières foncées d'environ un cinquième : l'Oatmeal Stout d'exemple sort à 68 EBC au lieu de 82, dans son style. Les fichiers ne changent pas, la couleur se recalcule à l'affichage. Modification du moteur notée ; la proposer à Werb se décide au cas par cas ; à revoir si le logiciel de brassage calcule comme Werb (4 décembre 2026) |
| Vérifications automatiques | Sur chaque demande de fusion : essais, types, construction, relecture automatique du Rust sans aucun avertissement ; chaque lundi, recherche des failles connues dans les bibliothèques (4 décembre 2026) |
| Moteur et Werb | Densitron ne reprend plus les versions de Werb : le moteur évolue de son côté, sous licence MIT, avec le nom de Werb dans le code et dans « À propos ». `moteur/LISEZMOI.md` nomme la version de départ (0.6.0) et note chaque modification ; modifier le moteur demande l'accord de l'administrateur, dans le ticket. Proposer une correction à Werb se fait au cas par cas, sans obligation, et aucun ticket n'en dépend (4 décembre 2026) |
| Cahier des charges | Ce fichier, dans le dépôt, fait foi ; le document d'origine devient une archive (4 décembre 2026) |
| Dépôt public | Le code est publié sans attendre la réponse du BJCP : il ne contient de ses lignes directrices que les noms, numéros et chiffres de dix styles, avec son copyright. Le dépôt public repart d'un seul commit ; l'historique d'avant reste dans une archive privée. Une contribution se publie sous la licence du fichier qu'elle touche (4 décembre 2026) |
| À propos | Réglages › À propos : la version, la licence et l'absence de garantie, ce que l'appli reprend (auteur et licence de chacun), les bibliothèques de l'appli, les sources (BJCP, « Water », Hub'eau, formules) et le texte des licences AGPL, MIT, GPL v3 et OFL. Densitron y signe « Les contributeurs de Densitron », sans nom de personne ; les auteurs de ce qui est repris et des sources y sont nommés ; l'adresse du code, depuis que le dépôt est public ; aucun lien, les adresses s'écrivent en clair (4 décembre 2026) |
| Mentions des bibliothèques Rust | Dans l'appli, Réglages › À propos : une ligne repliée, « Bibliothèques de la coquille », nomme toutes les bibliothèques de `src-tauri/Cargo.lock` (plus de cinq cents), regroupées par licence, chacune avec ses auteurs, et le texte de chaque licence une seule fois. La liste se fabrique avec `cargo-about` (version figée, outil de fabrication : il n'entre pas dans l'appli) par `npm run mentions`, se range dans le dépôt, et un essai vérifie qu'elle suit `Cargo.lock` ; la construction sur GitHub ne change pas. Les licences admises, relues comme compatibles avec l'AGPL, sont dans `src-tauri/about.toml` : MIT, Apache-2.0, BSD-3-Clause, ISC, Zlib, Unicode-3.0, MPL-2.0, CDLA-Permissive-2.0 ; une autre arrête la fabrication. MPL-2.0 et Unicode-3.0 sont confirmées : la MPL-2.0 nomme l'AGPL v3 parmi ses licences secondaires, et aucun fichier des cinq bibliothèques ne s'y refuse ; elle demande de dire où trouver le code source, et l'écran dit qu'il est sur crates.io. Les bibliothèques que `Cargo.lock` nomme sans qu'aucune plateforme les compile (43) restent dans la liste : elle suit `Cargo.lock` ligne à ligne, pour tous les systèmes à la fois, et l'écran le dit (4 décembre 2026) |
| Mis de côté | Le jeton du relais (un seul compte sur l'ordinateur), le plafond du stockage local (vers 400 fichiers de recettes), le découpage d'`Application.tsx` (changements à venir surtout cosmétiques) : un ticket garde chacun de ces points, dans cet ordre #1, #2 et #3 (4 décembre 2026) |

Encore ouverts :

- [ ] Import par le logiciel de brassage : vérifier qu'il accepte `version: 2.06`, que le schéma officiel admet, et le hopstand écrit en étape d'ébullition (ticket n° 24).
- [ ] pH d'empâtage : contrôler l'estimation contre des mesures faites au brassage, et ajuster le modèle (ticket n° 24).
- [ ] Licences, pour distribuer l'appli à d'autres : la permission du BJCP, demandée le 4 décembre 2026 (il veut que l'appli dise que ses lignes directrices sont employées avec sa permission ; ticket n° 22) ; c'est le seul point qui reste. Le reste est fait : le code est public, son adresse et le texte des licences AGPL, MIT, GPL v3 et OFL sont dans l'appli (À propos), avec les mentions des bibliothèques Rust de la coquille (ticket n° 20).

## Jalons

Le développement avance en sept étapes, une demande de fusion chacune, relue et fusionnée avant la suivante (plan retenu le 3 décembre 2026). Densitron dans le navigateur de l'ordinateur vient ensuite.

| Étape | Contenu | État |
| --- | --- | --- |
| 1. Calculs d'une recette | Densités en °P, volumes, amertume, couleur, eau (« Water », Palmer et Kaminski) | Fait |
| 2. Liste et fiche en cinq onglets | Recherche et tri ; Recette, Empâtage, Eau, Fermentation, Notes | Fait |
| 3. Éditeur et points d'attention | Brouillon, moments d'ajout, 17 règles, catalogue intégré, recettes gardées sur l'appareil | Fait |
| 4. Empâtage et eau dans l'éditeur | Paliers, eau d'empâtage et de rinçage, sels et acide écrits dans la recette | Fait |
| 5. Fichiers BeerJSON, statuts et versions | Un fichier par recette, validé au schéma ; brouillons, essais, production figée, archives | Fait |
| 6. Nextcloud | Synchro WebDAV avec ETag, conflits, hors connexion ; Login Flow v2, coffre du système | Fait |
| 7. Réglages et le reste | Réglages, matériel, catalogue complet, import et export, Hub’eau, partage, accent | Fait, en cours d'essai (ticket n° 24) |
| Ensuite : Densitron dans le navigateur | L’appli de bureau sert l’onglet sur 127.0.0.1:47180, à côté des autres outils, même connexion | Fait, en cours d'essai (ticket n° 24) |
| Depuis : retours de test et relecture d'ensemble | Corrections des 3 et 4 décembre 2026 : écrans, eau, synchronisation, sécurité de la passerelle et du relais, acides, documentation | Fait, en cours d'essai (ticket n° 24) |

*Plan de construction : sept étapes, une demande de fusion chacune, puis Densitron dans le navigateur.*

Critères de vérification gardés le 3 décembre 2026 : chacun se tient par un test avant que son étape soit fusionnée.

| Étape | Critère | Où on en est |
| --- | --- | --- |
| 1. Calculs | Écart avec Brewtarget d'au plus 1 point de densité, 1 IBU et 1 EBC, sur une dizaine de recettes de référence | En attente des chiffres de Brewtarget |
| 4. Empâtage et eau | Écart avec le concepteur d'empâtage de Brewtarget d'au plus 0,5 °C et 0,2 L | En attente des chiffres de Brewtarget |
| 5. Fichiers BeerJSON | Chaque recette écrite passe le schéma officiel BeerJSON | Tenu par un essai, et vérifié avant chaque enregistrement |
| 6. Nextcloud | Les recettes du Nextcloud s'affichent sur le téléphone, réseau coupé | La synchronisation est essayée contre un faux Nextcloud ; à confirmer sur le téléphone |

En attendant les chiffres de Brewtarget, les tests comparent les calculs à ceux que déclarent les recettes d'exemple (DI à 0,002 près, couleur à 2 EBC près).

- [ ] Fournir les chiffres de Brewtarget pour une dizaine de recettes (export ou relevé : DI, DF, IBU, EBC, eau et températures d'empâtage)

## Sources

- [Werb sur GitHub](https://github.com/werb-dev/werb) : README, `packages/`, `apps/desktop/src/storage/backend.ts`, lus le 2 décembre 2026
- [Schéma officiel BeerJSON, paquet npm @beerjson/beerjson 1.0.2](https://www.npmjs.com/package/@beerjson/beerjson)
- [Brewtarget sur GitHub](https://github.com/Brewtarget/brewtarget)
- [Joliebulle, fiche LinuxLinks](https://www.linuxlinks.com/joliebulle-brewing-assistant-beer-recipe-design-software/)
- [Tauri 2.0, annonce de la version candidate](https://v2.tauri.app/blog/tauri-2-0-0-release-candidate/)
