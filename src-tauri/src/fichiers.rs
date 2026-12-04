// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Télécharger un fichier fabriqué par la page (.beerjson, .md, .xml) là où la page ne le peut pas : sur Android, la
// WebView ignore les liens de téléchargement (retours de test du 3 décembre 2026). Le fichier s'y enregistre dans
// Téléchargements/Densitron par le module Kotlin (coffre/android/…/FichiersPlugin.kt). Ailleurs, la page télécharge
// elle-même : la commande répond seulement qu'il faut passer par le lien.
//
// Aussi étroite que les autres passerelles : un nom court, sans dossier, avec une des trois extensions ; un texte de
// quelques mégaoctets au plus. Rien d'autre ne s'écrit nulle part.

use serde::Serialize;

/// Les extensions que l'appli fabrique.
pub const EXTENSIONS: [&str; 3] = [".beerjson", ".md", ".xml"];
/// Un fichier plus grand est refusé : une recette pèse quelques dizaines de kilooctets.
pub const TAILLE_MAX: usize = 5 * 1024 * 1024;

/// Ce que la page apprend : où le fichier est allé, ou qu'elle doit télécharger elle-même.
#[derive(Serialize, Debug, PartialEq)]
#[serde(tag = "par", rename_all = "lowercase")]
pub enum Reponse {
    /// L'appli a enregistré le fichier dans ce dossier (Android seulement : ailleurs, la réponse n'est jamais celle-là).
    #[cfg_attr(not(target_os = "android"), allow(dead_code))]
    Appli { dossier: String },
    /// La page télécharge elle-même, par son lien.
    Page,
}

/// Le nom est-il permis : court, une des trois extensions, ni dossier ni caractère bizarre ?
pub fn verifier(nom: &str, texte: &str) -> Result<(), String> {
    let permis = |c: char| c.is_alphanumeric() || matches!(c, '-' | '_' | '.' | ' ' | '(' | ')');
    if nom.is_empty() || nom.chars().count() > 120 || !nom.chars().all(permis) || nom.starts_with('.') || nom.contains("..") {
        return Err(format!("requete: nom de fichier refusé : {nom}"));
    }
    if !EXTENSIONS.iter().any(|e| nom.to_lowercase().ends_with(e)) {
        return Err(format!("requete: extension refusée : {nom}"));
    }
    if texte.len() > TAILLE_MAX {
        return Err("requete: fichier trop gros".into());
    }
    Ok(())
}

#[tauri::command]
pub async fn fichier_telecharger<R: tauri::Runtime>(app: tauri::AppHandle<R>, nom: String, texte: String) -> Result<Reponse, String> {
    verifier(&nom, &texte)?;
    #[cfg(target_os = "android")]
    {
        use tauri::Manager;
        let f = app.try_state::<tauri_plugin_coffre::Fichiers<R>>().ok_or("android: module des fichiers absent")?;
        return f.telecharger(&nom, &texte).map(|dossier| Reponse::Appli { dossier });
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = app;
        Ok(Reponse::Page)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn seuls_les_fichiers_de_l_appli_s_enregistrent() {
        assert!(verifier("oatmeal-stout-v2.beerjson", "{}").is_ok());
        assert!(verifier("Oatmeal Stout.md", "# x").is_ok());
        assert!(verifier("oatmeal-stout.xml", "<x/>").is_ok());
        assert!(verifier("bière-d’été.beerjson", "{}").is_err(), "l'apostrophe typographique n'est pas un caractère permis");
        assert!(verifier("biere-d-ete.beerjson", "{}").is_ok());
        for mauvais in ["", ".beerjson", "../../etc/passwd.md", "dossier/recette.md", "recette.exe", "recette.md.sh", "a\\b.md", "x\n.md", "..md"] {
            assert!(verifier(mauvais, "").is_err(), "refusé : {mauvais:?}");
        }
        assert!(verifier(&format!("{}.md", "a".repeat(200)), "").is_err());
        assert!(verifier("gros.md", &"x".repeat(TAILLE_MAX + 1)).is_err());
    }

    #[test]
    fn la_page_apprend_ou_est_alle_le_fichier() {
        assert_eq!(serde_json::to_string(&Reponse::Page).unwrap(), r#"{"par":"page"}"#);
        assert_eq!(serde_json::to_string(&Reponse::Appli { dossier: "Téléchargements/Densitron".into() }).unwrap(), r#"{"par":"appli","dossier":"Téléchargements/Densitron"}"#);
    }
}
