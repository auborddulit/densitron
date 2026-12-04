# Contribuer à Densitron

Densitron conçoit des recettes de bière, enregistrées en BeerJSON sur un Nextcloud, et rien d'autre : le brassage, les stocks et le suivi appartiennent au logiciel de brassage, qui importe ces fichiers. Une contribution reste dans ce périmètre.

## Avant de commencer

| À lire | Ce qu'on y trouve |
| --- | --- |
| [`docs/cahier-des-charges.md`](docs/cahier-des-charges.md) | Ce que l'appli doit faire, et les décisions déjà prises |
| [`docs/architecture.md`](docs/architecture.md) | Comment le code est rangé, et où brancher un export, un réglage, une règle d'alerte, un mode de synchronisation |
| [`docs/prototype.html`](docs/prototype.html) | Le modèle des écrans : mise en page, textes, enchaînements. À ouvrir dans un navigateur |
| [`moteur/LISEZMOI.md`](moteur/LISEZMOI.md) | Ce qui vient de Werb, et ce qui y a changé |

Pour un changement qui n'est pas une simple correction, ouvrez d'abord un ticket (modèle « Proposition ») : on s'accorde sur le besoin avant d'écrire le code. Son étiquette dit où il en est :

| Étiquette | Sens |
| --- | --- |
| `idée` | Proposée, pas encore retenue |
| `à trancher` | Retenue, mais des questions restent ouvertes dans le ticket |
| `prêt` | Plus aucune question : on peut le construire |
| `en cours` | Une branche y travaille ; sa demande de fusion le nomme (« Closes #N ») |

## Installer

Il faut Node 24 ou plus récent. Pour la coquille native, il faut aussi Rust et les [bibliothèques système de Tauri](https://v2.tauri.app/start/prerequisites/), avec `libdbus-1-dev` sur Linux pour le coffre.

```bash
npm ci                 # installe les bibliothèques
npm run dev            # l'interface seule, dans le navigateur : http://localhost:1420
npm run tauri dev      # l'appli de bureau, qui se recharge à chaque modification
```

L'APK Android ne se construit pas sur un poste de développement : GitHub le construit sur chaque demande de fusion (workflow « Construction »), et le dépose en artefact. Une demande qui ne change que des textes (`docs/` sauf `docs/prototype.html` et `docs/densitron-logo-kit/`, les `*.md` de la racine et de `.github/`, `LICENSE`) ne construit rien : il n'y a alors ni paquet Linux ni APK, et les tests tournent quand même.

## Les règles du code

- **Le français** pour le code métier, les commentaires, les titres des tests, les messages de commit et la documentation. Le moteur (`moteur/`) reste en anglais, comme le code repris de Werb ; ses essais neufs et sa documentation sont en français.
- **Un en-tête de licence** en tête de chaque fichier de code neuf : `// SPDX-License-Identifier: AGPL-3.0-or-later`.
- **Le moteur évolue de son côté.** Densitron ne reprend plus les versions de Werb. Modifier le moteur demande l'accord de l'administrateur, dans le ticket, et chaque modification se note d'une ligne dans `moteur/LISEZMOI.md`. Proposer une correction à Werb se fait au cas par cas, sans obligation.
- **Le moins de bibliothèques possible.** Chaque ajout se justifie dans le tableau du `README.md` (rôle, licence compatible avec l'AGPL), en version figée, et se nomme dans l'écran « À propos » (`interface/a-propos.ts`, avec tout ce qui est repris d'un autre projet : auteur et licence ; un essai compare la liste à `package.json` et à `Cargo.toml`).
- **Un fichier recette est du BeerJSON valide**, et rien d'autre : le schéma refuse tout champ inconnu, et le logiciel de brassage importe le fichier tel quel. Ce qui est propre à Densitron se garde à côté.
- **Les écrans ne calculent pas.** Ce qu'un écran affiche se prépare dans `interface/recettes/`, sans React ni réseau, et se teste là.
- **La page ne parle pas au réseau.** Toute requête passe par une passerelle Rust, aussi étroite que celles qui existent, avec ses essais.

## Les règles de l'interface

- Couleurs, tailles, espacements et arrondis viennent des jetons du kit (`docs/densitron-logo-kit/tokens/tokens.css`, préfixe `--dn-`). Aucune couleur écrite en dur.
- Aucun texte sous 13 px ; zones tactiles de 44 px ; pas de défilement horizontal sur téléphone.
- Thème clair et sombre ; nombres au format français (`formaterNombre`, `formaterDensite`).
- Un écran nouveau reprend le prototype quand il y figure. Sinon, ses textes se proposent dans la demande de fusion.

## Les essais

- Les essais s'écrivent à côté du code, dans un fichier `*.test.ts`, avec `node --test` et sans bibliothèque. Node exécute le TypeScript directement : imports en `.ts`, ni `enum` ni propriétés déclarées dans un constructeur.
- Une correction vient avec l'essai qui échouait sans elle.
- On ne désactive ni n'affaiblit jamais un essai pour obtenir le vert.

Avant de proposer un changement, tout doit passer :

```bash
npm test               # tous les essais de la page et du moteur
npm run types          # le contrôle des types
npm run construire     # l'interface, dans dist/
cargo test --lib --manifest-path src-tauri/Cargo.toml                             # les essais de la coquille
cargo clippy --all-targets --manifest-path src-tauri/Cargo.toml -- -D warnings    # aucun avertissement
```

Les deux dernières commandes ne concernent que les changements de `src-tauri/`. GitHub rejoue l'ensemble sur chaque demande de fusion.

## Proposer un changement

1. Travailler sur une branche, jamais sur `main`.
2. Un sujet par demande de fusion, petite de préférence : elle se relit mieux.
3. Dire dans la demande ce qui changeait mal, ce qui change, comment c'est essayé, et ce qui n'a pas pu l'être (un écran sans essai, un vrai Nextcloud).
4. Un changement d'écran, de connexion ou de synchronisation s'essaie aussi à la main, sur téléphone et sur ordinateur, avec les paquets que GitHub construit pour la demande.

L'administrateur relit et fusionne lui-même.

## Signaler un défaut

Ouvrez un ticket (modèle « Défaut ») avec ce que vous avez fait, ce que vous attendiez et ce qui s'est passé. Pour un défaut de calcul, joignez le fichier `.beerjson` de la recette. Ne joignez jamais l'adresse de votre Nextcloud ni un mot de passe d'application.

## Licence

Densitron est sous licence AGPL-3.0-or-later (`LICENSE`). Le moteur repris de Werb reste sous licence MIT (`moteur/LICENCE-MIT`), et les schémas BeerJSON sous la leur. Les données reprises et leurs licences sont dans le `README.md`.

**Vos contributions.** En proposant un changement, vous acceptez qu'il soit publié sous la licence du fichier qu'il touche : AGPL-3.0-or-later pour tout le projet, MIT pour ce qui entre dans `moteur/` (pour que Werb puisse le reprendre). Vous gardez vos droits d'auteur ; aucun autre accord n'est demandé. Ne proposez que ce que vous avez le droit de publier ainsi : du code ou des données repris d'ailleurs se signalent, avec leur origine et leur licence.
