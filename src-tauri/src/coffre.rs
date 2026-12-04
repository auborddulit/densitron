// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le coffre du système, où dort le mot de passe d'application du Nextcloud (demande 6b, cahier « Sécurité et
// authentification ») : le Keystore d'Android (extension tauri-plugin-coffre, en Kotlin), le Secret Service sur Linux
// (trousseau de GNOME ou de KDE), le Trousseau sur macOS, le Gestionnaire d'identification sur Windows.
//
// Sans coffre (un Linux sans Secret Service, par exemple), rien ne s'écrit ailleurs : l'appli redemande le mot de
// passe à chaque lancement (décidé le 3 décembre 2026).

use tauri::{AppHandle, Runtime};

/// Le nom sous lequel Densitron range ses secrets dans le coffre du système.
#[cfg(not(target_os = "android"))]
const SERVICE: &str = "Densitron";

/// La clé d'un mot de passe d'application : le compte et le serveur, « alix@cloud.exemple.test ».
pub fn cle(utilisateur: &str, hote: &str) -> String {
    format!("{utilisateur}@{hote}")
}

#[cfg(target_os = "android")]
pub fn lire<R: Runtime>(app: &AppHandle<R>, cle: &str) -> Result<Option<String>, String> {
    use tauri::Manager;
    app.try_state::<tauri_plugin_coffre::Coffre<R>>().ok_or("coffre absent")?.lire(cle)
}

#[cfg(target_os = "android")]
pub fn ecrire<R: Runtime>(app: &AppHandle<R>, cle: &str, valeur: &str) -> Result<(), String> {
    use tauri::Manager;
    app.try_state::<tauri_plugin_coffre::Coffre<R>>().ok_or("coffre absent")?.ecrire(cle, valeur)
}

#[cfg(target_os = "android")]
pub fn effacer<R: Runtime>(app: &AppHandle<R>, cle: &str) -> Result<(), String> {
    use tauri::Manager;
    app.try_state::<tauri_plugin_coffre::Coffre<R>>().ok_or("coffre absent")?.effacer(cle)
}

#[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
fn entree(cle: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(SERVICE, cle).map_err(|e| e.to_string())
}

#[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
pub fn lire<R: Runtime>(_app: &AppHandle<R>, cle: &str) -> Result<Option<String>, String> {
    match entree(cle)?.get_password() {
        Ok(v) => Ok(Some(v)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
pub fn ecrire<R: Runtime>(_app: &AppHandle<R>, cle: &str, valeur: &str) -> Result<(), String> {
    entree(cle)?.set_password(valeur).map_err(|e| e.to_string())
}

#[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
pub fn effacer<R: Runtime>(_app: &AppHandle<R>, cle: &str) -> Result<(), String> {
    match entree(cle)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

// iOS et les autres : pas encore de coffre ; le mot de passe est redemandé à chaque lancement.
#[cfg(not(any(target_os = "android", target_os = "linux", target_os = "macos", target_os = "windows")))]
pub fn lire<R: Runtime>(_app: &AppHandle<R>, _cle: &str) -> Result<Option<String>, String> {
    Err("pas de coffre sur ce système".into())
}

#[cfg(not(any(target_os = "android", target_os = "linux", target_os = "macos", target_os = "windows")))]
pub fn ecrire<R: Runtime>(_app: &AppHandle<R>, _cle: &str, _valeur: &str) -> Result<(), String> {
    Err("pas de coffre sur ce système".into())
}

#[cfg(not(any(target_os = "android", target_os = "linux", target_os = "macos", target_os = "windows")))]
pub fn effacer<R: Runtime>(_app: &AppHandle<R>, _cle: &str) -> Result<(), String> {
    Ok(())
}

#[cfg(test)]
mod essais {
    #[test]
    fn la_cle_d_un_secret_nomme_le_compte_et_le_serveur() {
        assert_eq!(super::cle("alix", "cloud.exemple.test"), "alix@cloud.exemple.test");
    }

    /// Tauri ne garde qu'un module Kotlin par nom d'extension : deux modules sous un même nom, et le premier ne
    /// répond plus (essais du 4 décembre 2026 : ni coffre ni téléchargement sur le téléphone).
    #[test]
    fn chaque_module_android_a_sa_propre_extension() {
        let noms = tauri_plugin_coffre::NOMS;
        for (i, nom) in noms.iter().enumerate() {
            assert!(!nom.is_empty());
            assert!(!noms[..i].contains(nom), "deux modules sous le nom « {nom} »");
        }
        assert_eq!(noms, [tauri_plugin_coffre::NOM_COFFRE, tauri_plugin_coffre::NOM_FICHIERS, tauri_plugin_coffre::NOM_AFFICHAGE]);
    }
}
