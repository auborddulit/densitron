// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Télécharger un fichier sur Android (retours de test du 3 décembre 2026) : la WebView ignore les liens de
// téléchargement de la page. La passerelle Rust (src-tauri/src/fichiers.rs) passe ici le nom et le texte d'un fichier
// fabriqué par l'appli (.beerjson, .md, .xml), qui s'enregistre dans Téléchargements/Densitron, par le MediaStore
// d'Android 10 et plus récent : aucune permission à demander. Un nom déjà pris reçoit un numéro, rien n'est écrasé.

package io.github.auborddulit.densitron.coffre

import android.app.Activity
import android.content.ContentValues
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

@InvokeArg
class FichierArgs {
    lateinit var nom: String
    lateinit var texte: String
}

@TauriPlugin
class FichiersPlugin(private val activity: Activity) : Plugin(activity) {
    @Command
    fun telecharger(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(FichierArgs::class.java)
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
                invoke.reject("android: il faut Android 10 ou plus récent pour enregistrer dans Téléchargements.")
                return
            }
            // Un type générique : Android garde l'extension du nom (.beerjson, .md) au lieu d'en ajouter une.
            val valeurs = ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, args.nom)
                put(MediaStore.MediaColumns.MIME_TYPE, "application/octet-stream")
                put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Densitron")
            }
            val resolveur = activity.contentResolver
            val adresse = resolveur.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, valeurs)
                ?: throw IllegalStateException("Téléchargements refuse le fichier")
            val flux = resolveur.openOutputStream(adresse) ?: throw IllegalStateException("le fichier ne s'ouvre pas")
            flux.use { it.write(args.texte.toByteArray(Charsets.UTF_8)) }
            val reponse = JSObject()
            reponse.put("dossier", "Téléchargements/Densitron")
            invoke.resolve(reponse)
        } catch (e: Exception) {
            invoke.reject("android: " + (e.message ?: e.javaClass.simpleName))
        }
    }
}
