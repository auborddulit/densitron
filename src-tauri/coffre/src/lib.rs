// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le coffre d'Android, vu de Rust : lire, écrire et effacer un secret par sa clé. La page n'y a pas accès ; la
// passerelle Nextcloud (src-tauri/src/coffre.rs) l'appelle. Le même module Kotlin enregistre aussi un fichier dans
// Téléchargements (FichiersPlugin.kt), pour la passerelle des fichiers (src-tauri/src/fichiers.rs), et règle les
// icônes des barres du système (AffichagePlugin.kt), pour la commande de l'affichage (src-tauri/src/affichage.rs). Sur
// les autres systèmes, les extensions s'installent sans rien faire : le coffre y est celui du système, la page
// télécharge elle-même, et il n'y a pas de barres à régler.
//
// Trois modules Kotlin, donc trois extensions Tauri : Tauri ne garde qu'un module par nom d'extension (dans son
// PluginManager.kt, `plugins[name] = handle`). Enregistrés tous les trois sous le seul nom « coffre », le dernier
// remplaçait les deux autres : ni le coffre ni le téléchargement ne répondaient sur le téléphone (essais du
// 4 décembre 2026). Un module nouveau prend sa propre extension, avec son nom dans NOMS.

use tauri::plugin::{Builder, TauriPlugin};
use tauri::Runtime;

#[cfg(target_os = "android")]
mod android {
    use serde::{Deserialize, Serialize};
    use tauri::plugin::PluginHandle;
    use tauri::Runtime;

    /// L'identifiant du module Kotlin (android/src/main/java/CoffrePlugin.kt).
    pub const MODULE: &str = "io.github.auborddulit.densitron.coffre";

    #[derive(Serialize)]
    struct Cle<'a> {
        cle: &'a str,
    }

    #[derive(Serialize)]
    struct Ecriture<'a> {
        cle: &'a str,
        valeur: &'a str,
    }

    #[derive(Serialize)]
    struct Fichier<'a> {
        nom: &'a str,
        texte: &'a str,
    }

    #[derive(Serialize)]
    struct Barres {
        foncees: bool,
    }

    #[derive(Deserialize)]
    struct Enregistre {
        dossier: String,
    }

    #[derive(Deserialize)]
    struct Lecture {
        #[serde(default)]
        valeur: Option<String>,
    }

    /// Le coffre, rangé dans l'état de l'appli par l'extension.
    pub struct Coffre<R: Runtime>(pub PluginHandle<R>);

    impl<R: Runtime> Coffre<R> {
        pub fn lire(&self, cle: &str) -> Result<Option<String>, String> {
            self.0.run_mobile_plugin::<Lecture>("lire", Cle { cle }).map(|l| l.valeur).map_err(|e| e.to_string())
        }

        pub fn ecrire(&self, cle: &str, valeur: &str) -> Result<(), String> {
            self.0.run_mobile_plugin::<serde_json::Value>("ecrire", Ecriture { cle, valeur }).map(|_| ()).map_err(|e| e.to_string())
        }

        pub fn effacer(&self, cle: &str) -> Result<(), String> {
            self.0.run_mobile_plugin::<serde_json::Value>("effacer", Cle { cle }).map(|_| ()).map_err(|e| e.to_string())
        }
    }

    /// L'enregistrement dans Téléchargements, rangé dans l'état de l'appli par l'extension.
    pub struct Fichiers<R: Runtime>(pub PluginHandle<R>);

    impl<R: Runtime> Fichiers<R> {
        /// Enregistre le fichier ; rend le dossier où il se trouve.
        pub fn telecharger(&self, nom: &str, texte: &str) -> Result<String, String> {
            self.0.run_mobile_plugin::<Enregistre>("telecharger", Fichier { nom, texte }).map(|e| e.dossier).map_err(|e| e.to_string())
        }
    }

    /// Les barres du système, rangées dans l'état de l'appli par l'extension.
    pub struct Affichage<R: Runtime>(pub PluginHandle<R>);

    impl<R: Runtime> Affichage<R> {
        /// Icônes foncées (fond clair) ou claires (fond sombre), pour la barre d'état et la barre de navigation.
        pub fn barres(&self, foncees: bool) -> Result<(), String> {
            self.0.run_mobile_plugin::<serde_json::Value>("barres", Barres { foncees }).map(|_| ()).map_err(|e| e.to_string())
        }
    }
}

#[cfg(target_os = "android")]
pub use android::{Affichage, Coffre, Fichiers};

/// Les noms des trois extensions : un par module Kotlin, tous différents (un essai de la coquille le vérifie).
pub const NOM_COFFRE: &str = "coffre";
pub const NOM_FICHIERS: &str = "coffre-fichiers";
pub const NOM_AFFICHAGE: &str = "coffre-affichage";
pub const NOMS: [&str; 3] = [NOM_COFFRE, NOM_FICHIERS, NOM_AFFICHAGE];

/// Le coffre (CoffrePlugin.kt) : le mot de passe d'application, chiffré par le Keystore.
pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new(NOM_COFFRE)
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            {
                use tauri::Manager;
                _app.manage(android::Coffre(_api.register_android_plugin(android::MODULE, "CoffrePlugin")?));
            }
            Ok(())
        })
        .build()
}

/// L'enregistrement d'un fichier dans Téléchargements (FichiersPlugin.kt).
pub fn fichiers<R: Runtime>() -> TauriPlugin<R> {
    Builder::new(NOM_FICHIERS)
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            {
                use tauri::Manager;
                _app.manage(android::Fichiers(_api.register_android_plugin(android::MODULE, "FichiersPlugin")?));
            }
            Ok(())
        })
        .build()
}

/// La taille du texte du téléphone, reprise par la WebView au chargement, et les icônes des barres du système
/// (AffichagePlugin.kt).
pub fn affichage<R: Runtime>() -> TauriPlugin<R> {
    Builder::new(NOM_AFFICHAGE)
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            {
                use tauri::Manager;
                _app.manage(android::Affichage(_api.register_android_plugin(android::MODULE, "AffichagePlugin")?));
            }
            Ok(())
        })
        .build()
}
