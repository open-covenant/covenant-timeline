#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import { isMain } from "../mcp-agent-pilot-lib.mjs";
import { canonicalJson, readStrictJsonArtifact } from "./artifacts.mjs";
import {
  casesPath,
  manifestPath,
  materializeTemporalCoordinationAudit,
  targetsPath,
} from "./materialize.mjs";
import { assertValid, createValidators } from "./schemas.mjs";

export async function validateTemporalCoordinationAudit() {
  const expected = await materializeTemporalCoordinationAudit();
  const [caseBytes, targetBytes, manifestArtifact, validators] =
    await Promise.all([
      readFile(casesPath),
      readFile(targetsPath),
      readStrictJsonArtifact(manifestPath),
      createValidators(),
    ]);
  if (!caseBytes.equals(expected.caseBytes)) {
    throw new Error(
      "audit-cases.jsonl is not the deterministic materialization",
    );
  }
  if (!targetBytes.equals(expected.targetBytes)) {
    throw new Error(
      "audit-targets.jsonl is not the deterministic materialization",
    );
  }
  assertValid(validators.manifest, manifestArtifact.value, manifestPath);
  if (
    canonicalJson(manifestArtifact.value) !== canonicalJson(expected.manifest)
  ) {
    throw new Error("manifest.json is not the deterministic materialization");
  }
  return expected;
}

async function main() {
  if (process.argv.length !== 2) throw new Error("usage: validate.mjs");
  const artifacts = await validateTemporalCoordinationAudit();
  process.stdout.write(
    `temporal-coordination audit passed (${artifacts.cases.length} mechanics-only cases)\n`,
  );
}

if (isMain(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : error}\n`);
    process.exitCode = 1;
  });
}
