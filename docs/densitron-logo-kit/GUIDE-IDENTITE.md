# Densitron — Guide d'utilisation du logo

## 1. Le logo

**L'idée** : un tourbillon de bulles qui tourne et lance trois bulles vers le haut. C'est le whirlpool de fin d'ébullition, et une petite galaxie de calcul.

**Les versions**

| Version | Usage | Fichiers |
|---|---|---|
| Horizontale (principale) | site, documentation, en-tête de l'application | `logos/densitron-horizontal-*` |
| Verticale | autocollants, t-shirts, formats carrés | `logos/densitron-vertical-*` |
| Symbole seul | avatar, icône, réseaux | `symbole/densitron-symbol*` |
| Symbole petite taille | tout ce qui fait moins de 48 px | `symbole/densitron-symbol-small*`, `symbole/densitron-symbol-favicon.svg`, `web/` |
| Nom seul | quand le symbole est déjà présent à côté | `logos/densitron-nom-*` |

Les suffixes indiquent le fond prévu : `-light` pour fond clair, `-dark` pour fond sombre, `-noir` et `-blanc` (ou `-black` et `-white` pour le symbole) pour les versions une couleur.

La version petite taille n'est pas une réduction : elle a moins de bulles, plus grosses, et pas de bulles échappées. C'est elle qui sert de favicon et d'indicateur de chargement compact.

## 2. Zone de protection

Autour du logo, garder un espace libre égal à **la hauteur du « e » minuscule** du nom, sur les quatre côtés. Pour le symbole seul, garder un espace égal à **un quart de sa largeur**. Cette zone grandit et rétrécit avec le logo.

## 3. Tailles minimales

| Version | Écran | Impression |
|---|---|---|
| Horizontale | 160 px de large | 40 mm de large |
| Verticale | 96 px de large | 24 mm de large |
| Symbole détaillé | 48 px | 14 mm |
| Symbole petite taille | 16 px | 5 mm |

En dessous de 48 px, toujours utiliser la version petite taille : les petites bulles du bord disparaissent et le tourbillon devient une tache.

## 4. Couleurs

| Nom | HEX | RGB | CMJN (approx.) | Usage |
|---|---|---|---|---|
| Taupe | `#CBB8A7` | 203 184 167 | 0 9 18 20 | bulles sur fond sombre |
| Taupe profond | `#6B5A4C` | 107 90 76 | 0 16 29 58 | bulles sur fond clair |
| Noir | `#000000` | 0 0 0 | 60 40 40 100 (noir riche) | fonds, texte |
| Blanc | `#FFFFFF` | 255 255 255 | 0 0 0 0 | fonds, texte inversé |

Le taupe est un gris chaud. Il remplace le bleu Ciel du premier kit (décision du 3 décembre 2026) : dans un onglet ou une icône, il ne se confond pas avec les couleurs vives des outils voisins. Il ne se confond pas non plus avec les couleurs d'état (vert, orange, rouge). La couleur d'accent de l'interface se règle (Réglages, six teintes) ; le logo, lui, reste taupe.

Les valeurs CMJN sont des conversions théoriques : les faire valider par l'imprimeur avec une épreuve. Les équivalents Pantone des deux taupes sont à choisir sur nuancier.

**Associations autorisées** : taupe profond et noir sur blanc · taupe et blanc sur noir · tout noir sur fond clair · tout blanc sur fond sombre.

**Règle importante** : le taupe clair ne se pose jamais sur fond blanc, il manque de contraste. Sur fond clair, utiliser le taupe profond. Le favicon SVG suit le thème du navigateur (taupe profond en clair, taupe en sombre) ; ses versions PNG et ICO, qui ne le peuvent pas, prennent un taupe moyen (`#9A8574`), lisible sur les deux.

**Contrastes** : taupe sur noir 11,0:1 ; taupe profond sur le gris clair de l'interface (`#F7F7F7`) 6,1:1. Les deux tiennent la règle d'accessibilité de 4,5:1 pour le texte.

## 5. Couleurs de l'interface

`tokens/tokens.css` (variables au préfixe `--dn-`) et `tokens/tokens.json` sont la source unique des couleurs, des tailles de texte, des espacements et des arrondis de l'interface. Fonds, encres et couleurs d'état (conforme, à surveiller, bloquant) y sont définis une fois. La sixième couleur des graphiques est un ambre. Le mode sombre suit le réglage du système, ou se force avec `<html data-theme="dark">`. `tokens/tokens-apercu.html` montre l'ensemble.

## 6. Typographie

Le nom est dessiné dans **Zilla Slab Bold** (fondation Mozilla, licence libre SIL Open Font License), converti en tracés. Pour les titres, Zilla Slab peut être réutilisée en graisse Bold ou SemiBold. Pour l'interface et le texte courant : **Schibsted Grotesk**.

## 7. Animation de chargement

`animation/chargement.html` montre l'animation et l'indicateur compact, en clair et en sombre. Les bulles arrivent en tournant, dans le sens inverse des aiguilles d'une montre, et forment le tourbillon. Le bras du haut lance ses trois bulles, qui montent pendant que le tourbillon est aspiré au centre ; puis tout recommence (3,6 secondes).

- **Chargement de l'application** : le symbole détaillé et « Ça tourbillonne… ».
- **Indicateur compact** : la version petite taille, dans une ligne ou un bouton.
- Pour les personnes qui ont demandé moins d'animations dans leur système, rien ne bouge : les bulles pulsent doucement.
- L'animation change directement la position et la taille des bulles, sans transformation CSS, pour que le dessin reste net même en tout petit. Elle ne charge rien hors de la page.

## 8. Icônes de l'appli

L'icône de l'appli est le symbole taupe sur fond noir. Pour Android et Linux, elle se fabrique avec `npx tauri icon src-tauri/icone.json`, qui décrit trois calques :

- `src-tauri/icone-source.png` : l'icône complète (bureau, anciennes versions d'Android) ;
- `src-tauri/icone-fond.png` et `src-tauri/icone-avant.png` : le fond noir et le symbole, pour les icônes adaptatives d'Android ; le symbole tient dans la zone ronde que le lanceur garde toujours visible ;
- `src-tauri/icone-monochrome.png` : le symbole en blanc, pour les icônes à thème d'Android 13 et plus.

La construction GitHub refait les icônes Android à chaque fois avec ce même fichier.

## 9. À éviter

Ne pas déformer, étirer ou faire pivoter le logo (sauf dans l'animation fournie). Ne pas ajouter de contours, de reflets, d'ombres ou de dégradés aux bulles. Ne pas réarranger, ajouter ou supprimer des bulles. Ne pas retourner le symbole en miroir : le tourbillon changerait de sens. Ne pas changer les couleurs en dehors de la palette, ni mettre le symbole en ambre. Ne pas modifier l'écart entre le symbole et le nom. Ne pas poser le logo sur une photo chargée sans fond uni. Ne pas retaper le nom avec une police : utiliser les fichiers fournis.

## 10. Fichiers

- `logos/` : logotypes en SVG (à privilégier) et PNG 1200 px
- `symbole/` : symbole en toutes couleurs, version carrée, icône d'application, versions petite taille, favicon ; PNG 1024 px
- `web/` : favicon.ico, favicons PNG, icônes 180/192/512, icône maskable, `site.webmanifest`, `head-snippet.html` à coller dans le `<head>` d'une page
- `animation/chargement.html` : animation de chargement et indicateur compact
- `tokens/` : couleurs et mesures de l'interface (CSS, JSON, aperçu)
- `github/` : image d'aperçu du dépôt (1280 × 640) : le symbole, le nom et le sous-titre « générateur de BeerJSON », tracé en Zilla Slab Bold ; à déposer dans les réglages du dépôt sur GitHub
- `presentation/presentation.html` : présentation de l'identité avec mises en situation (à ouvrir dans un navigateur)

Les fichiers SVG sont la référence ; tous les autres formats en dérivent.
