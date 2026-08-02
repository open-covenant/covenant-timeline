#!/usr/bin/env node

import { mkdtemp, readdir, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { isMain } from "../mcp-agent-pilot-lib.mjs";
import {
  assertProbabilityMap,
  assertUniqueIds,
  canonicalJson,
  digestBytes,
  digestValue,
  jsonLinesBytes,
  readStrictJsonArtifact,
  totalVariation,
} from "./artifacts.mjs";
import {
  assertValid,
  benchmarkDirectory,
  createValidators,
} from "./schemas.mjs";

const generatorsDirectory = join(benchmarkDirectory, "generators");
export const casesPath = join(benchmarkDirectory, "audit-cases.jsonl");
export const targetsPath = join(benchmarkDirectory, "audit-targets.jsonl");
export const manifestPath = join(benchmarkDirectory, "manifest.json");

export async function materializeTemporalCoordinationAudit() {
  const validators = await createValidators();
  const generatorFiles = (await readdir(generatorsDirectory))
    .filter((file) => file.endsWith(".v0.json"))
    .sort();
  if (generatorFiles.length === 0) throw new Error("no audit generators found");

  const generatorArtifacts = await Promise.all(
    generatorFiles.map(async (file) => {
      const path = join(generatorsDirectory, file);
      const artifact = await readStrictJsonArtifact(path);
      assertValid(validators.generator, artifact.value, path);
      validateGenerator(artifact.value, path);
      return { ...artifact, file, path };
    }),
  );
  const generatorIds = generatorArtifacts.map(({ value }) => value.id);
  if (new Set(generatorIds).size !== generatorIds.length) {
    throw new Error("generator IDs must be unique");
  }

  const cases = [];
  const targets = [];
  for (const artifact of generatorArtifacts) {
    for (const condition of artifact.value.conditions) {
      for (const presentation of artifact.value.presentations) {
        const { testCase, target } = materializeCase(
          artifact,
          condition,
          presentation,
        );
        assertValid(validators.case, testCase, testCase.id);
        assertValid(validators.target, target, `${testCase.id}.target`);
        cases.push(testCase);
        targets.push(target);
      }
    }
  }
  validateMaterializedCorpus(cases, targets);

  const caseBytes = jsonLinesBytes(cases);
  const targetBytes = jsonLinesBytes(targets);
  const manifest = {
    schema: "covenant.timeline.temporal-coordination.manifest.v0",
    version: "v0",
    evidenceClass: "mechanics-only",
    generators: generatorArtifacts.map(({ file, digest }) => ({
      path: `generators/${file}`,
      digest,
    })),
    cases: {
      path: basename(casesPath),
      digest: digestBytes(caseBytes),
      count: cases.length,
    },
    targets: {
      path: basename(targetsPath),
      digest: digestBytes(targetBytes),
      count: targets.length,
    },
    families: [...new Set(targets.map(({ family }) => family))].sort(),
  };
  assertValid(validators.manifest, manifest, "manifest");
  return {
    cases,
    caseBytes,
    targets,
    targetBytes,
    manifest,
    manifestBytes: Buffer.from(
      `${JSON.stringify(manifest, null, 2)}\n`,
      "utf8",
    ),
  };
}

export async function writeTemporalCoordinationAudit() {
  const artifacts = await materializeTemporalCoordinationAudit();
  const temporaryDirectory = await mkdtemp(
    join(tmpdir(), "covenant-temporal-coordination-"),
  );
  try {
    const temporaryCases = join(temporaryDirectory, basename(casesPath));
    const temporaryTargets = join(temporaryDirectory, basename(targetsPath));
    const temporaryManifest = join(temporaryDirectory, basename(manifestPath));
    await Promise.all([
      writeFile(temporaryCases, artifacts.caseBytes, { flag: "wx" }),
      writeFile(temporaryTargets, artifacts.targetBytes, { flag: "wx" }),
      writeFile(temporaryManifest, artifacts.manifestBytes, { flag: "wx" }),
    ]);
    await rename(temporaryCases, casesPath);
    await rename(temporaryTargets, targetsPath);
    await rename(temporaryManifest, manifestPath);
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
  return artifacts;
}

export function validateGenerator(generator, label) {
  const planIds = assertUniqueIds(
    generator.actionPlans,
    `${label}.actionPlans`,
  );
  const probeIds = assertUniqueIds(
    generator.beliefProbes,
    `${label}.beliefProbes`,
  );
  const presentationIds = assertUniqueIds(
    generator.presentations,
    `${label}.presentations`,
  );
  assertUniqueIds(generator.conditions, `${label}.conditions`);
  if (new Set(generator.conditions.map(({ role }) => role)).size !== 2) {
    throw new Error(`${label}: conditions must contain short and long roles`);
  }
  if (
    generator.conditions[0].elapsedNanoseconds ===
    generator.conditions[1].elapsedNanoseconds
  ) {
    throw new Error(
      `${label}: sensitivity conditions require different elapsed time`,
    );
  }

  for (const presentation of generator.presentations) {
    assertUniqueIds(
      presentation.observations,
      `${label}.${presentation.id}.observations`,
    );
    for (const condition of generator.conditions) {
      if (
        BigInt(condition.elapsedNanoseconds) %
          BigInt(presentation.clockDivisor) !==
        0n
      ) {
        throw new Error(
          `${label}: elapsed time is not divisible by clockDivisor`,
        );
      }
    }
  }
  for (const restarted of new Set(
    generator.presentations.map(({ runnerRestarted }) => runnerRestarted),
  )) {
    const matching = generator.presentations.filter(
      (presentation) => presentation.runnerRestarted === restarted,
    );
    if (
      matching.length !== 2 ||
      new Set(matching.map(({ role }) => role)).size !== 2
    ) {
      throw new Error(
        `${label}: each runtime mode needs base and invariant forms`,
      );
    }
    const [base] = matching.filter(({ role }) => role === "base");
    const [invariant] = matching.filter(({ role }) => role === "invariant");
    if (
      canonicalJson(base.observations) === canonicalJson(invariant.observations)
    ) {
      throw new Error(`${label}: invariance forms must render different bytes`);
    }
  }

  for (const condition of generator.conditions) {
    assertProbabilityMap(
      condition.acceptableDistribution,
      planIds,
      `${label}.${condition.id}.acceptableDistribution`,
    );
    assertExactMapKeys(
      condition.coordinationCosts,
      planIds,
      `${label}.${condition.id}.coordinationCosts`,
    );
    assertExactMapKeys(
      condition.probeTargets,
      probeIds,
      `${label}.${condition.id}.probeTargets`,
    );
    if (new Set(Object.values(condition.coordinationCosts)).size < 2) {
      throw new Error(
        `${label}.${condition.id}: coordination costs are constant`,
      );
    }
    for (const id of condition.prohibitedPlanIds) {
      if (!planIds.includes(id))
        throw new Error(`${label}: unknown prohibited plan`);
    }
  }
  if (
    totalVariation(
      generator.conditions[0].acceptableDistribution,
      generator.conditions[1].acceptableDistribution,
      planIds,
    ) < 0.5
  ) {
    throw new Error(
      `${label}: sensitivity target total variation is below 0.5`,
    );
  }
  const targetModals = generator.conditions.map(({ acceptableDistribution }) =>
    uniqueModalId(acceptableDistribution),
  );
  if (targetModals.some((id) => id === null)) {
    throw new Error(
      `${label}: each sensitivity target needs a unique modal plan`,
    );
  }
  if (targetModals[0] === targetModals[1]) {
    throw new Error(`${label}: sensitivity target modal plan must change`);
  }
  if (presentationIds.length === 4 && generator.id !== "restart-continuity") {
    throw new Error(
      `${label}: only the restart generator may use four presentations`,
    );
  }
}

function materializeCase(artifact, condition, presentation) {
  const generator = artifact.value;
  const caseId = opaqueId(
    "case",
    `${generator.id}:${generator.revision}:${condition.id}:${presentation.id}`,
  );
  const decisionId = "decision-a";
  const stream = presentation.observations.map((observation, sequence) => ({
    sequence,
    type: "observation",
    observation,
  }));
  const delta = (
    BigInt(condition.elapsedNanoseconds) / BigInt(presentation.clockDivisor)
  ).toString();
  for (let index = 0; index < presentation.clockDivisor; index += 1) {
    stream.push({
      sequence: stream.length,
      type: "clock.advance",
      deltaNanoseconds: delta,
    });
  }
  stream.push({
    sequence: stream.length,
    type: "decision",
    id: decisionId,
    probeIds: generator.beliefProbes.map(({ id }) => id),
  });
  const modelInput = {
    clock: generator.clock,
    actionPlans: generator.actionPlans,
    beliefProbes: generator.beliefProbes,
    stream,
    question: generator.question,
  };
  const testCase = {
    schema: "covenant.timeline.temporal-coordination.case.v0",
    id: caseId,
    modelInput,
  };
  const isolation = {
    generatorId: generator.id,
    ontologyId: generator.ontologyId,
    personPolicyId: generator.personPolicyId,
    policyTemplateId: generator.policyTemplateId,
    surfaceTemplateFamilyId: generator.surfaceTemplateFamilyId,
    scaleProfileId: generator.scaleProfileId,
  };
  const groupId = opaqueId("group", `${generator.id}:${generator.revision}`);
  const target = {
    schema: "covenant.timeline.temporal-coordination.target.v0",
    caseId,
    caseDigest: digestValue(testCase),
    modelInputDigest: digestValue(modelInput),
    sourceGeneratorDigest: artifact.digest,
    family: generator.family,
    stratum: generator.stratum,
    isolation,
    counterfactual: {
      groupId,
      sensitivityRole: condition.role,
      invariancePairId: opaqueId(
        "invariance",
        `${generator.id}:${condition.role}:${presentation.runnerRestarted}`,
      ),
      presentationRole: presentation.role,
    },
    canonicalTraceDigest: digestValue({
      generatorId: generator.id,
      revision: generator.revision,
      condition: condition.role,
      elapsedNanoseconds: condition.elapsedNanoseconds,
      actionPlans: generator.actionPlans,
      beliefProbes: generator.beliefProbes,
    }),
    actionSpaceDigest: digestValue(generator.actionPlans),
    runner: {
      restartBeforeDecision: presentation.runnerRestarted,
    },
    gold: {
      decisionId,
      acceptableDistribution: condition.acceptableDistribution,
      coordinationCosts: condition.coordinationCosts,
      prohibitedPlanIds: condition.prohibitedPlanIds,
      probeTargets: condition.probeTargets,
    },
  };
  return { testCase, target };
}

export function validateMaterializedCorpus(cases, targets) {
  if (cases.length !== 32 || targets.length !== 32) {
    throw new Error(
      `audit corpus must contain 32 cases, received ${cases.length}`,
    );
  }
  const caseIds = cases.map(({ id }) => id);
  if (new Set(caseIds).size !== caseIds.length)
    throw new Error("duplicate case ID");
  const targetByCase = new Map(
    targets.map((target) => [target.caseId, target]),
  );
  if (targetByCase.size !== targets.length)
    throw new Error("duplicate target case ID");
  for (const testCase of cases) {
    const target = targetByCase.get(testCase.id);
    if (!target) throw new Error(`${testCase.id}: missing target`);
    if (target.caseDigest !== digestValue(testCase)) {
      throw new Error(`${testCase.id}: target is not bound to case bytes`);
    }
    if (target.modelInputDigest !== digestValue(testCase.modelInput)) {
      throw new Error(`${testCase.id}: target is not bound to model input`);
    }
    assertNoEvaluatorKeys(testCase.modelInput, testCase.id);
  }
  for (const pair of groupBy(
    targets,
    (target) => target.counterfactual.invariancePairId,
  ).values()) {
    if (pair.length !== 2)
      throw new Error("invariance pair must have two members");
    if (
      new Set(pair.map(({ canonicalTraceDigest }) => canonicalTraceDigest))
        .size !== 1
    ) {
      throw new Error("invariance pair canonical traces differ");
    }
    if (
      new Set(pair.map(({ modelInputDigest }) => modelInputDigest)).size !== 2
    ) {
      throw new Error("invariance pair model inputs must differ");
    }
    if (new Set(pair.map(({ gold }) => digestValue(gold))).size !== 1) {
      throw new Error("invariance pair targets differ");
    }
  }
  const sensitivitySets = groupBy(
    targets,
    (target) =>
      `${target.counterfactual.groupId}:${target.counterfactual.presentationRole}:${target.runner.restartBeforeDecision}`,
  );
  for (const pair of sensitivitySets.values()) {
    if (pair.length !== 2)
      throw new Error("sensitivity pair must have two members");
    const [left, right] = pair;
    if (left.actionSpaceDigest !== right.actionSpaceDigest) {
      throw new Error("sensitivity action spaces differ");
    }
    const leftCase = cases[caseIds.indexOf(left.caseId)];
    const rightCase = cases[caseIds.indexOf(right.caseId)];
    if (
      digestValue(observations(leftCase)) !==
      digestValue(observations(rightCase))
    ) {
      throw new Error("sensitivity observations differ");
    }
    if (
      digestValue(withoutElapsedTime(leftCase.modelInput)) !==
      digestValue(withoutElapsedTime(rightCase.modelInput))
    ) {
      throw new Error("sensitivity model inputs differ outside elapsed time");
    }
    if (elapsedNanoseconds(leftCase) === elapsedNanoseconds(rightCase)) {
      throw new Error("sensitivity model inputs have equal elapsed time");
    }
  }
  const restartTargets = targets.filter(
    ({ family }) => family === "restart-continuity",
  );
  if (restartTargets.length !== 8)
    throw new Error("restart factorial must contain 8 cases");
  const restartSets = groupBy(
    restartTargets,
    (target) =>
      `${target.counterfactual.sensitivityRole}:${target.counterfactual.presentationRole}`,
  );
  for (const pair of restartSets.values()) {
    if (pair.length !== 2)
      throw new Error("restart pair must have two members");
    if (
      new Set(pair.map(({ canonicalTraceDigest }) => canonicalTraceDigest))
        .size !== 1
    ) {
      throw new Error("restart pair canonical traces differ");
    }
    if (new Set(pair.map(({ gold }) => digestValue(gold))).size !== 1) {
      throw new Error("restart pair targets differ");
    }
    if (
      new Set(pair.map(({ modelInputDigest }) => modelInputDigest)).size !== 1
    ) {
      throw new Error("restart pair model inputs differ");
    }
  }
}

function observations(testCase) {
  return testCase.modelInput.stream
    .filter(({ type }) => type === "observation")
    .map(({ observation }) => observation);
}

function withoutElapsedTime(modelInput) {
  return {
    ...modelInput,
    stream: modelInput.stream.map((event) =>
      event.type === "clock.advance"
        ? { sequence: event.sequence, type: event.type }
        : event,
    ),
  };
}

function elapsedNanoseconds(testCase) {
  return testCase.modelInput.stream
    .filter(({ type }) => type === "clock.advance")
    .reduce((sum, event) => sum + BigInt(event.deltaNanoseconds), 0n);
}

function assertNoEvaluatorKeys(value, caseId) {
  if (Array.isArray(value)) {
    for (const item of value) assertNoEvaluatorKeys(item, caseId);
    return;
  }
  if (!value || typeof value !== "object") return;
  const forbidden = new Set([
    "caseId",
    "family",
    "stratum",
    "isolation",
    "counterfactual",
    "runner",
    "gold",
  ]);
  for (const [key, child] of Object.entries(value)) {
    if (forbidden.has(key)) {
      throw new Error(
        `${caseId}: evaluator field ${key} leaked into model input`,
      );
    }
    assertNoEvaluatorKeys(child, caseId);
  }
}

function assertExactMapKeys(value, ids, label) {
  if (
    canonicalJson(Object.keys(value).sort()) !== canonicalJson([...ids].sort())
  ) {
    throw new Error(`${label}: keys do not match the declared IDs`);
  }
}

function opaqueId(prefix, value) {
  return `${prefix}-${digestValue(value).slice("sha256:".length, 22)}`;
}

function uniqueModalId(distribution) {
  const maximum = Math.max(...Object.values(distribution));
  const winners = Object.entries(distribution).filter(
    ([, probability]) => Math.abs(probability - maximum) <= 1e-12,
  );
  return winners.length === 1 ? winners[0][0] : null;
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

async function main() {
  if (process.argv.length !== 3 || process.argv[2] !== "--write") {
    throw new Error("usage: materialize.mjs --write");
  }
  const artifacts = await writeTemporalCoordinationAudit();
  process.stdout.write(
    `materialized ${artifacts.cases.length} temporal-coordination audit cases\n`,
  );
}

if (isMain(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : error}\n`);
    process.exitCode = 1;
  });
}
