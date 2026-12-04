// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le coffre d'Android (demande 6b). Une clé AES de 256 bits naît dans le Keystore d'Android et n'en sort jamais ; elle
// chiffre le secret (AES-GCM), et le texte chiffré se range dans les préférences privées de l'appli. Si la clé a
// disparu (appli réinstallée, sauvegarde restaurée sur un autre téléphone), le secret illisible est effacé et l'appli
// le redemande.

package io.github.auborddulit.densitron.coffre

import android.app.Activity
import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

@InvokeArg
class CleArgs {
    lateinit var cle: String
}

@InvokeArg
class EcritureArgs {
    lateinit var cle: String
    lateinit var valeur: String
}

@TauriPlugin
class CoffrePlugin(private val activity: Activity) : Plugin(activity) {
    private val alias = "densitron-coffre"
    private val chiffrement = "AES/GCM/NoPadding"

    private fun preferences() = activity.applicationContext.getSharedPreferences("densitron-coffre", Context.MODE_PRIVATE)

    private fun cleDuKeystore(): SecretKey {
        val keystore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (keystore.getEntry(alias, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }
        val generateur = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generateur.init(
            KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
        )
        return generateur.generateKey()
    }

    @Command
    fun ecrire(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(EcritureArgs::class.java)
            val c = Cipher.getInstance(chiffrement)
            c.init(Cipher.ENCRYPT_MODE, cleDuKeystore())
            val chiffre = c.doFinal(args.valeur.toByteArray(Charsets.UTF_8))
            val texte = Base64.encodeToString(c.iv, Base64.NO_WRAP) + ":" + Base64.encodeToString(chiffre, Base64.NO_WRAP)
            preferences().edit().putString(args.cle, texte).apply()
            invoke.resolve()
        } catch (e: Exception) {
            invoke.reject("coffre : " + (e.message ?: e.javaClass.simpleName))
        }
    }

    @Command
    fun lire(invoke: Invoke) {
        val reponse = JSObject()
        try {
            val args = invoke.parseArgs(CleArgs::class.java)
            val texte = preferences().getString(args.cle, null)
            if (texte != null) {
                try {
                    val morceaux = texte.split(":")
                    val iv = Base64.decode(morceaux[0], Base64.NO_WRAP)
                    val chiffre = Base64.decode(morceaux[1], Base64.NO_WRAP)
                    val c = Cipher.getInstance(chiffrement)
                    c.init(Cipher.DECRYPT_MODE, cleDuKeystore(), GCMParameterSpec(128, iv))
                    reponse.put("valeur", String(c.doFinal(chiffre), Charsets.UTF_8))
                } catch (e: Exception) {
                    // Illisible : la clé n'est plus la même. On l'efface ; l'appli redemandera le mot de passe.
                    preferences().edit().remove(args.cle).apply()
                }
            }
            invoke.resolve(reponse)
        } catch (e: Exception) {
            invoke.reject("coffre : " + (e.message ?: e.javaClass.simpleName))
        }
    }

    @Command
    fun effacer(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(CleArgs::class.java)
            preferences().edit().remove(args.cle).apply()
            invoke.resolve()
        } catch (e: Exception) {
            invoke.reject("coffre : " + (e.message ?: e.javaClass.simpleName))
        }
    }
}
