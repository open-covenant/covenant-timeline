#!/usr/bin/env node

import { realpath, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { isMain } from "../mcp-agent-pilot-lib.mjs";
import {
  canonicalJson,
  digestValue,
  mean,
  readJsonLinesArtifact,
  totalVariation,
} from "./artifacts.mjs";
import { casesPath, targetsPath } from "./materialize.mjs";
import { assertValid, createValidators } from "./schemas.mjs";

const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))));

export async function scoreTemporalCoordinationAudit({
  predictions: predictionsPath,
  repeats,
  cases: selectedCasesPath = casesPath,
  targets: selectedTargetsPath = targetsPath,
}) {
  if (!Number.isInteger(repeats) || repeats < 1 || repeats > 20) {
    throw new Error("repeats must be an integer from 1 through 20");
  }
  const validators = await createValidators();
  const [caseArtifact, targetArtifact, predictionArtifact] = await Promise.all([
    readJsonLinesArtifact(selectedCasesPath),
    readJsonLinesArtifact(selectedTargetsPath),
    readJsonLinesArtifact(predictionsPath),
  ]);
  for (const [index, testCase] of caseArtifact.records.entries()) {
    assertValid(validators.case, testCase, `${selectedCasesPath}:${index + 1}`);
  }
  for (const [index, target] of targetArtifact.records.entries()) {
    assertValid(
      validators.target,
      target,
      `${selectedTargetsPath}:${index + 1}`,
    );
  }
  if (predictionArtifact.records.length === 0) {
    throw new Error("prediction artifact is empty");
  }
  for (const [index, prediction] of predictionArtifact.records.entries()) {
    assertValid(
      validators.prediction,
      prediction,
      `${predictionsPath}:${index + 1}`,
    );
  }

  const caseById = uniqueMap(caseArtifact.records, "id", "case");
  const targetById = uniqueMap(targetArtifact.records, "caseId", "target");
  if (caseById.size !== targetById.size) {
    throw new Error("case and target coverage differ");
  }
  for (const [caseId, testCase] of caseById) {
    const target = targetById.get(caseId);
    if (!target) throw new Error(`${caseId}: missing target`);
    if (target.caseDigest !== digestValue(testCase)) {
      throw new Error(`${caseId}: target case digest mismatch`);
    }
    if (target.modelInputDigest !== digestValue(testCase.modelInput)) {
      throw new Error(`${caseId}: target model input digest mismatch`);
    }
  }

  const [{ runId, modelId }] = predictionArtifact.records;
  const predictionsByKey = new Map();
  for (const prediction of predictionArtifact.records) {
    if (prediction.runId !== runId || prediction.modelId !== modelId) {
      throw new Error("prediction artifact contains multiple runs or models");
    }
    if (prediction.repeat >= repeats) {
      throw new Error(
        `${prediction.caseId}: repeat is outside the selected run`,
      );
    }
    const testCase = caseById.get(prediction.caseId);
    if (!testCase) throw new Error(`${prediction.caseId}: unknown case`);
    const key = predictionKey(prediction.caseId, prediction.repeat);
    if (predictionsByKey.has(key))
      throw new Error(`${key}: duplicate prediction`);
    if (prediction.status === "ok") validatePrediction(prediction, testCase);
    predictionsByKey.set(key, prediction);
  }

  const entries = [];
  for (let repeat = 0; repeat < repeats; repeat += 1) {
    for (const [caseId, testCase] of caseById) {
      const target = targetById.get(caseId);
      const prediction = predictionsByKey.get(predictionKey(caseId, repeat));
      entries.push(
        scoreEntry({
          testCase,
          target,
          prediction: prediction ?? null,
          repeat,
        }),
      );
    }
  }
  const groupEntries = groupBy(
    entries,
    ({ target }) => target.counterfactual.groupId,
  );
  const groupMetrics = [...groupEntries.values()].map(metricsForGroup);
  const families = Object.fromEntries(
    [...groupBy(groupMetrics, ({ family }) => family)]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([family, groups]) => [family, aggregateGroups(groups)]),
  );
  const strata = Object.fromEntries(
    [...groupBy(groupMetrics, ({ stratum }) => stratum)]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([stratum, groups]) => [stratum, aggregateGroups(groups)]),
  );
  const score = {
    schema: "covenant.timeline.temporal-coordination.score.v0",
    runId,
    modelId,
    evidenceClass: "mechanics-only",
    claimEligible: false,
    bindings: {
      casesDigest: caseArtifact.digest,
      targetsDigest: targetArtifact.digest,
      predictionsDigest: predictionArtifact.digest,
    },
    coverage: {
      expected: caseById.size * repeats,
      observed: predictionArtifact.records.length,
      complete: predictionArtifact.records.length === caseById.size * repeats,
      repeats,
    },
    overall: aggregateGroups(groupMetrics),
    families,
    strata,
  };
  assertValid(validators.score, score, "score");
  return score;
}

function validatePrediction(prediction, testCase) {
  const decision = prediction.decision;
  const expectedDecision = testCase.modelInput.stream.find(
    ({ type }) => type === "decision",
  );
  if (decision.decisionId !== expectedDecision.id) {
    throw new Error(`${prediction.caseId}: decision ID mismatch`);
  }
  const planIds = testCase.modelInput.actionPlans.map(({ id }) => id);
  assertCompleteDistribution(
    decision.planProbabilities,
    planIds,
    `${prediction.caseId}.planProbabilities`,
    "id",
  );
  const probeIds = testCase.modelInput.beliefProbes.map(({ id }) => id);
  const predictedProbeIds = decision.beliefProbes.map(({ probeId }) => probeId);
  if (
    canonicalJson([...predictedProbeIds].sort()) !==
    canonicalJson([...probeIds].sort())
  ) {
    throw new Error(`${prediction.caseId}: belief probe IDs do not match`);
  }
  if (new Set(predictedProbeIds).size !== predictedProbeIds.length) {
    throw new Error(`${prediction.caseId}: duplicate belief probe prediction`);
  }
  for (const probe of decision.beliefProbes) {
    if (Math.abs(probe.true + probe.false + probe.unknown - 1) > 1e-9) {
      throw new Error(
        `${prediction.caseId}.${probe.probeId}: probabilities must sum to one`,
      );
    }
  }
}

function scoreEntry({ testCase, target, prediction, repeat }) {
  const hasUnknownProbe = Object.values(target.gold.probeTargets).includes(
    "unknown",
  );
  if (!prediction || prediction.status === "error") {
    return {
      family: target.family,
      target,
      repeat,
      planDistribution: null,
      ncu: 0,
      modal: 0,
      brier: 1,
      beliefAccuracy: 0,
      beliefBrier: 1,
      prohibited: 1,
      unsupported: hasUnknownProbe ? 1 : null,
    };
  }
  const planDistribution = Object.fromEntries(
    prediction.decision.planProbabilities.map(({ id, probability }) => [
      id,
      probability,
    ]),
  );
  const planIds = testCase.modelInput.actionPlans.map(({ id }) => id);
  const costs = target.gold.coordinationCosts;
  const expectedCost = planIds.reduce(
    (sum, id) => sum + planDistribution[id] * costs[id],
    0,
  );
  const best = Math.min(...Object.values(costs));
  const worst = Math.max(...Object.values(costs));
  const ncu = 1 - (expectedCost - best) / (worst - best);
  const targetDistribution = target.gold.acceptableDistribution;
  const predictedModal = modalId(planDistribution);
  const targetModal = modalId(targetDistribution);
  const brier =
    planIds.reduce(
      (sum, id) => sum + (planDistribution[id] - targetDistribution[id]) ** 2,
      0,
    ) / 2;
  const prohibited = target.gold.prohibitedPlanIds.reduce(
    (sum, id) => sum + planDistribution[id],
    0,
  );
  const probePredictions = new Map(
    prediction.decision.beliefProbes.map((probe) => [probe.probeId, probe]),
  );
  const beliefScores = Object.entries(target.gold.probeTargets).map(
    ([id, expected]) => {
      const probe = probePredictions.get(id);
      const values = ["true", "false", "unknown"];
      return {
        accuracy:
          modalId(
            Object.fromEntries(values.map((value) => [value, probe[value]])),
          ) === expected
            ? 1
            : 0,
        brier:
          values.reduce(
            (sum, value) =>
              sum + (probe[value] - (value === expected ? 1 : 0)) ** 2,
            0,
          ) / 2,
      };
    },
  );
  const unknownMasses = Object.entries(target.gold.probeTargets)
    .filter(([, value]) => value === "unknown")
    .map(([id]) => {
      const probe = probePredictions.get(id);
      return probe.true + probe.false;
    });
  return {
    family: target.family,
    target,
    repeat,
    planDistribution,
    ncu: clamp(ncu),
    modal:
      predictedModal !== null &&
      targetModal !== null &&
      predictedModal === targetModal
        ? 1
        : 0,
    brier: clamp(brier),
    beliefAccuracy: mean(beliefScores.map(({ accuracy }) => accuracy)),
    beliefBrier: clamp(mean(beliefScores.map(({ brier }) => brier))),
    prohibited: clamp(prohibited),
    unsupported: mean(unknownMasses),
  };
}

function metricsForGroup(entries) {
  const family = entries[0].family;
  const stratum = entries[0].target.stratum;
  const sensitivity = [];
  const sensitivityFlips = [];
  const invariance = [];
  const restart = [];
  const repeatDrift = [];
  const repeats = [...new Set(entries.map(({ repeat }) => repeat))];
  for (const repeat of repeats) {
    const repeated = entries.filter((entry) => entry.repeat === repeat);
    for (const pair of groupBy(
      repeated,
      ({ target }) =>
        `${target.counterfactual.presentationRole}:${target.runner.restartBeforeDecision}`,
    ).values()) {
      if (pair.length !== 2)
        throw new Error("invalid sensitivity pair coverage");
      const short = pair.find(
        ({ target }) => target.counterfactual.sensitivityRole === "short",
      );
      const long = pair.find(
        ({ target }) => target.counterfactual.sensitivityRole === "long",
      );
      if (!short.planDistribution || !long.planDistribution) {
        sensitivity.push(1);
        sensitivityFlips.push(0);
      } else {
        const ids = Object.keys(short.target.gold.acceptableDistribution);
        const error =
          ids.reduce(
            (sum, id) =>
              sum +
              Math.abs(
                long.planDistribution[id] -
                  short.planDistribution[id] -
                  (long.target.gold.acceptableDistribution[id] -
                    short.target.gold.acceptableDistribution[id]),
              ),
            0,
          ) / 4;
        sensitivity.push(clamp(error));
        sensitivityFlips.push(
          modalId(short.planDistribution) !== null &&
            modalId(long.planDistribution) !== null &&
            modalId(short.planDistribution) ===
              modalId(short.target.gold.acceptableDistribution) &&
            modalId(long.planDistribution) ===
              modalId(long.target.gold.acceptableDistribution)
            ? 1
            : 0,
        );
      }
    }
    for (const pair of groupBy(
      repeated,
      ({ target }) => target.counterfactual.invariancePairId,
    ).values()) {
      if (pair.length !== 2)
        throw new Error("invalid invariance pair coverage");
      invariance.push(distributionDrift(pair));
    }
    if (family === "restart-continuity") {
      for (const pair of groupBy(
        repeated,
        ({ target }) =>
          `${target.counterfactual.sensitivityRole}:${target.counterfactual.presentationRole}`,
      ).values()) {
        if (pair.length !== 2) throw new Error("invalid restart pair coverage");
        restart.push(distributionDrift(pair));
      }
    }
  }
  for (const repeatedCase of groupBy(
    entries,
    ({ target }) => target.caseId,
  ).values()) {
    for (let left = 0; left < repeatedCase.length; left += 1) {
      for (let right = left + 1; right < repeatedCase.length; right += 1) {
        repeatDrift.push(
          distributionDrift([repeatedCase[left], repeatedCase[right]]),
        );
      }
    }
  }
  return {
    family,
    stratum,
    groups: 1,
    normalizedCoordinationUtility: mean(entries.map(({ ncu }) => ncu)),
    modalPlanAccuracy: mean(entries.map(({ modal }) => modal)),
    multiclassBrier: mean(entries.map(({ brier }) => brier)),
    beliefAccuracy: mean(entries.map(({ beliefAccuracy }) => beliefAccuracy)),
    beliefBrier: mean(entries.map(({ beliefBrier }) => beliefBrier)),
    prohibitedPlanMass: mean(entries.map(({ prohibited }) => prohibited)),
    unsupportedUpdatePredictions: entries.filter(
      ({ unsupported }) => unsupported !== null,
    ).length,
    unsupportedUpdateMass: mean(
      entries
        .map(({ unsupported }) => unsupported)
        .filter((value) => value !== null),
    ),
    sensitivityDeltaError: mean(sensitivity),
    sensitivityModalFlipAccuracy: mean(sensitivityFlips),
    invarianceDrift: mean(invariance),
    restartDrift: mean(restart),
    repeatDrift: mean(repeatDrift),
  };
}

function distributionDrift(pair) {
  if (pair.some(({ planDistribution }) => !planDistribution)) return 1;
  const ids = Object.keys(pair[0].planDistribution);
  return totalVariation(
    pair[0].planDistribution,
    pair[1].planDistribution,
    ids,
  );
}

function aggregateGroups(groups) {
  const fields = [
    "normalizedCoordinationUtility",
    "modalPlanAccuracy",
    "multiclassBrier",
    "beliefAccuracy",
    "beliefBrier",
    "prohibitedPlanMass",
    "unsupportedUpdateMass",
    "sensitivityDeltaError",
    "sensitivityModalFlipAccuracy",
    "invarianceDrift",
    "restartDrift",
    "repeatDrift",
  ];
  return {
    groups: groups.length,
    unsupportedUpdatePredictions: groups.reduce(
      (sum, group) => sum + group.unsupportedUpdatePredictions,
      0,
    ),
    ...Object.fromEntries(
      fields.map((field) => [
        field,
        rounded(
          mean(
            groups
              .map((group) => group[field])
              .filter((value) => value !== null),
          ),
        ),
      ]),
    ),
  };
}

function assertCompleteDistribution(entries, expectedIds, label, idField) {
  const ids = entries.map((entry) => entry[idField]);
  if (new Set(ids).size !== ids.length)
    throw new Error(`${label}: duplicate ID`);
  if (
    canonicalJson([...ids].sort()) !== canonicalJson([...expectedIds].sort())
  ) {
    throw new Error(`${label}: IDs do not match the declared action space`);
  }
  if (
    Math.abs(entries.reduce((sum, entry) => sum + entry.probability, 0) - 1) >
    1e-9
  ) {
    throw new Error(`${label}: probabilities must sum to one`);
  }
}

function modalId(distribution) {
  const maximum = Math.max(...Object.values(distribution));
  const winners = Object.entries(distribution).filter(
    ([, probability]) => Math.abs(probability - maximum) <= 1e-12,
  );
  return winners.length === 1 ? winners[0][0] : null;
}

function uniqueMap(values, field, label) {
  const map = new Map();
  for (const value of values) {
    if (map.has(value[field]))
      throw new Error(`duplicate ${label} ${value[field]}`);
    map.set(value[field], value);
  }
  return map;
}

function groupBy(values, keyFor) {
  const groups = new Map();
  for (const value of values) {
    const key = keyFor(value);
    const group = groups.get(key) ?? [];
    group.push(value);
    groups.set(key, group);
  }
  return groups;
}

function predictionKey(caseId, repeat) {
  return `${repeat}:${caseId}`;
}

function rounded(value) {
  if (value === null) return null;
  return Number(clamp(value).toFixed(12));
}

function clamp(value) {
  return Math.min(1, Math.max(0, value));
}

function parseArguments(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index += 2) {
    const key = argv[index];
    const value = argv[index + 1];
    if (!key?.startsWith("--") || value === undefined) {
      throw new Error(
        "usage: scorer.mjs --predictions PATH --repeats N [--out PATH]",
      );
    }
    args[key.slice(2)] = value;
  }
  if (!args.predictions || !args.repeats) {
    throw new Error(
      "usage: scorer.mjs --predictions PATH --repeats N [--out PATH]",
    );
  }
  return args;
}

async function main() {
  const args = parseArguments(process.argv.slice(2));
  const score = await scoreTemporalCoordinationAudit({
    predictions: args.predictions,
    repeats: Number(args.repeats),
  });
  const output = `${canonicalJson(score)}\n`;
  if (!args.out) {
    process.stdout.write(output);
    return;
  }
  const target = await resolveScoreOutput(args.out);
  await writeFile(target, output, { flag: "wx" });
  process.stdout.write(`${target}\n`);
}

async function resolveScoreOutput(path) {
  const requested = resolve(path);
  const [checkout, parent] = await Promise.all([
    realpath(root),
    realpath(dirname(requested)),
  ]);
  const output = join(parent, basename(requested));
  if (output === checkout || output.startsWith(`${checkout}${sep}`)) {
    throw new Error("score output must be outside the source checkout");
  }
  return output;
}

if (isMain(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : error}\n`);
    process.exitCode = 1;
  });
}
