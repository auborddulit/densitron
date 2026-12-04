// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Déclare le module Android de l'extension. Aucune commande n'est offerte à la page : seule la passerelle Rust de
// Densitron appelle le coffre.

fn main() {
    tauri_plugin::Builder::new(&[]).android_path("android").build();
}
