# Le moteur de calcul

Ce dossier est la seule partie de Densitron qui ne soit pas écrite à neuf. Il reprend le moteur de calcul de [Werb](https://github.com/werb-dev/werb), un logiciel libre de brassage amateur sous licence MIT (© 2026 Nicolas Dreno, texte dans `LICENCE-MIT`).

## La règle

Densitron ne reprend plus les versions de Werb (décidé le 4 décembre 2026) : le moteur est parti de la version ci-dessous et évolue de son côté. Il reste sous licence MIT, avec le nom de Werb dans le code et dans l'écran « À propos ». Le modifier demande l'accord de l'administrateur, dans le ticket, et chaque modification s'ajoute au journal ci-dessous, d'une ligne. Proposer une correction à Werb se fait au cas par cas, sans obligation, et aucun ticket n'en dépend.

## Ce qui est repris

Version de départ : copie du 2 décembre 2026, depuis le commit `291396e1f4e8041b2e933a41079151c6f2a449b3` de Werb (version 0.6.0).

| Dossier | Paquet d'origine dans Werb | Contenu |
| --- | --- | --- |
| `types/` | `packages/types` | Types des entrées et sorties de chaque calcul, générés depuis les schémas JSON de Werb |
| `calc/` | `packages/calc` | Les calculs : IBU (Tinseth, Rager), couleur (Morey, Daniels), densités, ABV, densité finale, volumes d'eau, température d'empâtage, rinçage, mise à l'échelle, carbonatation, levurage, sels de l'eau |
| `adapters/` | `packages/adapters` | Le passage d'une recette BeerJSON aux entrées des calculs, et les conversions d'unités |
| `validate/` | `packages/validate` | La validation d'un fichier par le schéma BeerJSON officiel |
| `exemples/` | `examples` | Six recettes BeerJSON d'exemple, qui servent aux tests |

Les tests de Werb sont repris avec eux, dans chaque dossier `test/`.

`validate/schemas/` contient les vingt schémas officiels BeerJSON, copiés du paquet npm `@beerjson/beerjson` 1.0.2 (licence MIT, texte dans `validate/schemas/LICENCE-BEERJSON`).

## Journal des modifications

Ce qui a changé depuis la version de départ :

- Les imports entre fichiers portent l'extension `.ts`, pour que Node exécute le TypeScript directement. Les paquets `@werb/types` et `@werb/calc` deviennent `#types` et `#calc` (champ `imports` du `package.json` à la racine).
- `types/src/index.ts` n'exporte plus que des types (`export type *`).
- `validate/src/index.ts` importe les schémas un par un, au lieu de l'`import.meta.glob` propre à Vite. Il prend aussi la classe d'ajv par `AjvModule.default`, la forme qui marche sous Node. Les schémas viennent du paquet officiel, et non du sous-module `vendor/beerjson` de Werb, qui pointe vers sa copie modifiée.
- `adapters/src/units.ts`, `toSrm` : une couleur en degrés Lovibond se convertit par SRM = 1,3546 × °L − 0,76 (la constante usuelle, au lieu de 0,6) et ne descend plus sous 0. Chez Werb, un sucre à 0 °L donnait −0,6 SRM et éclaircissait la bière calculée. Essai neuf : `adapters/test/couleur.test.ts`. Correction proposée à Werb (4 décembre 2026).
- `calc/src/color.ts`, `computeColor` : la couleur de chaque malt se convertit en degrés Lovibond avant les formules de Morey et de Daniels, qui attendent toutes deux du Lovibond, par l'inverse de la conversion ci-dessus : °L = (SRM + 0,76) ÷ 1,3546 (fonction neuve `srmToLovibond`, exportée par `calc/src/index.ts`). Un fermentescible sans couleur (0 SRM) reste à 0 °L, pour qu'un sucre ne colore pas la bière. Chez Werb, le SRM du malt entre tel quel dans la formule : l'écart est presque nul pour un malt clair et d'environ un tiers pour un malt torréfié (40 °L ≈ 53 SRM), et l'Oatmeal Stout d'exemple sortait à 82 EBC au lieu de 68. Les valeurs attendues de `calc/test/color.test.ts` sont recalculées (Morey : 7,72 MCU et 6,06 SRM au lieu de 8,78 et 6,66 ; Daniels : 27,42 MCU et 13,88 SRM au lieu de 35,14 et 15,43). Essais neufs : `adapters/test/couleur.test.ts`. Décidé le 4 décembre 2026 ; la proposer à Werb se décide au cas par cas.
- `exemples/` : la couleur que déclarent trois recettes (`color_estimate`) suit la nouvelle règle : Oatmeal Stout 68 EBC au lieu de 82, Cascade Pale Ale 15 au lieu de 17, West Coast IPA 16 au lieu de 18. Rien d'autre n'y change.
- `calc/src/ibu.ts`, `computeIbu` : le point d'ébullition entre dans le calcul (`boiling_point_c`, 100 °C par défaut, ajouté au type `IbuInput`) au lieu de 100 °C en dur : sous 100 °C, Tinseth et Rager se corrigent par le rapport de Malowicki entre l'isomérisation à ce point et à 100 °C, à durée égale, et le refroidissement après ébullition en part ; un hopstand garde sa température ; à 100 °C, rien ne change. Essai neuf : `calc/test/ebullition.test.ts`. Accord de l'administrateur dans le ticket n° 98 (décembre 2026).
- `calc/src/water.ts`, `computeWater` : le volume sous le faux fond entre dans le calcul (`false_bottom_volume_l`, ajouté au type `WaterInput`) ; donné, même à 0, l'eau d'empâtage vaut grain × rapport + ce volume + `mash_dead_space_l`, et le rinçage avant ébullition + absorption − grain × rapport − ce volume, l'eau totale ne changeant pas ; absent, ou en BIAB, rien ne change. Essai neuf : `calc/test/faux-fond.test.ts`. Accord de l'administrateur dans le ticket n° 105 (décembre 2026).
- Les tests importent `describe` et `it` de `node:test`, et `expect` de `essais/attendre.ts` au lieu de Vitest. Les chemins vers les recettes d'exemple suivent le nouveau rangement. Le reste des fichiers de test est inchangé, hormis les valeurs de couleur dites ci-dessus.

Le code du moteur reste en anglais et sous licence MIT, comme chez Werb. Ses essais neufs et sa documentation sont en français. Tout fichier neuf de ce dossier (`essais/`, ce fichier) est en français, sous AGPL-3.0-or-later.

## À savoir avant de s'en servir

- **`add_to_whirlpool` n'est pas du BeerJSON.** Werb ajoute cette valeur au champ `timing.use` des houblons pour les ajouts en hopstand. Le schéma officiel la refuse. Densitron peut la lire à l'import, mais ne doit jamais l'écrire dans un fichier.
- **Les types BeerJSON sont partiels.** `adapters/src/beerjson.ts` ne décrit que les champs dont les calculs ont besoin. Un fichier est complet et valide quand `validate` le dit, pas quand il passe le typage.
- `adapters/src/recipe-to-session.ts` prépare une séance de brassage, ce qui sort du périmètre de Densitron (le logiciel de brassage s'en charge). Il est gardé tel qu'il venait de Werb, mais rien ne doit s'en servir.
- Les fichiers de test ne passent pas tous le typage strict de Densitron (six erreurs mineures, déjà présentes chez Werb, qui ne type pas ses tests). `npm run types` les laisse donc de côté ; `npm test` les exécute tous.
