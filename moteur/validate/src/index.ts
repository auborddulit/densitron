/**
 * BeerJSON 2.x validator.
 *
 * Wraps Ajv with the 20 official BeerJSON schema files and exposes a
 * single `validateBeerJson` function. Schemas are imported at module load
 * so the validator is ready to call synchronously.
 *
 * Densitron: the schemas come from the official npm package
 * @beerjson/beerjson 1.0.2 (MIT), copied into ../schemas, instead of
 * Werb's `vendor/beerjson/` submodule. Static JSON imports replace
 * Vite's import.meta.glob, so the module runs under plain Node too.
 */

import AjvModule, { type ErrorObject } from "ajv";
import schema_beer from "../schemas/beer.json" with { type: "json" };
import schema_boil from "../schemas/boil.json" with { type: "json" };
import schema_boil_step from "../schemas/boil_step.json" with { type: "json" };
import schema_culture from "../schemas/culture.json" with { type: "json" };
import schema_equipment from "../schemas/equipment.json" with { type: "json" };
import schema_fermentable from "../schemas/fermentable.json" with { type: "json" };
import schema_fermentation from "../schemas/fermentation.json" with { type: "json" };
import schema_fermentation_step from "../schemas/fermentation_step.json" with { type: "json" };
import schema_hop from "../schemas/hop.json" with { type: "json" };
import schema_mash from "../schemas/mash.json" with { type: "json" };
import schema_mash_step from "../schemas/mash_step.json" with { type: "json" };
import schema_measureable_units from "../schemas/measureable_units.json" with { type: "json" };
import schema_misc from "../schemas/misc.json" with { type: "json" };
import schema_packaging from "../schemas/packaging.json" with { type: "json" };
import schema_packaging_graphic from "../schemas/packaging_graphic.json" with { type: "json" };
import schema_packaging_vessel from "../schemas/packaging_vessel.json" with { type: "json" };
import schema_recipe from "../schemas/recipe.json" with { type: "json" };
import schema_style from "../schemas/style.json" with { type: "json" };
import schema_timing from "../schemas/timing.json" with { type: "json" };
import schema_water from "../schemas/water.json" with { type: "json" };

// Densitron : les 20 schémas officiels BeerJSON (paquet npm @beerjson/beerjson 1.0.2,
// licence MIT, copiés dans ../schemas) sont importés un par un, à la place de
// l'import.meta.glob de Vite qu'employait Werb : le module marche ainsi sous Node
// comme dans l'interface.
const schemaFiles: ReadonlyArray<readonly [string, object]> = [
  ["beer.json", schema_beer],
  ["boil.json", schema_boil],
  ["boil_step.json", schema_boil_step],
  ["culture.json", schema_culture],
  ["equipment.json", schema_equipment],
  ["fermentable.json", schema_fermentable],
  ["fermentation.json", schema_fermentation],
  ["fermentation_step.json", schema_fermentation_step],
  ["hop.json", schema_hop],
  ["mash.json", schema_mash],
  ["mash_step.json", schema_mash_step],
  ["measureable_units.json", schema_measureable_units],
  ["misc.json", schema_misc],
  ["packaging.json", schema_packaging],
  ["packaging_graphic.json", schema_packaging_graphic],
  ["packaging_vessel.json", schema_packaging_vessel],
  ["recipe.json", schema_recipe],
  ["style.json", schema_style],
  ["timing.json", schema_timing],
  ["water.json", schema_water],
];

// Densitron : ajv est un module CommonJS. Sous Node, son import par défaut est
// l'objet du module, dont la propriété `default` porte la classe.
const Ajv = AjvModule.default;

const ajv = new Ajv({ allErrors: true, strict: false, allowUnionTypes: true });

// Register every BeerJSON schema under its filename so $refs like
// "measureable_units.json#/definitions/VolumeType" resolve.
for (const [filename, schema] of schemaFiles) {
  ajv.addSchema(schema, filename);
}

const _rootValidator = ajv.getSchema("beer.json#");
if (!_rootValidator) {
  throw new Error(
    "BeerJSON root schema (beer.json) failed to load",
  );
}
const rootValidator = _rootValidator;

export interface ValidationError {
  /** JSON pointer into the data, e.g. "/beerjson/recipes/0/style". */
  path: string;
  /** Ajv keyword that failed: "required", "enum", "type", … */
  keyword: string;
  /** Human-readable message from Ajv. */
  message: string;
  /** Ajv-specific params (missing property name, allowed values, etc.). */
  params: Record<string, unknown>;
}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationError[];
}

export function validateBeerJson(data: unknown): ValidationResult {
  const ok = rootValidator(data);
  if (ok) {
    return { valid: true, errors: [] };
  }
  return {
    valid: false,
    errors: (rootValidator.errors ?? []).map(formatError),
  };
}

function formatError(err: ErrorObject): ValidationError {
  return {
    path: err.instancePath || "/",
    keyword: err.keyword,
    message: err.message ?? "validation failed",
    params: err.params as Record<string, unknown>,
  };
}

/**
 * Drop `null` values from objects, recursively. Some tools write `null` for
 * an optional property they have no value for; BeerJSON means "absent".
 */
export function stripNulls<T>(data: T): T {
  if (Array.isArray(data)) return data.map(stripNulls) as T;
  if (data && typeof data === "object") {
    return Object.fromEntries(
      Object.entries(data)
        .filter(([, v]) => v !== null)
        .map(([k, v]) => [k, stripNulls(v)]),
    ) as T;
  }
  return data;
}

// Most telling first. Combinators ("must match a schema in anyOf") only
// say that a deeper error exists.
const KEYWORD_RANK = ["required", "additionalProperties", "enum", "const", "type"];
const COMBINATORS = new Set(["anyOf", "oneOf", "allOf", "if", "not"]);

function valueAt(data: unknown, pointer: string): unknown {
  if (pointer === "/" || pointer === "") return data;
  return pointer
    .split("/")
    .slice(1)
    .map((p) => p.replace(/~1/g, "/").replace(/~0/g, "~"))
    .reduce<unknown>(
      (node, key) =>
        node && typeof node === "object" ? (node as Record<string, unknown>)[key] : undefined,
      data,
    );
}

/**
 * One line a brewer can forward: the most specific error, as
 * `<JSON pointer>: <what is wrong>`, naming the property, the allowed
 * values or the value found.
 */
export function describeErrors(data: unknown, errors: ValidationError[]): string {
  const candidates = errors.filter((e) => !COMBINATORS.has(e.keyword));
  const pool = candidates.length > 0 ? candidates : errors;
  const rank = (e: ValidationError) => {
    const r = KEYWORD_RANK.indexOf(e.keyword);
    return r === -1 ? KEYWORD_RANK.length : r;
  };
  const depth = (e: ValidationError) => e.path.split("/").length;
  const best = [...pool].sort((a, b) => depth(b) - depth(a) || rank(a) - rank(b))[0];
  if (!best) return "unknown";
  const value = JSON.stringify(valueAt(data, best.path));
  const p = best.params;
  switch (best.keyword) {
    case "required":
      return `${best.path}: missing required property "${String(p.missingProperty)}"`;
    case "additionalProperties":
      return `${best.path}: unknown property "${String(p.additionalProperty)}"`;
    case "enum":
      return `${best.path}: ${value} is not one of ${(p.allowedValues as unknown[])
        .map((v) => JSON.stringify(v))
        .join(", ")}`;
    case "type":
      return `${best.path}: expected ${String(p.type)}, found ${value}`;
    default:
      return `${best.path}: ${best.message}`;
  }
}
