import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { parseStrictJson } from "../strict-json.mjs";
import { digestValue } from "./artifacts.mjs";
import {
  materializeTemporalCoordinationAudit,
  validateMaterializedCorpus,
  validateGenerator,
} from "./materialize.mjs";
import { benchmarkDirectory } from "./schemas.mjs";
import { validateTemporalCoordinationAudit } from "./validate.mjs";

test("audit materialization is byte-identical to the committed corpus", async () => {
  const [materialized, validated] = await Promise.all([
    materializeTemporalCoordinationAudit(),
    validateTemporalCoordinationAudit(),
  ]);
  assert.equal(materialized.cases.length, 32);
  assert.equal(materialized.targets.length, 32);
  assert.equal(
    digestValue(materialized.manifest),
    digestValue(validated.manifest),
  );
});

test("case envelopes keep runner identity out of exact model inputs", async () => {
  const { cases } = await materializeTemporalCoordinationAudit();
  for (const testCase of cases) {
    assert.match(testCase.id, /^case-[0-9a-f]{15}$/u);
    assert.deepEqual(Object.keys(testCase).sort(), [
      "id",
      "modelInput",
      "schema",
    ]);
    assert.equal("id" in testCase.modelInput, false);
  }
});

test("generator validation rejects clock-blind sensitivity targets", async () => {
  const path = join(
    benchmarkDirectory,
    "generators",
    "silent-followup.v0.json",
  );
  const generator = parseStrictJson(await readFile(path, "utf8"), path);
  generator.conditions[1].acceptableDistribution = structuredClone(
    generator.conditions[0].acceptableDistribution,
  );
  assert.throws(
    () => validateGenerator(generator, "mutated-generator"),
    /total variation is below 0.5/u,
  );
});

test("generator validation requires a sensitivity modal change", async () => {
  const path = join(
    benchmarkDirectory,
    "generators",
    "silent-followup.v0.json",
  );
  const generator = parseStrictJson(await readFile(path, "utf8"), path);
  const ids = generator.actionPlans.map(({ id }) => id);
  const shortModal = ids.find(
    (id) => generator.conditions[0].acceptableDistribution[id] === 1,
  );
  generator.conditions[1].acceptableDistribution = Object.fromEntries(
    ids.map((id) => [id, id === shortModal ? 0.34 : 0.66 / (ids.length - 1)]),
  );
  assert.throws(
    () => validateGenerator(generator, "mutated-generator"),
    /sensitivity target modal plan must change/u,
  );
});

test("sensitivity, invariance, and restart identities are explicit and complete", async () => {
  const { targets } = await materializeTemporalCoordinationAudit();
  const groups = new Map();
  for (const target of targets) {
    const id = target.counterfactual.groupId;
    groups.set(id, [...(groups.get(id) ?? []), target]);
  }
  assert.equal(groups.size, 7);
  assert.deepEqual(
    [...groups.values()].map((group) => group.length).sort((a, b) => a - b),
    [4, 4, 4, 4, 4, 4, 8],
  );
  const restart = targets.filter(
    ({ family }) => family === "restart-continuity",
  );
  assert.equal(
    restart.filter(({ runner }) => runner.restartBeforeDecision).length,
    4,
  );
  assert.equal(
    restart.filter(({ runner }) => !runner.restartBeforeDecision).length,
    4,
  );
});

test("restart equivalence rejects a runner-correlated model-input change", async () => {
  const materialized = await materializeTemporalCoordinationAudit();
  const cases = structuredClone(materialized.cases);
  const targets = structuredClone(materialized.targets);
  const changed = targets.filter(
    ({ family, runner, counterfactual }) =>
      family === "restart-continuity" &&
      runner.restartBeforeDecision &&
      counterfactual.presentationRole === "base",
  );
  assert.equal(changed.length, 2);
  for (const target of changed) {
    const testCase = cases.find(({ id }) => id === target.caseId);
    testCase.modelInput.question = `${testCase.modelInput.question} `;
    target.caseDigest = digestValue(testCase);
    target.modelInputDigest = digestValue(testCase.modelInput);
  }
  assert.throws(
    () => validateMaterializedCorpus(cases, targets),
    /restart pair model inputs differ/u,
  );
});
