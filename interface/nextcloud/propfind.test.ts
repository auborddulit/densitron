// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { test } from "node:test";
import { CORPS_PROPFIND, lireDossier } from "./propfind.ts";

// Une réponse comme celles de Nextcloud (préfixe d:, ETag entre guillemets, dossier en premier).
const NEXTCLOUD = `<?xml version="1.0"?>
<d:multistatus xmlns:d="DAV:" xmlns:s="http://sabredav.org/ns" xmlns:oc="http://owncloud.org/ns">
 <d:response><d:href>/remote.php/dav/files/alix/Brassage/recettes/essais/</d:href>
  <d:propstat><d:prop><d:getetag>&quot;6750f1d2a8c3e&quot;</d:getetag><d:resourcetype><d:collection/></d:resourcetype></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>
 <d:response><d:href>/remote.php/dav/files/alix/Brassage/recettes/essais/oatmeal-stout-91bc-v2.beerjson</d:href>
  <d:propstat><d:prop><d:getetag>&quot;a1b2c3&quot;</d:getetag><d:resourcetype/></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>
 <d:response><d:href>/remote.php/dav/files/alix/Brassage/recettes/essais/oatmeal-stout-91bc-v2%20(conflit%20t%C3%A9l%C3%A9phone%202026-12-03).beerjson</d:href>
  <d:propstat><d:prop><d:getetag>"d4e5"</d:getetag><d:resourcetype/></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat>
  <d:propstat><d:prop><oc:size/></d:prop><d:status>HTTP/1.1 404 Not Found</d:status></d:propstat></d:response>
 <d:response><d:href>/remote.php/dav/files/alix/Brassage/recettes/essais/vieux/</d:href>
  <d:propstat><d:prop><d:getetag>"f6"</d:getetag><d:resourcetype><d:collection/></d:resourcetype></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>
</d:multistatus>`;

test("une réponse PROPFIND de Nextcloud se lit : nom décodé, dossier ou fichier, ETag sans guillemets, sans le dossier lui-même", () => {
  assert.deepEqual(lireDossier(NEXTCLOUD, "Brassage/recettes/essais/"), [
    { nom: "oatmeal-stout-91bc-v2.beerjson", dossier: false, etag: "a1b2c3", modifie: null },
    { nom: "oatmeal-stout-91bc-v2 (conflit téléphone 2026-12-03).beerjson", dossier: false, etag: "d4e5", modifie: null },
    { nom: "vieux", dossier: true, etag: "f6", modifie: null },
  ]);
});

test("le préfixe des balises importe peu, une adresse complète aussi ; une entrée illisible est laissée de côté", () => {
  const autre = `<D:multistatus xmlns:D="DAV:"><D:response><D:href>https://cloud.exemple.test/remote.php/dav/files/alix/recettes/brouillons/</D:href><D:propstat><D:prop><D:resourcetype><D:collection/></D:resourcetype></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>
  <D:response><D:href>https://cloud.exemple.test/remote.php/dav/files/alix/recettes/brouillons/a-0001.beerjson</D:href><D:propstat><D:prop><D:getetag>W/"x9"</D:getetag><D:resourcetype/></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>
  <D:response><D:href>/remote.php/dav/files/alix/recettes/brouillons/%E0%A4%A.beerjson</D:href></D:response></D:multistatus>`;
  assert.deepEqual(lireDossier(autre, "recettes/brouillons/"), [{ nom: "a-0001.beerjson", dossier: false, etag: "x9", modifie: null }]);
  assert.deepEqual(lireDossier("pas du xml", "a/"), []);
});

test("la date de modification (getlastmodified) se lit en millisecondes ; absente ou illisible, elle vaut null", () => {
  const fichier = (nom: string, date: string) => `<d:response><d:href>/remote.php/dav/files/alix/recettes/essais/${nom}</d:href><d:propstat><d:prop>${date}<d:getetag>"e1"</d:getetag><d:resourcetype/></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`;
  const xml = `<d:multistatus xmlns:d="DAV:">${fichier("a.beerjson", "<d:getlastmodified>Fri, 04 Dec 2026 12:00:00 GMT</d:getlastmodified>")}${fichier("b.beerjson", "")}${fichier("c.beerjson", "<d:getlastmodified>bientôt</d:getlastmodified>")}</d:multistatus>`;
  assert.deepEqual(lireDossier(xml, "recettes/essais/").map((x) => x.modifie), [Date.UTC(2026, 11, 4, 12, 0, 0), null, null]);
  assert.match(CORPS_PROPFIND, /<d:getetag\/><d:getlastmodified\/><d:resourcetype\/>/);
});
