// SPDX-License-Identifier: AGPL-3.0-or-later
//
// L'appli de bureau (décidé le 3 décembre 2026) : sur l'ordinateur, Densitron s'ouvre par défaut dans un onglet du
// navigateur, à côté des autres outils, servi par le relais local (relais.rs) ; l'appli n'a pas de fenêtre à elle et reste en
// arrière-plan, avec une icône dans la barre du système : « Ouvrir Densitron », « Ouvrir dans une fenêtre »,
// « Quitter ». En secours, Réglages › « Sur l'ordinateur » la fait s'ouvrir dans une fenêtre, comme avant. Lancée une
// seconde fois, elle rouvre l'onglet de celle qui tourne, et s'arrête. Le téléphone garde sa fenêtre.
//
// Le choix vit dans le dossier de configuration de l'appli (« mode-bureau ») : il doit se lire avant que la page
// existe.

use std::sync::atomic::{AtomicBool, Ordering};

use tauri::{AppHandle, Manager, Wry};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    Onglet,
    Fenetre,
}

impl Mode {
    pub fn lire(texte: &str) -> Mode {
        if texte.trim() == "fenetre" { Mode::Fenetre } else { Mode::Onglet }
    }
    pub fn nom(self) -> &'static str {
        match self {
            Mode::Onglet => "onglet",
            Mode::Fenetre => "fenetre",
        }
    }
}

/// Vrai quand l'appli tourne sans fenêtre (mode onglet) : fermer une fenêtre ouverte en secours ne l'arrête pas.
static EN_ONGLET: AtomicBool = AtomicBool::new(false);

pub fn en_onglet() -> bool {
    EN_ONGLET.load(Ordering::Relaxed)
}

fn fichier(app: &AppHandle<Wry>) -> Option<std::path::PathBuf> {
    app.path().app_config_dir().ok().map(|d| d.join("mode-bureau"))
}

pub fn lire_mode(app: &AppHandle<Wry>) -> Mode {
    fichier(app).and_then(|f| std::fs::read_to_string(f).ok()).map_or(Mode::Onglet, |t| Mode::lire(&t))
}

/// Ouvre la fenêtre de l'appli, ou la ramène devant si elle existe.
pub fn ouvrir_fenetre(app: &AppHandle<Wry>) -> tauri::Result<()> {
    if let Some(f) = app.get_webview_window("main") {
        f.show()?;
        f.set_focus()?;
        return Ok(());
    }
    let config = app.config().app.windows.first().cloned().ok_or(tauri::Error::WindowNotFound)?;
    tauri::WebviewWindowBuilder::from_config(app, &config)?.build()?;
    Ok(())
}

/// Ouvre Densitron dans un onglet du navigateur, par le relais.
pub fn ouvrir_onglet(app: &AppHandle<Wry>) -> bool {
    use tauri_plugin_opener::OpenerExt;
    crate::relais::adresse_onglet(&[]).is_some_and(|a| app.opener().open_url(a, None::<&str>).is_ok())
}

/// Au lancement, sur l'ordinateur. Rend faux si une autre copie tournait déjà : celle-ci rouvre son onglet et s'arrête.
#[cfg(desktop)]
pub fn demarrer(app: &AppHandle<Wry>) -> bool {
    if let Some(port) = crate::relais::relais_deja_lance() {
        use tauri_plugin_opener::OpenerExt;
        if let Ok(jeton) = crate::relais::jeton(app) {
            let _ = app.opener().open_url(format!("http://127.0.0.1:{port}/#jeton={jeton}"), None::<&str>);
        }
        return false;
    }
    crate::relais::demarrer(app.clone());
    let mode = lire_mode(app);
    // Sans relais (ports pris), pas d'onglet possible : la fenêtre, comme avant.
    if mode == Mode::Onglet && crate::relais::adresse_onglet(&[]).is_some() {
        EN_ONGLET.store(true, Ordering::Relaxed);
        let _ = icone(app);
        if !ouvrir_onglet(app) {
            let _ = ouvrir_fenetre(app);
        }
    } else {
        let _ = icone(app);
        let _ = ouvrir_fenetre(app);
    }
    true
}

/// L'icône dans la barre du système, et son menu.
#[cfg(desktop)]
fn icone(app: &AppHandle<Wry>) -> tauri::Result<()> {
    use tauri::menu::{Menu, MenuItem};
    use tauri::tray::TrayIconBuilder;
    let ouvrir = MenuItem::with_id(app, "ouvrir", "Ouvrir Densitron dans le navigateur", true, None::<&str>)?;
    let fenetre = MenuItem::with_id(app, "fenetre", "Ouvrir dans une fenêtre", true, None::<&str>)?;
    let quitter = MenuItem::with_id(app, "quitter", "Quitter Densitron", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&ouvrir, &fenetre, &quitter])?;
    let mut b = TrayIconBuilder::with_id("densitron").menu(&menu).tooltip("Densitron");
    if let Some(i) = app.default_window_icon() {
        b = b.icon(i.clone());
    }
    b.on_menu_event(|app, e| match e.id().as_ref() {
        "ouvrir" => {
            if !ouvrir_onglet(app) {
                let _ = ouvrir_fenetre(app);
            }
        }
        "fenetre" => {
            let _ = ouvrir_fenetre(app);
        }
        "quitter" => app.exit(0),
        _ => {}
    })
    .build(app)?;
    Ok(())
}

/// Le choix de l'ordinateur : « onglet » ou « fenetre » ; vide sur le téléphone, qui n'en a pas.
#[tauri::command]
pub fn bureau_mode(app: AppHandle<Wry>) -> String {
    if cfg!(desktop) { lire_mode(&app).nom().to_string() } else { String::new() }
}

/// Change le choix ; il vaut au prochain lancement.
#[tauri::command]
pub fn bureau_choisir(app: AppHandle<Wry>, mode: String) -> Result<(), String> {
    if mode != "onglet" && mode != "fenetre" {
        return Err("requete: mode inconnu".into());
    }
    let f = fichier(&app).ok_or("requete: dossier de configuration introuvable")?;
    if let Some(d) = f.parent() {
        std::fs::create_dir_all(d).map_err(|e| e.to_string())?;
    }
    std::fs::write(f, mode).map_err(|e| e.to_string())
}

/// Quitter l'appli de bureau (et donc le relais) : pour un bureau sans icônes dans sa barre.
#[tauri::command]
pub fn bureau_quitter(app: AppHandle<Wry>) {
    // La réponse part d'abord ; l'appli s'arrête juste après.
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(300));
        app.exit(0);
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn l_onglet_est_le_mode_par_defaut() {
        assert_eq!(Mode::lire(""), Mode::Onglet);
        assert_eq!(Mode::lire("n'importe quoi"), Mode::Onglet);
        assert_eq!(Mode::lire("fenetre\n"), Mode::Fenetre);
        assert_eq!(Mode::lire(Mode::Fenetre.nom()), Mode::Fenetre);
    }
}

// ── La connexion commune à la fenêtre et à l'onglet ──────────────────────────────────────────────────────────────
// Sur l'ordinateur, la fenêtre et l'onglet du navigateur ont chacun leur mémoire. Leur connexion (adresse, compte,
// dossier : rien de secret, le mot de passe reste dans le coffre) est gardée aussi ici, dans connexion-bureau.json,
// pour que l'un suive l'autre : chacun la relit au démarrage et avant chaque synchronisation, et l'écrit quand il la
// change (décidé le 3 décembre 2026).

#[derive(serde::Serialize, serde::Deserialize, Clone, PartialEq, Debug)]
pub struct ConnexionBureau {
    pub adresse: String,
    pub utilisateur: String,
    pub dossier: String,
}

/// Ce que la page apprend : `connue` faux si le fichier n'existe pas encore (rien n'a été écrit) ; sinon la connexion,
/// ou rien après une déconnexion.
#[derive(serde::Serialize, PartialEq, Debug)]
pub struct LueBureau {
    pub connue: bool,
    pub connexion: Option<ConnexionBureau>,
}

/// Une connexion acceptable : une adresse HTTPS, un compte, un dossier sans « .. » ni caractère de contrôle.
pub fn verifier_connexion(c: &ConnexionBureau) -> Result<(), String> {
    let propre = |t: &str| !t.chars().any(char::is_control);
    if !c.adresse.starts_with("https://") || c.adresse.len() > 300 || !propre(&c.adresse) {
        return Err("requete: adresse refusée".into());
    }
    if c.utilisateur.is_empty() || c.utilisateur.len() > 200 || !propre(&c.utilisateur) {
        return Err("requete: compte refusé".into());
    }
    if c.dossier.len() > 500 || !propre(&c.dossier) || c.dossier.split('/').any(|m| m == "..") {
        return Err("requete: dossier refusé".into());
    }
    Ok(())
}

/// Le contenu du fichier ; un fichier illisible vaut « rien de connu », pour qu'une page le réécrive.
pub fn lire_connexion_texte(texte: Option<&str>) -> LueBureau {
    #[derive(serde::Deserialize)]
    struct Fichier {
        connexion: Option<ConnexionBureau>,
    }
    match texte.map(serde_json::from_str::<Fichier>) {
        Some(Ok(f)) => {
            let connexion = f.connexion.filter(|c| verifier_connexion(c).is_ok());
            LueBureau { connue: true, connexion }
        }
        _ => LueBureau { connue: false, connexion: None },
    }
}

pub fn ecrire_connexion_texte(c: &Option<ConnexionBureau>) -> String {
    serde_json::json!({ "connexion": c }).to_string()
}

fn fichier_connexion(app: &AppHandle<Wry>) -> Option<std::path::PathBuf> {
    app.path().app_config_dir().ok().map(|d| d.join("connexion-bureau.json"))
}

#[tauri::command]
pub fn bureau_connexion_lire(app: AppHandle<Wry>) -> LueBureau {
    if !cfg!(desktop) {
        return LueBureau { connue: false, connexion: None };
    }
    let texte = fichier_connexion(&app).and_then(|f| std::fs::read_to_string(f).ok());
    lire_connexion_texte(texte.as_deref())
}

#[tauri::command]
pub fn bureau_connexion_garder(app: AppHandle<Wry>, connexion: Option<ConnexionBureau>) -> Result<(), String> {
    if !cfg!(desktop) {
        return Ok(());
    }
    if let Some(c) = &connexion {
        verifier_connexion(c)?;
    }
    let f = fichier_connexion(&app).ok_or("requete: dossier de configuration introuvable")?;
    if let Some(d) = f.parent() {
        std::fs::create_dir_all(d).map_err(|e| e.to_string())?;
    }
    std::fs::write(f, ecrire_connexion_texte(&connexion)).map_err(|e| e.to_string())
}

#[cfg(test)]
mod essais_connexion {
    use super::*;

    fn c(dossier: &str) -> ConnexionBureau {
        ConnexionBureau { adresse: "https://cloud.exemple.test".into(), utilisateur: "alix".into(), dossier: dossier.into() }
    }

    #[test]
    fn la_connexion_commune_se_relit_telle_qu_elle_a_ete_ecrite() {
        let ecrite = Some(c("Cave/Densitron"));
        assert_eq!(lire_connexion_texte(Some(&ecrire_connexion_texte(&ecrite))), LueBureau { connue: true, connexion: ecrite });
        // Après une déconnexion : connue, mais vide ; sans fichier, ou illisible : rien de connu.
        assert_eq!(lire_connexion_texte(Some(&ecrire_connexion_texte(&None))), LueBureau { connue: true, connexion: None });
        assert_eq!(lire_connexion_texte(None), LueBureau { connue: false, connexion: None });
        assert_eq!(lire_connexion_texte(Some("pas du json")), LueBureau { connue: false, connexion: None });
    }

    #[test]
    fn une_connexion_bizarre_est_refusee() {
        assert!(verifier_connexion(&c("")).is_ok());
        assert!(verifier_connexion(&c("Brassage/../../etc")).is_err());
        assert!(verifier_connexion(&c("a\nb")).is_err());
        assert!(verifier_connexion(&ConnexionBureau { adresse: "http://cloud.exemple.test".into(), ..c("") }).is_err());
        assert!(verifier_connexion(&ConnexionBureau { utilisateur: String::new(), ..c("") }).is_err());
        // Un fichier qui porterait une connexion bizarre ne la rend pas.
        let mauvais = r#"{"connexion":{"adresse":"http://x","utilisateur":"a","dossier":""}}"#;
        assert_eq!(lire_connexion_texte(Some(mauvais)), LueBureau { connue: true, connexion: None });
    }
}
