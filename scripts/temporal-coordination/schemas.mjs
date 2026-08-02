import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { parseStrictJson } from "../strict-json.mjs";

const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
export const benchmarkDirectory = join(
  root,
  "benchmarks",
  "temporal-coordination",
  "v0",
);

const schemaFiles = [
  "common.schema.json",
  "generator.schema.json",
  "case.schema.json",
  "target.schema.json",
  "prediction.schema.json",
  "study-item.schema.json",
  "annotation.schema.json",
  "aggregate.schema.json",
  "study-config.schema.json",
  "participant-packet.schema.json",
  "assignment-manifest.schema.json",
  "manifest.schema.json",
  "score.schema.json",
];

export async function createValidators() {
  const ajv = new Ajv2020({ allErrors: true, strict: true });
  addFormats(ajv);
  const schemas = await Promise.all(
    schemaFiles.map(async (file) =>
      parseStrictJson(
        await readFile(join(benchmarkDirectory, file), "utf8"),
        file,
      ),
    ),
  );
  for (const schema of schemas) ajv.addSchema(schema);
  return Object.fromEntries(
    schemas.map((schema) => [
      schemaName(schema.$id),
      requireValidator(ajv, schema),
    ]),
  );
}

export function assertValid(validator, value, label) {
  if (validator(value)) return;
  const details = validator.errors
    ?.map((error) => `${error.instancePath || "/"} ${error.message}`)
    .join("; ");
  throw new Error(`${label}: schema validation failed: ${details}`);
}

function requireValidator(ajv, schema) {
  const validator = ajv.getSchema(schema.$id);
  if (!validator) throw new Error(`validator not found for ${schema.$id}`);
  return validator;
}

function schemaName(id) {
  return id.slice(id.lastIndexOf("/") + 1, -".schema.json".length);
}
