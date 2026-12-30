// SPDX-License-Identifier: AGPL-3.0-or-later
//
// La coquille native de Densitron : sur le téléphone, une fenêtre qui affiche l'interface web ; sur l'ordinateur,
// un onglet du navigateur servi par le relais local, ou une fenêtre en secours (bureau.rs).
// Tout le métier vit dans l'interface (TypeScript) ; la coquille la lance, sur
// ordinateur comme sur téléphone, et lui prête la passerelle vers le Nextcloud
// (nextcloud.rs), que la page ne peut pas joindre elle-même, avec le coffre du
// système (coffre.rs) pour le mot de passe d'application, et la passerelle vers
// Hub'eau (hubeau.rs), pour l'eau de la commune. Sur l'ordinateur, le relais local
// (relais.rs) sert aussi l'interface à un onglet du navigateur.

mod affichage;
mod bureau;
mod coffre;
mod fichiers;
mod hubeau;
mod nextcloud;
mod relais;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let passerelle = nextcloud::Nextcloud::new().expect("Densitron n'a pas pu préparer la connexion au Nextcloud");
    let hubeau = hubeau::Hubeau::new().expect("Densitron n'a pas pu préparer la connexion à Hub'eau");
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::Builder::new().open_js_links_on_click(false).build())
        // Une extension par module Kotlin (coffre, fichiers, affichage : taille du texte et barres du système) : voir src-tauri/coffre/src/lib.rs.
        .plugin(tauri_plugin_coffre::init())
        .plugin(tauri_plugin_coffre::fichiers())
        .plugin(tauri_plugin_coffre::affichage())
        .manage(passerelle)
        .manage(hubeau)
        .setup(|app| {
            // Sur l'ordinateur : l'onglet du navigateur par le relais, ou la fenêtre en secours (bureau.rs). Lancée
            // une seconde fois, l'appli rouvre l'onglet de celle qui tourne, et s'arrête.
            #[cfg(desktop)]
            if !bureau::demarrer(app.handle()) {
                std::process::exit(0);
            }
            // Sur le téléphone : la fenêtre, toujours.
            #[cfg(mobile)]
            bureau::ouvrir_fenetre(app.handle())?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            nextcloud::nextcloud_reprendre,
            nextcloud::nextcloud_oublier,
            nextcloud::nextcloud_connexion_ouvrir,
            nextcloud::nextcloud_connexion_attendre,
            nextcloud::nextcloud_connexion_reprendre,
            nextcloud::nextcloud_connexion_annuler,
            nextcloud::nextcloud_requete,
            hubeau::hubeau_demander,
            fichiers::fichier_telecharger,
            affichage::affichage_barres,
            relais::relais_ouvrir,
            relais::relais_disponible,
            bureau::bureau_mode,
            bureau::bureau_choisir,
            bureau::bureau_quitter,
            bureau::bureau_connexion_lire,
            bureau::bureau_connexion_garder
        ])
        .build(tauri::generate_context!())
        .expect("Densitron n'a pas pu démarrer")
        .run(|_app, evenement| {
            // Sans fenêtre (mode onglet), fermer une fenêtre ouverte en secours n'arrête pas l'appli : seul
            // « Quitter » l'arrête.
            if let tauri::RunEvent::ExitRequested { api, code: None, .. } = evenement
                && bureau::en_onglet()
            {
                api.prevent_exit();
            }
        });
}
