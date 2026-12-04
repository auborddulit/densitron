// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Construction Android (ticket n° 89) : un serveur de téléchargement qui refuse une demande (« Too Many Requests »,
// « Could not GET ») fait échouer Gradle sans que le code soit en cause. On lance alors la commande une seconde fois,
// une minute plus tard, et une seule. Tout autre échec reste un échec immédiat, avec son code de sortie.
//
// Lancer : `node outils/reessayer.ts <commande> [arguments…]`. Le journal de la commande passe tel quel.

import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

/** Ce que dit un journal quand un téléchargement a été refusé. */
const REFUS = [/Too Many Requests/i, /Could not GET/i];

/** Une minute, entre le premier essai et le second. */
export const ATTENTE_MS = 60_000;

/** L'échec vient-il d'un téléchargement refusé ? */
export function telechargementRefuse(journal: string): boolean {
  return REFUS.some((motif) => motif.test(journal));
}

/** Lance la commande, fait passer son journal, et rend son code de sortie avec ce qu'elle a écrit. */
function lancerUneFois(commande: string, args: string[]): Promise<{ code: number; journal: string }> {
  return new Promise((resolve) => {
    const enfant = spawn(commande, args, { stdio: ["inherit", "pipe", "pipe"] });
    const morceaux: string[] = [];
    enfant.stdout.on("data", (d: Buffer) => {
      process.stdout.write(d);
      morceaux.push(d.toString("utf8"));
    });
    enfant.stderr.on("data", (d: Buffer) => {
      process.stderr.write(d);
      morceaux.push(d.toString("utf8"));
    });
    enfant.on("error", (erreur) => {
      morceaux.push(String(erreur));
      resolve({ code: 127, journal: morceaux.join("") });
    });
    // Arrêtée par un signal, la commande n'a pas de code : c'est un échec.
    enfant.on("close", (code) => resolve({ code: code ?? 1, journal: morceaux.join("") }));
  });
}

/** Lance la commande ; sur un téléchargement refusé, attend puis la relance une fois. Rend le code de sortie. */
export async function lancerAvecUnSecondEssai(commande: string, args: string[], attenteMs = ATTENTE_MS): Promise<number> {
  const premier = await lancerUneFois(commande, args);
  if (premier.code === 0) return 0;
  if (!telechargementRefuse(premier.journal)) return premier.code;
  console.log(`::warning::Téléchargement refusé par un serveur : nouvel essai dans ${Math.round(attenteMs / 1000)} s, le seul.`);
  await new Promise((r) => setTimeout(r, attenteMs));
  const second = await lancerUneFois(commande, args);
  return second.code;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [commande, ...args] = process.argv.slice(2);
  if (!commande) {
    console.error("Usage : node outils/reessayer.ts <commande> [arguments…]");
    process.exit(2);
  }
  process.exitCode = await lancerAvecUnSecondEssai(commande, args);
}
