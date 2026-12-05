# Densitron — générateur de BeerJSON

Densitron sert à concevoir des recettes de bière, et à rien d'autre. Chaque recette est un fichier BeerJSON rangé sur un Nextcloud, lisible depuis le téléphone comme depuis l'ordinateur. Une fois prête, la recette s'importe telle quelle dans le logiciel qui gère le brassage, les stocks et le suivi.

## Ce que fait l'appli

<p>
  <img src="docs/captures/liste.png" alt="La liste des recettes sur téléphone : chaque carte porte ses chiffres, son statut et ses points d'attention" width="250">
  <img src="docs/captures/fiche.png" alt="La fiche d'une recette : densités, alcool, amertume et couleur, avec la plage du style sous chaque chiffre" width="250">
  <img src="docs/captures/eau.png" alt="L'onglet Eau : la roue des minéraux compare votre eau, l'eau corrigée et ce que demande le style" width="250">
</p>

*Les recettes d'exemple livrées avec l'appli, avec un matériel et une eau fictifs.*

- **Des recettes, sur le téléphone et sur l'ordinateur.** Une liste où chercher par nom, style ou ingrédient ; une fiche en cinq onglets (Recette, Empâtage, Eau, Fermentation, Notes) ; un éditeur où les chiffres se recalculent à chaque changement.
- **Les chiffres d'une recette.** Densités en degrés Plato, alcool, amertume (Tinseth ou Rager, hopstand, premier moût, houblon à l'empâtage), couleur en EBC ou SRM, chacun avec la plage du style BJCP, en rouge quand il en sort.
- **L'empâtage.** Les paliers, et pour votre matériel : l'eau d'empâtage et sa température, l'eau de rinçage, le volume avant ébullition.
- **L'eau.** Ce que demande le style, les sels et l'acide qui y mènent avec les produits que vous avez, le pH d'empâtage estimé ; votre eau saisie à la main, ou celle de votre commune par Hub'eau.
- **Des points d'attention.** Dix-sept règles (un malt au-dessus de son taux conseillé, une cuve trop pleine, un pH hors plage…) qui signalent sans jamais bloquer ; leurs seuils se règlent, chacune se désactive.
- **Un catalogue d'ingrédients.** Les ingrédients courants, puis le catalogue de Brewtarget et les malts de BeerProto : environ 1 130 fermentescibles, 290 houblons et 590 levures.
- **Un fichier par recette.** Du BeerJSON valide au schéma officiel, rangé dans le dossier de son statut (brouillon, essai, production, archive). Une recette en production est figée : la changer crée la version suivante.
- **Le Nextcloud.** Les recettes, le matériel et les réglages se synchronisent par WebDAV. L'appli marche hors connexion, et rien n'est jamais écrasé : une recette changée à deux endroits garde ses deux versions, le temps de choisir. La connexion passe par la page de Nextcloud ; le mot de passe d'application reste dans le coffre du système.
- **Entrer et sortir.** Import de BeerXML et de BeerJSON ; export en BeerXML ; partage en Markdown et en BeerJSON, sans votre commune ni votre matériel ; mise à l'échelle d'un autre volume.

Sur l'ordinateur, Densitron s'ouvre dans un onglet du navigateur, à côté de vos autres outils. L'appli de bureau reste en arrière-plan, avec son icône dans la barre du système : c'est elle qui joint le Nextcloud, elle doit rester ouverte.

<p>
  <img src="docs/captures/ordinateur.png" alt="Densitron sur ordinateur : la liste des recettes à gauche, la fiche ouverte sur le reste de la largeur" width="800">
</p>

Densitron ne gère ni le brassage, ni les stocks, ni le suivi : c'est le travail du logiciel de brassage. Il n'affiche que des unités métriques. Ce qui est prévu, décidé ou laissé de côté est dans le [cahier des charges](docs/cahier-des-charges.md).

## Récupérer l'appli

Les versions sorties sont sur la page [« Releases »](https://github.com/auborddulit/densitron/releases) : l'APK signé (`densitron-<numéro>-arm64.apk`), le paquet `.deb` et l'AppImage, à télécharger tels quels, sans compte GitHub.

Entre deux sorties, GitHub construit l'appli à chaque demande de fusion et sur `main` (workflow « Construction ») :

1. Onglet « Actions », puis la dernière exécution réussie de « Construction ».
2. En bas de la page, section « Artifacts » :
   - `densitron-android` : l'APK à installer sur le téléphone (`densitron-arm64.apk`), version finale pour les téléphones ARM 64 bits, signée par la clé du dépôt. Android demande d'autoriser l'installation d'applis de source inconnue. Tant que la clé n'est pas dans les secrets du dépôt, c'est une version de développement (`densitron-arm64-developpement.apk`), plus lourde, et la construction le signale.
   - Passer d'une APK de développement à la version finale : la signature change, Android refuse la mise à jour. Synchroniser d'abord, désinstaller l'ancienne appli, installer la nouvelle, se reconnecter au Nextcloud. Une seule fois : les versions finales suivantes s'installent par-dessus.
   - `densitron-linux` : le paquet `.deb` (Debian, Ubuntu) et l'AppImage (toutes distributions).

### La clé de signature de l'APK (à faire une fois)

Elle signe toutes les versions de l'appli : la perdre oblige à désinstaller l'appli sur chaque téléphone. Elle ne va jamais dans le dépôt.

```bash
keytool -genkeypair -v -keystore densitron.jks -keyalg RSA -keysize 4096 -validity 36500 -alias densitron
# keytool demande un mot de passe (le même pour le fichier et la clé) et un nom ; le reste peut rester vide.
gh secret set ANDROID_CLE_BASE64 --repo auborddulit/densitron < <(base64 -w0 densitron.jks)
gh secret set ANDROID_CLE_MOT_DE_PASSE --repo auborddulit/densitron   # colle le mot de passe
gh secret set ANDROID_CLE_ALIAS --repo auborddulit/densitron --body densitron
```

Sans `gh` : Settings › Secrets and variables › Actions › New repository secret, trois fois ; pour `ANDROID_CLE_BASE64`, coller la sortie de `base64 -w0 densitron.jks` (sur macOS : `base64 -i densitron.jks`). Garder `densitron.jks` et son mot de passe en lieu sûr, hors du dépôt : par exemple dans le gestionnaire de mots de passe et sur une clé USB.

### Sortir une version

Onglet « Actions », workflow « Sortie », « Run workflow », en laissant la branche `main`. GitHub vérifie d'abord que la version peut sortir, construit l'APK signé, le `.deb` et l'AppImage, puis publie la page de la version (étiquette `v<numéro>`, par exemple `v0.1.0`), avec les trois fichiers, le numéro dans leur nom, et pour texte la liste des demandes de fusion depuis la sortie précédente, que GitHub écrit seul.

Rien ne sort, et le message de l'exécution dit pourquoi (`outils/sortie.ts`) : depuis une autre branche que `main` ; si les fichiers du dépôt ne disent pas tous le même numéro ; si ce numéro est déjà sorti ; sans la clé de signature de l'APK dans les secrets (un APK de développement ne se publie pas).

### Changer de numéro

Le numéro se lit dans trois fichiers, qui disent tous le même (l'essai `outils/sortie.test.ts` le vérifie, avec les fichiers verrouillés qui les suivent) :

```bash
npm version 0.2.0 --no-git-tag-version                    # package.json et package-lock.json
```

Puis, à la main, `"version"` dans `src-tauri/tauri.conf.json` et `version` dans la partie `[package]` de `src-tauri/Cargo.toml`, et enfin :

```bash
cargo update --workspace --manifest-path src-tauri/Cargo.toml   # ne change dans Cargo.lock que le numéro de Densitron
```

Le changement passe par une demande de fusion, comme le reste ; une fois fusionné, « Sortie » publie ce numéro. Les mentions des bibliothèques Rust ne dépendent pas du numéro de Densitron : `npm run mentions` n'est pas à relancer pour lui.

## Documentation

| Document | Contenu |
| --- | --- |
| [`docs/cahier-des-charges.md`](docs/cahier-des-charges.md) | Ce que l'appli doit faire, et les décisions prises |
| [`docs/architecture.md`](docs/architecture.md) | Comment le code est rangé, et où brancher un changement |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) | Comment contribuer : règles du code, essais, demandes de fusion |
| [`moteur/LISEZMOI.md`](moteur/LISEZMOI.md) | Ce qui vient de Werb, et ce qui y a changé |
| [`docs/densitron-logo-kit/GUIDE-IDENTITE.md`](docs/densitron-logo-kit/GUIDE-IDENTITE.md) | Le logo, les icônes, les couleurs |

## Travailler sur le code

Il faut Node 24 ou plus récent. Pour l'appli de bureau, il faut aussi Rust et les [bibliothèques système de Tauri](https://v2.tauri.app/start/prerequisites/).

```bash
npm ci                 # installe les bibliothèques
npm test               # tous les tests (node --test)
npm run types          # le contrôle des types (tsc)
npm run validateur     # refait le validateur BeerJSON compilé d'avance (après un changement de schéma)
npm run mentions       # refait les mentions des bibliothèques Rust de la coquille (après un changement de src-tauri/Cargo.lock ; demande cargo-about)
npm run dev            # l'interface seule, dans le navigateur : http://localhost:1420
npm run tauri dev      # l'appli de bureau, qui se recharge à chaque modification
npm run tauri build    # le paquet de l'appli de bureau
```

GitHub rejoue ces vérifications sur chaque demande de fusion et sur `main` : les tests et les types (workflow « Tests »), puis clippy sans aucun avertissement, les essais Rust et les paquets (workflow « Construction »). Le workflow « Audits » cherche chaque lundi les failles connues dans les bibliothèques figées par `package-lock.json` et `Cargo.lock`.

## Rangement

| Dossier | Contenu |
| --- | --- |
| `moteur/` | Le moteur de calcul repris de Werb, sous licence MIT : calculs, passage BeerJSON, validation, recettes d'exemple. Son origine et ses modifications sont décrites dans `moteur/LISEZMOI.md` |
| `moteur/essais/` | L'équivalent de `expect` qui fait tourner les tests du moteur sans Vitest |
| `interface/` | L'interface (React) : `pages/` pour les écrans, `recettes/` pour ce qu'ils affichent d'une recette, sans écran ni réseau, donc testable ; `nextcloud/` pour la synchronisation, `hubeau/` pour l'eau de la commune |
| `interface/recettes/catalogue-brewtarget.json` | Le catalogue complet, fabriqué depuis les données de Brewtarget et les malts de BeerProto par `node outils/generer-catalogue.ts <dossier de Brewtarget> <malts.csv de BeerProto>` |
| `src-tauri/` | La coquille native Tauri : configuration, icônes, droits de la fenêtre ; la passerelle vers le Nextcloud (`src/nextcloud.rs`), celle vers Hub'eau (`src/hubeau.rs`), le coffre du système (`src/coffre.rs`), le relais local (`src/relais.rs`) et le lancement sur l'ordinateur, onglet ou fenêtre, avec l'icône de la barre du système (`src/bureau.rs`) |
| `interface/mentions-coquille.genere.json` | Les mentions des bibliothèques Rust de la coquille (auteurs, licences, textes), fabriquées par `npm run mentions` depuis `src-tauri/Cargo.lock`, avec les licences admises de `src-tauri/about.toml` |
| `src-tauri/coffre/` | Le module du coffre d'Android : le mot de passe d'application chiffré par une clé du Keystore (Kotlin), et son lien avec Rust |
| `docs/cahier-des-charges.md`, `docs/architecture.md` | Le cahier des charges, et le rangement du code tel qu'il est |
| `docs/captures/` | Les captures d'écran de ce fichier : les recettes d'exemple, avec un matériel et une eau fictifs |
| `docs/prototype.html` | Le prototype cliquable : un seul fichier à ouvrir dans un navigateur, données fictives. Modèle des écrans, pas du code ; ses gardes sont dans `docs/prototype.test.ts` |
| `docs/densitron-logo-kit/` | L'identité : logo, symbole, icônes, animation de chargement, couleurs de l'interface ; mode d'emploi dans `GUIDE-IDENTITE.md` |

## Bibliothèques

| Bibliothèque | Rôle | Licence |
| --- | --- | --- |
| `ajv` | Valider un fichier par le schéma BeerJSON officiel : dans le moteur et les tests, et pour compiler d'avance le validateur de l'interface (`npm run validateur`) | MIT |
| `react`, `react-dom` | Dessiner l'interface | MIT |
| `tauri` (Rust) | La coquille native, sur ordinateur et téléphone ; avec sa fonction `tray-icon` pour l'icône de la barre du système (elle passe par `libayatana-appindicator`, déjà demandée par Tauri sur Linux) | MIT ou Apache-2.0 |
| `reqwest` (Rust) | Les passerelles vers le Nextcloud (`src-tauri/src/nextcloud.rs`, WebDAV) et vers Hub'eau (`src-tauri/src/hubeau.rs`) : la page ne peut pas les joindre elle-même (CORS). Déjà présent par Tauri | MIT ou Apache-2.0 |
| `rustls`, `ring` (Rust) | Le HTTPS de la passerelle, en Rust pur : même comportement sur Linux et Android, et prêt pour l'empreinte d'un certificat auto-signé, si elle revient un jour | `rustls` : Apache-2.0, ISC ou MIT ; `ring` : Apache-2.0 et ISC |
| `webpki-roots` (Rust) | Les autorités racines de Mozilla, embarquées dans l'appli, pour vérifier le certificat du Nextcloud | CDLA-Permissive-2.0 (données) |
| `url`, `serde`, `serde_json` (Rust) | Construire les adresses WebDAV morceau par morceau ; passer les requêtes entre l'interface et la passerelle ; lire les réponses du Login Flow v2. `serde_json` était déjà présent par Tauri | MIT ou Apache-2.0 |
| `keyring` (Rust) | Le coffre du système sur ordinateur : Secret Service sur Linux (avec `dbus-secret-service`, en Rust pur pour le chiffrement), Trousseau sur macOS, Gestionnaire d'identification sur Windows. Le Keystore d'Android passe par notre module `src-tauri/coffre/` | MIT ou Apache-2.0 |
| `tauri-plugin-opener` (Rust) | Ouvrir la page de connexion de Nextcloud dans le navigateur du système, depuis la passerelle seulement : la page ne reçoit aucun droit de l'employer | MIT ou Apache-2.0 |
| `tauri-plugin` (Rust, construction) | Brancher le module Kotlin du coffre dans le projet Android | MIT ou Apache-2.0 |
| `cargo-about` 0.9.3 (Rust, outil de fabrication) | Lire la licence de chaque bibliothèque Rust de la coquille, pour les mentions de Réglages › À propos (`npm run mentions`). Il s'installe à part (`cargo install --locked cargo-about@0.9.3 --features cli`) : il n'entre pas dans l'appli, et la construction sur GitHub ne l'emploie pas | MIT ou Apache-2.0 |
| `vite` (développement) | Construire l'interface | MIT |
| `@tauri-apps/cli` (développement) | Construire l'appli native | MIT ou Apache-2.0 |
| `typescript`, `@types/node`, `@types/react`, `@types/react-dom` (développement) | Contrôler les types | Apache-2.0, MIT |

Aucune bibliothèque nouvelle à l'étape 7 : le BeerXML se lit et s'écrit sans bibliothèque (`interface/recettes/beerxml.ts`), Hub'eau passe par le `reqwest` déjà là.

## Données reprises

| Données | Origine | Licence |
| --- | --- | --- |
| Catalogue des ingrédients (`interface/recettes/catalogue-brewtarget.json`) | Le dossier `data/` de [Brewtarget](https://github.com/Brewtarget/brewtarget) : sa base d'origine, ses houblons et levures (dont [brewerwall/yeasts](https://github.com/brewerwall/yeasts)), et ses fermentables, dont ceux de la malterie The Swaen et de [beer-analytics.com](https://www.beer-analytics.com/) | GPL v3 (Brewtarget ; texte dans `interface/recettes/LICENCE-CATALOGUE-GPL-3.0.txt`) ; [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) pour la part de beer-analytics.com, compatible avec la GPL v3 et donc avec l'AGPL v3. Modifié : seuls les noms et les chiffres utiles à Densitron sont gardés, sans les descriptions |
| Malts du catalogue (`interface/recettes/catalogue-brewtarget.json`) | Le fichier `fermentables/malts.csv` de [BeerProto](https://github.com/beerproto/dataset), branche `master` : 838 malts de 37 malteries, dernière mise à jour en août 2022, repris le 5 décembre 2026 | MIT, Copyright (c) 2020 BeerProto (texte dans `interface/recettes/LICENCE-BEERPROTO-MIT.txt`). Modifié : seuls les noms et les chiffres utiles à Densitron sont gardés ; le fabricant s'écrit devant le nom ; un malt déjà présent chez Brewtarget garde la ligne de Brewtarget ; un rendement absent est estimé (voir `outils/generer-catalogue.ts`) |
| Moteur de calcul (`moteur/`) | [Werb](https://github.com/werb-dev/werb), voir `moteur/LISEZMOI.md` | MIT |
| Schéma BeerJSON (`moteur/validate/schemas/`) | [BeerJSON](https://github.com/beerjson/beerjson) | voir `moteur/validate/schemas/LICENCE-BEERJSON` |
| Eau de votre commune (lue à la demande, rien n'est rangé dans le dépôt) | Résultats du contrôle sanitaire de l'eau distribuée, publiés par le ministère chargé de la Santé et servis par [Hub'eau](https://hubeau.eaufrance.fr) (eaufrance : BRGM et OFB) | Licence Ouverte (Etalab) |

Les icônes de l'appli se refont par `npx tauri icon src-tauri/icone.json`, qui décrit l'icône et ses calques Android (fond noir, symbole, version monochrome) : voir `docs/densitron-logo-kit/GUIDE-IDENTITE.md`, partie 8.

## Licence

AGPL-3.0-or-later (texte dans `LICENSE`) : chacun peut utiliser Densitron, le redistribuer et le modifier, à condition de publier ses modifications sous la même licence. Il est fourni sans aucune garantie. Le moteur repris de Werb reste sous licence MIT (`moteur/LICENCE-MIT`), les schémas BeerJSON sous la leur (`moteur/validate/schemas/LICENCE-BEERJSON`), le catalogue de Brewtarget sous GPL v3 (`interface/recettes/LICENCE-CATALOGUE-GPL-3.0.txt`), les malts de BeerProto sous licence MIT (`interface/recettes/LICENCE-BEERPROTO-MIT.txt`), la police sous OFL (`interface/polices/OFL.txt`).

Les noms, numéros et chiffres des styles viennent des BJCP Beer Style Guidelines 2021, Copyright 2021, Beer Judge Certification Program, Inc. ; la version à jour est sur [bjcp.org](https://www.bjcp.org). La permission du BJCP pour cet usage est demandée (4 décembre 2026).

Le code est public sur [github.com/auborddulit/densitron](https://github.com/auborddulit/densitron). Pour y contribuer : [`CONTRIBUTING.md`](CONTRIBUTING.md).

Dans l'appli, Réglages › À propos donne la version, la licence, ce qui est repris d'autres projets (auteur et licence de chacun) et le texte des licences (`interface/a-propos.ts`).

Les bibliothèques Rust de la coquille y sont toutes nommées, repliées sous « Bibliothèques de la coquille » : regroupées par licence, chacune avec ses auteurs, et le texte de chaque licence une seule fois. La liste (`interface/mentions-coquille.genere.json`) se refait par `npm run mentions` (`outils/generer-mentions.ts`) ; un essai vérifie qu'elle suit `src-tauri/Cargo.lock`. Les licences admises sont dans `src-tauri/about.toml` : une licence qui n'y est pas fait échouer la fabrication, et se relit avant d'y entrer.
