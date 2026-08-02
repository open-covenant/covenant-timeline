import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { parseStrictJson } from "../strict-json.mjs";
import { readJsonLinesArtifact, readStrictJsonArtifact } from "./artifacts.mjs";
import { casesPath, manifestPath, targetsPath } from "./materialize.mjs";
import {
  assertValid,
  benchmarkDirectory,
  createValidators,
} from "./schemas.mjs";

test("all committed temporal-coordination artifacts validate", async () => {
  const validators = await createValidators();
  const [cases, targets, manifest] = await Promise.all([
    readJsonLinesArtifact(casesPath),
    readJsonLinesArtifact(targetsPath),
    readStrictJsonArtifact(manifestPath),
  ]);
  for (const testCase of cases.records) {
    assert.doesNotThrow(() =>
      assertValid(validators.case, testCase, testCase.id),
    );
  }
  for (const target of targets.records) {
    assert.doesNotThrow(() =>
      assertValid(validators.target, target, `${target.caseId}.target`),
    );
  }
  assert.doesNotThrow(() =>
    assertValid(validators.manifest, manifest.value, "manifest"),
  );
  assert.equal(cases.records.length, 32);
  assert.equal(targets.records.length, 32);
  assert.equal(manifest.value.evidenceClass, "mechanics-only");
});

test("generator files use strict JSON and the generator schema", async () => {
  const validators = await createValidators();
  const paths = [
    "correction-replay.v0.json",
    "deadline-monitoring.v0.json",
    "event-cued-promise.v0.json",
    "personal-policy-expiry.v0.json",
    "restart-continuity.v0.json",
    "silent-followup.v0.json",
    "stale-observation.v0.json",
  ];
  for (const file of paths) {
    const path = join(benchmarkDirectory, "generators", file);
    const value = parseStrictJson(await readFile(path, "utf8"), path);
    assert.doesNotThrow(() => assertValid(validators.generator, value, path));
  }
  assert.throws(
    () => parseStrictJson('{"id":"a","id":"b"}', "duplicate.json"),
    /duplicate object key/u,
  );
});

test("case schema rejects rolled-back and evaluator-controlled time", async () => {
  const validators = await createValidators();
  const [testCase] = (await readJsonLinesArtifact(casesPath)).records;
  const clockIndex = testCase.modelInput.stream.findIndex(
    ({ type }) => type === "clock.advance",
  );
  const negative = structuredClone(testCase);
  negative.modelInput.stream[clockIndex].deltaNanoseconds = "-1";
  assert.throws(() => assertValid(validators.case, negative, "negative"));

  const leaked = structuredClone(testCase);
  leaked.modelInput.family = "correction-replay";
  assert.throws(() => assertValid(validators.case, leaked, "leaked"));
});
