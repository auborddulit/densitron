# Architecture de Densitron

Ce document dit comment le code est rangé aujourd'hui, et où brancher un changement. Le [cahier des charges](cahier-des-charges.md) dit ce que l'appli doit faire et pourquoi ; le [guide de contribution](../CONTRIBUTING.md) dit comment travailler.

## Vue d'ensemble

Densitron est une page web (React et TypeScript) dans une coquille native (Tauri 2, en Rust). Tout le métier vit dans la page. La coquille lui prête ce qu'une page ne peut pas faire seule : joindre le Nextcloud, garder un mot de passe, enregistrer un fichier sur Android.

```mermaid
flowchart TB
  subgraph page["La page (interface/)"]
    ecrans["Écrans<br/>Application.tsx, pages/"]
    preparation["Ce que l'écran affiche<br/>recettes/ : fiche, éditeur, liste, alertes"]
    analyse["Analyse d'une recette<br/>recettes/analyse.ts"]
    depot["Stockage de l'appareil<br/>recettes/depot.ts"]
    synchro["Synchronisation<br/>nextcloud/synchro.ts, documents.ts"]
    transport["Transport<br/>nextcloud/transport.ts"]
  end
  moteur["Moteur de calcul<br/>moteur/ (repris de Werb)"]
  subgraph coquille["La coquille (src-tauri/)"]
    relais["Relais local<br/>relais.rs (ordinateur)"]
    passerelle["Passerelle Nextcloud<br/>nextcloud.rs"]
    hubeau["Passerelle Hub'eau<br/>hubeau.rs"]
    coffre["Coffre du système<br/>coffre.rs"]
  end
  nextcloud["Nextcloud<br/>WebDAV, HTTPS"]
  service["Hub'eau<br/>HTTPS"]
  ecrans --> preparation --> analyse --> moteur
  ecrans --> depot
  ecrans --> synchro --> transport
  synchro --> depot
  transport -->|"dans l'appli"| passerelle
  transport -->|"dans un onglet"| relais --> passerelle
  transport --> hubeau --> service
  passerelle --> coffre
  passerelle --> nextcloud
```

Trois règles tiennent ce découpage :

- **Les écrans ne calculent pas.** Ce qu'un écran affiche d'une recette se prépare dans `interface/recettes/`, sans React ni réseau, et se teste là.
- **La page ne parle jamais au réseau.** Toute requête passe par `transport.ts`, puis par une passerelle Rust qui ne joint que ce qui est prévu.
- **Le moteur vient de Werb, et évolue de son côté.** Densitron l'appelle et ne reprend plus les versions de Werb ; le modifier demande l'accord de l'administrateur, dans le ticket, et chaque modification se note dans `moteur/LISEZMOI.md`.

## Les dossiers

| Dossier | Contenu |
| --- | --- |
| `moteur/` | Le moteur de calcul repris de Werb, en anglais, sous licence MIT : `calc/` (formules), `adapters/` (du BeerJSON aux entrées des calculs, unités), `validate/` (schéma officiel BeerJSON), `types/`, `exemples/` (six recettes) |
| `interface/` | La page. `principal.tsx` la monte, `Application.tsx` tient l'état, la navigation et l'orchestration, `composants.tsx` les composants communs, `style.css` la feuille de style |
| `interface/pages/` | Les écrans : liste, fiche, éditeur, réglages, Nextcloud, conflit, import, matériel, Hub'eau, à propos. Ils affichent, sans calculer |
| `interface/recettes/` | Tout ce qui touche une recette, sans React ni réseau : lecture, calculs, eau, alertes, préparation des écrans, fichiers et versions, import et export, réglages, stockage de l'appareil |
| `interface/nextcloud/` | La synchronisation WebDAV, la connexion, le choix du dossier, le transport vers la coquille, le faux Nextcloud des essais |
| `interface/hubeau/` | L'eau de la commune, lue dans les réponses de Hub'eau |
| `src-tauri/src/` | La coquille : passerelles, coffre, relais local, lancement sur l'ordinateur |
| `src-tauri/coffre/` | Les trois extensions Android, en Kotlin, une par module : coffre (Keystore), enregistrement dans Téléchargements, affichage (taille du texte, icônes des barres du système) |
| `src-tauri/essais/` | La table des chemins permis par la passerelle, lue par les essais Rust et par ceux de la page |
| `docs/` | Le cahier des charges, ce document, le prototype cliquable (`prototype.html`) et l'identité (`densitron-logo-kit/`) |
| `outils/` | Les scripts qui refont le validateur compilé d'avance et le catalogue des ingrédients |

## Le chemin d'une recette

1. **Lecture.** Au lancement, `depot.ts` lit l'arborescence gardée sur l'appareil (`lireArborescence`). Chaque fichier est un BeerJSON d'une seule recette, lu par `lecture.ts`.
2. **Analyse.** `analyserRecette(recette, contexte)` (`analyse.ts`) calcule tout une seule fois : matériel retenu, densités, volumes, amertume, couleur, eau. Le contexte vient des réglages (`contexteDesReglages`, `reglages.ts`). Les calculs eux-mêmes sont dans `densites.ts`, `volumes.ts`, `amertume.ts`, `eau.ts`, qui appellent le moteur.
3. **Affichage.** `fiche.ts`, `editeur.ts` et `liste.ts` mettent ce résultat en forme pour leur écran : textes, nombres au format français, lignes de tableau. `alertes.ts` en tire les points d'attention.
4. **Modification.** Chaque geste de l'éditeur est une fonction de `edition.ts` : elle prend une recette et en rend une nouvelle. `Application.tsx` garde le brouillon à côté de l'original.
5. **Enregistrement.** `fichiers.ts` vérifie la recette par le schéma officiel (`verifierAvantEnregistrement`, avec le validateur compilé d'avance de `schema.ts`), fixe le nom du fichier, son statut (le dossier) et sa version. `depot.ts` l'écrit sur l'appareil.
6. **Synchronisation.** `synchro.ts` compare l'appareil et le Nextcloud, fichier par fichier, avec les ETags. `documents.ts` fait de même pour le matériel et les réglages.

Rien de propre à Densitron n'entre dans un fichier recette : le schéma BeerJSON refuse tout champ inconnu, et le logiciel de brassage importe ces fichiers tels quels. Ce qui n'est pas du BeerJSON se garde à côté (réglages de l'eau par recette dans `depot.ts`, réglages de l'appli dans `reglages-densitron.json`).

## Le réseau

### Côté page

`transport.ts` est le seul endroit qui sort de la page. `invoquer` choisit la voie :

- dans l'appli, les commandes de Tauri (`window.__TAURI__.core.invoke`) ;
- dans un onglet du navigateur, sur l'ordinateur, le relais local (`relais.ts` : `POST /api/<commande>`, avec le jeton du relais).

La synchronisation ne connaît que l'interface `Transport` (une méthode `requete`) et un `Magasin` (lire et modifier l'état de l'appareil). Les essais lui passent un faux Nextcloud en mémoire (`essais-nextcloud.ts`).

### Côté coquille

| Fichier | Rôle | Ce qu'il refuse |
| --- | --- | --- |
| `nextcloud.rs` | Les requêtes WebDAV, le Login Flow v2 | Tout serveur autre que celui configuré, le HTTP, les redirections ; toute méthode hors de six ; tout en-tête hors de cinq ; lire, écrire, jeter ou déplacer autre chose qu'un fichier de Densitron (`verifier_chemin`) ; une réponse de plus de 16 Mio |
| `coffre.rs` | Le mot de passe d'application, dans le coffre du système | La page n'y a pas accès : elle n'apprend que l'adresse, le compte et si le coffre l'a gardé |
| `hubeau.rs` | L'eau de la commune | Tout serveur autre que Hub'eau, tout service hors de deux, tout paramètre imprévu |
| `fichiers.rs` | Enregistrer un fichier sur Android | Tout nom qui n'est pas court, sans dossier, en `.beerjson`, `.md` ou `.xml` |
| `affichage.rs` | Les icônes des barres du système d'Android, foncées ou claires suivant le thème affiché | Tout autre réglage : un seul booléen ; hors d'Android, la commande ne fait rien |
| `relais.rs` | Sert la page à un onglet du navigateur et transmet ses commandes | Un hôte autre que `127.0.0.1` ou `localhost`, une autre origine, une requête sans jeton, une commande hors de la liste `COMMANDES` ; il ne lit le corps que d'une commande déjà acceptée |
| `bureau.rs` | Le lancement sur l'ordinateur : onglet ou fenêtre, icône de la barre, une seule appli à la fois | — |

La politique de sécurité du contenu (`csp` dans `tauri.conf.json`, reprise par le relais) interdit le code fabriqué à la volée et tout chargement hors de la page.

## Ce que l'appareil garde

Tout est dans le stockage local de la page (`localStorage`), sous ces clés :

| Clé | Contenu | Module |
| --- | --- | --- |
| `densitron.fichiers.v1` | Toutes les recettes : chemin → texte du fichier | `recettes/depot.ts` |
| `densitron.synchro.v1` | Ce que l'appareil sait du Nextcloud : ETags, conflits, suppressions en attente ; et la date de modification de chaque recette (celle de l'appareil, celle du Nextcloud), pour le tri « Récentes » ; un conflit garde la date de sa version, pour l'écran « Deux versions » ; une suppression en attente garde le texte du fichier supprimé, jusqu'à ce qu'elle soit partie | `recettes/depot.ts` |
| `densitron.documents.v1` | Le matériel et les réglages, avec leur suivi ; le suivi d'un matériel supprimé garde son texte, jusqu'à ce que la suppression soit partie | `recettes/depot.ts` |
| `densitron.reglages-recettes.v1` | Par recette : traitement de l'eau automatique ou à la main, goût voulu | `recettes/depot.ts` |
| `densitron.connexion.v1` | Adresse, compte et dossier du Nextcloud, jamais le mot de passe | `recettes/depot.ts` |
| `densitron.apparence.v1` | Thème et couleur d'accent de cet appareil | `apparence.ts` |
| `densitron.relais.v1` | Le jeton du relais, dans un onglet du navigateur | `nextcloud/relais.ts` |
| `densitron.recettes.v1` | Ancien rangement, lu une fois au premier lancement | `recettes/depot.ts` |

Sur l'ordinateur, la fenêtre de l'appli et l'onglet du navigateur ont chacun leur stockage ; ils partagent leur connexion par l'appli (`connexion-bureau.json`) et leurs recettes par le Nextcloud. Le stockage local plafonne vers 400 fichiers de recettes, un point mis de côté (ticket #2 ; voir le cahier des charges, « Mis de côté »).

## Où brancher un changement

### Un export

1. Écrire la fonction dans un module de `interface/recettes/`, sans React : elle prend une recette (et le contexte s'il faut des chiffres) et rend un texte. Modèles : `beerxmlDe` (`beerxml.ts`), `markdownDePartage` et `beerjsonDePartage` (`partage.ts`).
2. L'essayer à côté, dans son `*.test.ts`.
3. Ajouter le bouton dans `pages/ActionsRecette.tsx`, qui appelle `telecharger`.
4. Pour une extension nouvelle, l'ajouter à `EXTENSIONS` dans `src-tauri/src/fichiers.rs`, avec son essai : sans cela, Android refuse d'enregistrer le fichier.

### Un import

`lireImport` (`beerxml.ts`) reçoit le texte d'un fichier et rend des recettes BeerJSON, une par fichier à créer. Un format nouveau s'y reconnaît et s'y convertit ; `pages/Importer.tsx` n'a qu'à accepter son extension dans le choix du fichier. Ce que l'import devine ou corrige (un genre inconnu, un sucre sorti de l'empâtage) se rend à côté de la recette, dans `Importee.signalements` : chaque signalement nomme l'ingrédient, s'affiche sous la recette et passe dans l'annonce de l'import (`annonceDesSignalements`).

### Un autre mode de synchronisation

- **Un autre serveur WebDAV** : la synchronisation ne dépend que de `Transport`. Il faut une passerelle Rust aussi étroite que celle du Nextcloud, ses essais, et ses commandes dans `COMMANDES` (`relais.rs`) pour l'onglet du navigateur.
- **Un autre protocole** : écrire un module à côté de `synchro.ts`, qui tient les mêmes promesses sur le même `Magasin` (rien n'est écrasé, un conflit garde les deux versions, rien ne quitte l'appareil en masse sans qu'on le demande), avec son faux serveur pour les essais.
- Dans les deux cas, la connexion et le déclenchement de la synchronisation vivent encore dans `Application.tsx` ; les en sortir d'abord est un point mis de côté (ticket #3 ; voir le cahier des charges, « Mis de côté »).

### Un réglage

L'ajouter à `Reglages` (`recettes/reglages.ts`), à sa lecture tolérante (`lireReglagesDuTexte`), à son écriture (`texteDesReglages`), au contexte des calculs s'il en change un (`contexteDesReglages`), puis à l'écran `pages/Reglages.tsx`. Un essai vérifie qu'un fichier ancien ou abîmé ne fait pas tomber l'appli.

### Une règle d'alerte

L'ajouter à `REGLES` dans `recettes/alertes.ts`, avec ses seuils par défaut et sa fonction `tester` : elle apparaît d'elle-même dans Réglages › Alertes.

### Une bibliothèque, ou autre chose repris d'un autre projet

La justifier dans le tableau du `README.md`, puis la nommer dans `interface/a-propos.ts`, avec son auteur et sa licence : c'est ce qu'affiche Réglages › À propos (`pages/APropos.tsx`). L'essai `a-propos.test.ts` compare la liste à `package.json` et à `src-tauri/Cargo.toml`, et chaque ligne de copyright au fichier de licence d'où elle vient. Le texte d'une licence nouvelle s'ajoute à `TEXTES`, dans `pages/APropos.tsx`, depuis son fichier du dépôt.

Une bibliothèque Rust en amène d'autres : dès que `src-tauri/Cargo.lock` change, `npm run mentions` (`outils/generer-mentions.ts`, avec cargo-about en version figée) refait `interface/mentions-coquille.genere.json`, la liste repliée sous « Bibliothèques de la coquille ». L'essai `outils/generer-mentions.test.ts` échoue tant qu'elle ne suit pas `Cargo.lock`. Une licence absente de `src-tauri/about.toml` arrête la fabrication : la question revient à l'administrateur.

### Un genre de fichier sur le Nextcloud

La passerelle ne laisse passer que les fichiers qu'elle connaît. Un genre nouveau s'ajoute à trois endroits : `verifier_chemin` (`src-tauri/src/nextcloud.rs`), le faux Nextcloud (`interface/nextcloud/essais-nextcloud.ts`) et la table commune (`src-tauri/essais/regles-des-chemins.json`).

### Un calcul

Un calcul propre à Densitron s'écrit dans `interface/recettes/` et appelle le moteur. Une correction du moteur lui-même demande l'accord de l'administrateur, dans le ticket, et se note d'une ligne dans `moteur/LISEZMOI.md` ; la proposer à Werb se décide au cas par cas, sans obligation.

## Les essais

| Quoi | Où | Comment |
| --- | --- | --- |
| Le moteur | `moteur/*/test/` | Les essais repris de Werb, et les essais neufs en français, avec `moteur/essais/attendre.ts` à la place de Vitest |
| La logique de la page | `*.test.ts` à côté du code | `node --test`, sans bibliothèque ; Node exécute le TypeScript directement |
| La synchronisation | `interface/nextcloud/*.test.ts` | Contre le faux Nextcloud, qui tient les règles d'ETag de WebDAV et celles de la passerelle |
| La coquille | `src-tauri/src/*.rs` | `cargo test --lib` ; chaque passerelle essaie ce qu'elle refuse |
| La feuille de style | `interface/style.test.ts`, `interface/apparence.test.ts` | Aucun texte sous 13 px, contraste des couleurs d'accent |
| Le prototype | `docs/prototype.test.ts` | Il ne charge rien hors de la page, ses couleurs suivent le kit, ses recettes d'exemple passent le schéma |

Les écrans (`pages/`, `Application.tsx`) n'ont pas d'essai : ils s'essaient à la main, sur téléphone et sur ordinateur.

## Ce qui n'est pas dans le dépôt

- Le projet Android (`src-tauri/gen/android`) : GitHub le recrée à chaque construction, à partir de `tauri.conf.json`.
- La clé de signature de l'APK : elle vit dans les secrets du dépôt GitHub (voir le `README.md`).
