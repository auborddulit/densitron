// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Les icônes des barres du système d'Android (l'heure et la batterie en haut, les boutons en bas) suivent le thème
// affiché par Densitron, pas celui du téléphone (ticket 37, décidé le 4 décembre 2026) : foncées sur un thème clair,
// claires sur un thème sombre. La page calcule le choix (interface/apparence.ts, `iconesDesBarres`) ; le module Kotlin
// l'applique (coffre/android/…/AffichagePlugin.kt). Ailleurs, il n'y a pas de barres à régler : la commande répond
// sans rien faire.
//
// Aussi étroite que les autres : un seul booléen, rien d'autre ne se règle par là.

#[tauri::command]
pub async fn affichage_barres<R: tauri::Runtime>(app: tauri::AppHandle<R>, foncees: bool) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        use tauri::Manager;
        let a = app.try_state::<tauri_plugin_coffre::Affichage<R>>().ok_or("android: module de l'affichage absent")?;
        return a.barres(foncees);
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, foncees);
        Ok(())
    }
}
