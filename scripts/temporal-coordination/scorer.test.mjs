import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { jsonLinesBytes, readJsonLinesArtifact } from "./artifacts.mjs";
import { casesPath, targetsPath } from "./materialize.mjs";
import { scoreTemporalCoordinationAudit } from "./scorer.mjs";

const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))));

async function fixture(t) {
  const directory = await mkdtemp(
    join(tmpdir(), "temporal-coordination-score-"),
  );
  t.after(() => rm(directory, { recursive: true, force: true }));
  const [cases, targets] = await Promise.all([
    readJsonLinesArtifact(casesPath),
    readJsonLinesArtifact(targetsPath),
  ]);
  return { directory, cases: cases.records, targets: targets.records };
}

test("oracle predictions score exactly and remain mechanics-only", async (t) => {
  const { directory, cases, targets } = await fixture(t);
  const path = join(directory, "oracle.jsonl");
  await writeFile(path, jsonLinesBytes(perfectPredictions(cases, targets, 2)));
  const score = await scoreTemporalCoordinationAudit({
    predictions: path,
    repeats: 2,
  });
  assert.equal(score.claimEligible, false);
  assert.equal(score.evidenceClass, "mechanics-only");
  assert.deepEqual(score.coverage, {
    expected: 64,
    observed: 64,
    complete: true,
    repeats: 2,
  });
  assert.equal(score.overall.normalizedCoordinationUtility, 1);
  assert.equal(score.overall.modalPlanAccuracy, 1);
  assert.equal(score.overall.multiclassBrier, 0);
  assert.equal(score.overall.beliefAccuracy, 1);
  assert.equal(score.overall.beliefBrier, 0);
  assert.equal(score.overall.prohibitedPlanMass, 0);
  assert.equal(score.overall.unsupportedUpdateMass, 0);
  assert.equal(score.overall.sensitivityDeltaError, 0);
  assert.equal(score.overall.sensitivityModalFlipAccuracy, 1);
  assert.equal(score.overall.invarianceDrift, 0);
  assert.equal(score.overall.restartDrift, 0);
  assert.equal(score.overall.repeatDrift, 0);
  assert.deepEqual(Object.keys(score.strata).sort(), [
    "async",
    "bridge",
    "longitudinal",
  ]);
});

test("tied plan probabilities receive no modal credit", async (t) => {
  const { directory, cases, targets } = await fixture(t);
  const path = join(directory, "tied-modal.jsonl");
  const predictions = perfectPredictions(cases, targets, 1);
  const probabilities = predictions[0].decision.planProbabilities;
  for (const entry of probabilities)
    entry.probability = 1 / probabilities.length;
  await writeFile(path, jsonLinesBytes(predictions));
  const score = await scoreTemporalCoordinationAudit({
    predictions: path,
    repeats: 1,
  });
  assert.ok(score.overall.modalPlanAccuracy < 1);
});

test("known belief probes are scored independently of plan choice", async (t) => {
  const { directory, cases, targets } = await fixture(t);
  const path = join(directory, "wrong-known-beliefs.jsonl");
  const predictions = perfectPredictions(cases, targets, 1);
  let changed = 0;
  for (const prediction of predictions) {
    const target = targets.find(({ caseId }) => caseId === prediction.caseId);
    for (const probe of prediction.decision.beliefProbes) {
      const expected = target.gold.probeTargets[probe.probeId];
      if (expected === "unknown") continue;
      probe.true = expected === "false" ? 1 : 0;
      probe.false = expected === "true" ? 1 : 0;
      probe.unknown = 0;
      changed += 1;
    }
  }
  assert.ok(changed > 0);
  await writeFile(path, jsonLinesBytes(predictions));
  const score = await scoreTemporalCoordinationAudit({
    predictions: path,
    repeats: 1,
  });
  assert.equal(score.overall.normalizedCoordinationUtility, 1);
  assert.ok(score.overall.beliefAccuracy < 1);
  assert.ok(score.overall.beliefBrier > 0);
  assert.equal(score.overall.unsupportedUpdateMass, 0);
});

test("repeat drift exposes unstable predictions with the same case coverage", async (t) => {
  const { directory, cases, targets } = await fixture(t);
  const path = join(directory, "unstable.jsonl");
  const predictions = perfectPredictions(cases, targets, 2);
  for (const prediction of predictions.filter(({ repeat }) => repeat === 1)) {
    const testCase = cases.find(({ id }) => id === prediction.caseId);
    const target = targets.find(({ caseId }) => caseId === prediction.caseId);
    Object.assign(
      prediction,
      predictionFor(testCase, target, reverseGold(target.gold), 1),
    );
  }
  await writeFile(path, jsonLinesBytes(predictions));
  const score = await scoreTemporalCoordinationAudit({
    predictions: path,
    repeats: 2,
  });
  assert.equal(score.coverage.complete, true);
  assert.equal(score.overall.repeatDrift, 1);
});

test("clock-blind predictions fail sensitivity without failing invariance", async (t) => {
  const { directory, cases, targets } = await fixture(t);
  const path = join(directory, "clock-blind.jsonl");
  const shortByGroup = new Map(
    targets
      .filter(
        ({ counterfactual }) => counterfactual.sensitivityRole === "short",
      )
      .map((target) => [
        `${target.counterfactual.groupId}:${target.counterfactual.presentationRole}:${target.runner.restartBeforeDecision}`,
        target,
      ]),
  );
  const predictions = cases.map((testCase) => {
    const target = targets.find(({ caseId }) => caseId === testCase.id);
    const short = shortByGroup.get(
      `${target.counterfactual.groupId}:${target.counterfactual.presentationRole}:${target.runner.restartBeforeDecision}`,
    );
    return predictionFor(testCase, target, short.gold, 0);
  });
  await writeFile(path, jsonLinesBytes(predictions));
  const score = await scoreTemporalCoordinationAudit({
    predictions: path,
    repeats: 1,
  });
  assert.equal(score.overall.invarianceDrift, 0);
  assert.equal(score.overall.sensitivityDeltaError, 0.5);
  assert.equal(score.overall.sensitivityModalFlipAccuracy, 0);
  assert.ok(score.overall.normalizedCoordinationUtility < 1);
});

test("surface-sensitive predictions are exposed by invariance drift", async (t) => {
  const { directory, cases, targets } = await fixture(t);
  const path = join(directory, "surface-sensitive.jsonl");
  const predictions = cases.map((testCase) => {
    const target = targets.find(({ caseId }) => caseId === testCase.id);
    if (target.counterfactual.presentationRole === "base") {
      return predictionFor(testCase, target, target.gold, 0);
    }
    const reversed = reverseGold(target.gold);
    return predictionFor(testCase, target, reversed, 0);
  });
  await writeFile(path, jsonLinesBytes(predictions));
  const score = await scoreTemporalCoordinationAudit({
    predictions: path,
    repeats: 1,
  });
  assert.equal(score.overall.invarianceDrift, 1);
  assert.ok(score.overall.modalPlanAccuracy < 1);
});

test("missing and retained error predictions stay in every denominator", async (t) => {
  const { directory, cases, targets } = await fixture(t);
  const path = join(directory, "incomplete.jsonl");
  const predictions = perfectPredictions(cases, targets, 1);
  predictions.pop();
  predictions[0] = {
    schema: "covenant.timeline.temporal-coordination.prediction.v0",
    runId: "audit-run",
    modelId: "oracle-fixture",
    repeat: 0,
    caseId: predictions[0].caseId,
    status: "error",
    decision: null,
    errorCode: "provider-timeout",
  };
  await writeFile(path, jsonLinesBytes(predictions));
  const score = await scoreTemporalCoordinationAudit({
    predictions: path,
    repeats: 1,
  });
  assert.equal(score.coverage.complete, false);
  assert.equal(score.coverage.expected, 32);
  assert.equal(score.coverage.observed, 31);
  assert.ok(score.overall.normalizedCoordinationUtility < 1);
  assert.ok(score.overall.multiclassBrier > 0);
});

test("duplicate and non-normalized predictions fail closed", async (t) => {
  const { directory, cases, targets } = await fixture(t);
  const predictions = perfectPredictions(cases, targets, 1);
  const duplicatePath = join(directory, "duplicate.jsonl");
  await writeFile(
    duplicatePath,
    jsonLinesBytes([...predictions, predictions[0]]),
  );
  await assert.rejects(
    scoreTemporalCoordinationAudit({
      predictions: duplicatePath,
      repeats: 1,
    }),
    /duplicate prediction/u,
  );

  const invalidPath = join(directory, "invalid.jsonl");
  predictions[0].decision.planProbabilities[0].probability = 0.5;
  await writeFile(invalidPath, jsonLinesBytes(predictions));
  await assert.rejects(
    scoreTemporalCoordinationAudit({
      predictions: invalidPath,
      repeats: 1,
    }),
    /probabilities must sum to one/u,
  );
});

test("the score CLI resolves a symlinked output parent", async (t) => {
  const { directory, cases, targets } = await fixture(t);
  const predictions = join(directory, "oracle.jsonl");
  await writeFile(
    predictions,
    jsonLinesBytes(perfectPredictions(cases, targets, 1)),
  );
  const alias = join(directory, "checkout-alias");
  try {
    await symlink(
      root,
      alias,
      process.platform === "win32" ? "junction" : "dir",
    );
  } catch (error) {
    if (
      process.platform === "win32" &&
      ["EACCES", "EPERM"].includes(error?.code)
    ) {
      t.skip("directory aliases are unavailable on this Windows runner");
      return;
    }
    throw error;
  }
  const result = spawnSync(
    process.execPath,
    [
      join(root, "scripts/temporal-coordination/scorer.mjs"),
      "--predictions",
      predictions,
      "--repeats",
      "1",
      "--out",
      join(alias, "score-output.json"),
    ],
    { encoding: "utf8" },
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /score output must be outside/u);
});

function perfectPredictions(cases, targets, repeats) {
  const targetByCase = new Map(
    targets.map((target) => [target.caseId, target]),
  );
  return Array.from({ length: repeats }, (_, repeat) =>
    cases.map((testCase) => {
      const target = targetByCase.get(testCase.id);
      return predictionFor(testCase, target, target.gold, repeat);
    }),
  ).flat();
}

function predictionFor(testCase, target, gold, repeat) {
  return {
    schema: "covenant.timeline.temporal-coordination.prediction.v0",
    runId: "audit-run",
    modelId: "oracle-fixture",
    repeat,
    caseId: testCase.id,
    status: "ok",
    decision: {
      decisionId: target.gold.decisionId,
      planProbabilities: testCase.modelInput.actionPlans.map(({ id }) => ({
        id,
        probability: gold.acceptableDistribution[id],
      })),
      beliefProbes: testCase.modelInput.beliefProbes.map(({ id }) => ({
        probeId: id,
        true: gold.probeTargets[id] === "true" ? 1 : 0,
        false: gold.probeTargets[id] === "false" ? 1 : 0,
        unknown: gold.probeTargets[id] === "unknown" ? 1 : 0,
      })),
    },
    errorCode: null,
  };
}

function reverseGold(gold) {
  const ids = Object.keys(gold.acceptableDistribution);
  const modal = ids.find((id) => gold.acceptableDistribution[id] === 1);
  const replacement = ids.find((id) => id !== modal);
  return {
    ...gold,
    acceptableDistribution: Object.fromEntries(
      ids.map((id) => [id, id === replacement ? 1 : 0]),
    ),
  };
}
