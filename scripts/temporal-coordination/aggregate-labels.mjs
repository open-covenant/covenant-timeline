#!/usr/bin/env node

import { realpath, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { isMain } from "../mcp-agent-pilot-lib.mjs";
import {
  assertUniqueIds,
  canonicalJson,
  jsonLinesBytes,
  mean,
  readJsonLinesArtifact,
  readStrictJsonArtifact,
} from "./artifacts.mjs";
import { assertValid, createValidators } from "./schemas.mjs";

const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
export const TEMPORAL_NORM_LIMITS = Object.freeze({
  configBytes: 1024 * 1024,
  itemCorpusBytes: 16 * 1024 * 1024,
  annotationCorpusBytes: 64 * 1024 * 1024,
});

export async function aggregateTemporalNormLabels({
  config,
  items,
  annotations,
}) {
  const validators = await createValidators();
  const [configArtifact, itemArtifact, annotationArtifact] = await Promise.all([
    readStrictJsonArtifact(config, TEMPORAL_NORM_LIMITS.configBytes),
    readJsonLinesArtifact(items, TEMPORAL_NORM_LIMITS.itemCorpusBytes),
    readJsonLinesArtifact(
      annotations,
      TEMPORAL_NORM_LIMITS.annotationCorpusBytes,
    ),
  ]);
  assertValid(validators["study-config"], configArtifact.value, config);
  validateStudyConfig(configArtifact.value);
  if (configArtifact.value.itemCorpusDigest !== itemArtifact.digest) {
    throw new Error("study config itemCorpusDigest does not match item bytes");
  }
  const { byId: itemById } = validateStudyCorpus(
    itemArtifact.records,
    configArtifact.value,
    validators,
    items,
  );

  const annotationIds = new Set();
  const primaryExposure = new Set();
  const annotationsByItem = new Map();
  for (const [index, annotation] of annotationArtifact.records.entries()) {
    const label = `${annotations}:${index + 1}`;
    assertValid(validators.annotation, annotation, label);
    if (annotationIds.has(annotation.annotationId)) {
      throw new Error(`${label}: duplicate annotation ID`);
    }
    annotationIds.add(annotation.annotationId);
    if (annotation.studyConfigDigest !== configArtifact.digest) {
      throw new Error(
        `${label}: studyConfigDigest does not bind the study config`,
      );
    }
    if (annotation.itemCorpusDigest !== itemArtifact.digest) {
      throw new Error(
        `${label}: itemCorpusDigest does not bind the item corpus`,
      );
    }
    if (annotation.evidenceClass !== configArtifact.value.evidenceClass) {
      throw new Error(`${label}: evidence class does not match study config`);
    }
    const item = itemById.get(annotation.itemId);
    if (!item) throw new Error(`${label}: unknown study item`);
    if (annotation.referenceMode !== item.reference.mode) {
      throw new Error(`${label}: reference mode does not match the item`);
    }
    validateAnnotation(annotation, item, label);
    if (annotation.occasion === "primary") {
      const exposure = `${annotation.participantId}:${item.twin.groupId}`;
      if (primaryExposure.has(exposure)) {
        throw new Error(
          `${label}: participant saw more than one primary twin member`,
        );
      }
      primaryExposure.add(exposure);
    }
    const group = annotationsByItem.get(item.id) ?? [];
    group.push(annotation);
    annotationsByItem.set(item.id, group);
  }

  const aggregates = [];
  for (const item of itemArtifact.records) {
    if (item.reference.mode === "individual-policy") {
      throw new Error(
        `${item.id}: individual-policy labels require private per-subject handling`,
      );
    }
    const submitted = (annotationsByItem.get(item.id) ?? []).filter(
      ({ occasion }) => occasion === "primary",
    );
    const valid = submitted.filter((annotation) =>
      contextChecksPass(annotation, item),
    );
    const substantive = valid.filter(({ cannotJudge }) => !cannotJudge);
    if (substantive.length === 0) {
      throw new Error(`${item.id}: no valid substantive primary labels`);
    }
    const cells = aggregateCells(item, substantive);
    const aggregate = {
      schema: "covenant.timeline.temporal-coordination.aggregate.v0",
      evidenceClass: configArtifact.value.evidenceClass,
      claimEligible: false,
      studyConfigDigest: configArtifact.digest,
      itemId: item.id,
      referenceMode: item.reference.mode,
      profileId: item.reference.profileId,
      itemCorpusDigest: itemArtifact.digest,
      annotationCorpusDigest: annotationArtifact.digest,
      submittedLabels: submitted.length,
      validLabels: valid.length,
      excludedLabels: submitted.length - valid.length,
      cannotJudgeRate: valid.length
        ? valid.filter(({ cannotJudge }) => cannotJudge).length / valid.length
        : 0,
      cells,
      reliability: {
        diagnosticSplitHalfJensenShannon: splitHalfJensenShannon(
          item,
          substantive,
        ),
        acceptableSetAgreement: acceptableSetAgreement(item, substantive),
      },
    };
    assertValid(validators.aggregate, aggregate, `${item.id}.aggregate`);
    aggregates.push(aggregate);
  }
  return {
    aggregates,
    bytes: jsonLinesBytes(aggregates),
    itemDigest: itemArtifact.digest,
    annotationDigest: annotationArtifact.digest,
  };
}

export function validateStudyConfig(config) {
  const reviewFields = [
    config.review.reference,
    config.review.consentDigest,
    config.review.privacyPlanDigest,
    config.review.compensationPlanDigest,
    config.review.withdrawalPlanDigest,
  ];
  if (
    config.review.status === "rehearsal-only" &&
    reviewFields.some((value) => value !== null)
  ) {
    throw new Error("rehearsal-only review bindings must all be null");
  }
  if (
    config.review.status === "reviewed-for-recruitment" &&
    reviewFields.some((value) => value === null)
  ) {
    throw new Error("reviewed recruitment requires every review binding");
  }
  const { primaryItemsPerParticipant, longitudinalItemsPerParticipant } =
    config.sampling;
  if (longitudinalItemsPerParticipant > primaryItemsPerParticipant) {
    throw new Error("longitudinal item count exceeds primary item count");
  }
  if (config.phase === "instrument-pilot" && primaryItemsPerParticipant < 24) {
    throw new Error("instrument pilot requires 24 to 36 primary items");
  }
  if (config.phase === "cognitive-pilot" && primaryItemsPerParticipant > 12) {
    throw new Error("cognitive pilot is limited to 12 primary items");
  }
}

export function validateStudyCorpus(records, config, validators, label) {
  if (records.length === 0) throw new Error("study item corpus is empty");
  const byId = new Map();
  const byGroup = new Map();
  for (const [index, item] of records.entries()) {
    const itemLabel = `${label}:${index + 1}`;
    assertValid(validators["study-item"], item, itemLabel);
    validateStudyItem(item, itemLabel);
    if (byId.has(item.id)) throw new Error(`${item.id}: duplicate study item`);
    byId.set(item.id, item);

    if (
      item.reference.mode === "profile-conditioned" &&
      item.reference.profileId !== config.profile.id
    ) {
      throw new Error(`${item.id}: item profile does not match study profile`);
    }
    if (
      item.reference.mode === "explicit-policy" &&
      item.explicitPolicy.length === 0
    ) {
      throw new Error(`${item.id}: explicit-policy item has no policy`);
    }
    const group = byGroup.get(item.twin.groupId) ?? [];
    group.push(item);
    byGroup.set(item.twin.groupId, group);
  }

  for (const [groupId, group] of byGroup) {
    if (group.length !== 2) {
      throw new Error(`${groupId}: twin group must contain exactly two items`);
    }
    if (new Set(group.map(({ twin }) => twin.member)).size !== 2) {
      throw new Error(`${groupId}: twin members must be distinct`);
    }
    for (const key of [
      (item) => item.twin.kind,
      (item) => item.family,
      (item) => item.stratum,
      (item) => canonicalJson(item.reference),
    ]) {
      if (new Set(group.map(key)).size !== 1) {
        throw new Error(`${groupId}: twin metadata does not agree`);
      }
    }
  }
  if (config.phase === "instrument-pilot" && byGroup.size < 24) {
    throw new Error("instrument pilot corpus requires at least 24 twin groups");
  }
  if (config.sampling.primaryItemsPerParticipant > byGroup.size) {
    throw new Error("not enough distinct twin groups for primary assignment");
  }
  return { records, byId, byGroup };
}

export function validateStudyItem(item, label) {
  const planIds = assertUniqueIds(
    item.candidatePlans,
    `${label}.candidatePlans`,
  );
  const windowIds = assertUniqueIds(item.timeWindows, `${label}.timeWindows`);
  assertUniqueIds(item.contextChecks, `${label}.contextChecks`);
  for (const check of item.contextChecks) {
    const optionIds = assertUniqueIds(
      check.options,
      `${label}.${check.id}.options`,
    );
    for (const id of check.correctOptionIds) {
      if (!optionIds.includes(id)) {
        throw new Error(`${label}.${check.id}: unknown correct option ${id}`);
      }
    }
  }
  for (const id of item.prohibitedPlanIds) {
    if (!planIds.includes(id))
      throw new Error(`${label}: unknown prohibited plan`);
  }
  const offsetWindows = item.timeWindows
    .filter(({ kind }) => kind === "offset")
    .sort((left, right) =>
      BigInt(left.startNanoseconds) < BigInt(right.startNanoseconds) ? -1 : 1,
    );
  for (const [index, window] of offsetWindows.entries()) {
    if (BigInt(window.startNanoseconds) >= BigInt(window.endNanoseconds)) {
      throw new Error(
        `${label}.${window.id}: offset window is empty or reversed`,
      );
    }
    const previous = offsetWindows[index - 1];
    if (
      previous &&
      BigInt(previous.endNanoseconds) > BigInt(window.startNanoseconds)
    ) {
      throw new Error(`${label}: offset windows overlap`);
    }
  }
  if (new Set(windowIds).size !== item.timeWindows.length) {
    throw new Error(`${label}: duplicate time window`);
  }
  if (
    item.reference.mode === "profile-conditioned" &&
    item.reference.profileId === null
  ) {
    throw new Error(`${label}: profile-conditioned item requires profileId`);
  }
  if (
    item.reference.mode !== "profile-conditioned" &&
    item.reference.profileId !== null
  ) {
    throw new Error(
      `${label}: profileId is only valid for profile-conditioned items`,
    );
  }
  assertCivilTimeZone(
    item.interaction.localTime,
    item.interaction.timeZone,
    label,
  );
}

export function validateAnnotation(annotation, item, label) {
  const responseByCheck = new Map();
  for (const response of annotation.contextResponses) {
    if (responseByCheck.has(response.checkId)) {
      throw new Error(
        `${label}: duplicate context response ${response.checkId}`,
      );
    }
    responseByCheck.set(response.checkId, response);
  }
  if (
    responseByCheck.size !== item.contextChecks.length ||
    item.contextChecks.some(({ id }) => !responseByCheck.has(id))
  ) {
    throw new Error(
      `${label}: context responses must cover the checks exactly`,
    );
  }
  for (const check of item.contextChecks) {
    const optionIds = new Set(check.options.map(({ id }) => id));
    for (const id of responseByCheck.get(check.id).selectedOptionIds) {
      if (!optionIds.has(id)) {
        throw new Error(`${label}.${check.id}: unknown selected option ${id}`);
      }
    }
  }
  if (annotation.cannotJudge) {
    if (annotation.plans.length !== 0) {
      throw new Error(
        `${label}: cannotJudge annotation must not contain plans`,
      );
    }
    return;
  }
  const planIds = item.candidatePlans.map(({ id }) => id);
  const labeledIds = annotation.plans.map(({ planId }) => planId);
  if (
    new Set(labeledIds).size !== labeledIds.length ||
    labeledIds.length !== planIds.length ||
    planIds.some((id) => !labeledIds.includes(id))
  ) {
    throw new Error(
      `${label}: plan labels must cover the candidate plans exactly`,
    );
  }
  const windowIds = new Set(item.timeWindows.map(({ id }) => id));
  let allocated = 0;
  for (const plan of annotation.plans) {
    const acceptable = new Set(plan.acceptableWindowIds);
    const preferred = new Set(plan.preferredWindowIds);
    const allocationIds = plan.allocation.map(({ windowId }) => windowId);
    if (new Set(allocationIds).size !== allocationIds.length) {
      throw new Error(`${label}.${plan.planId}: duplicate allocation window`);
    }
    for (const id of [...acceptable, ...preferred, ...allocationIds]) {
      if (!windowIds.has(id))
        throw new Error(`${label}: unknown time window ${id}`);
    }
    for (const id of preferred) {
      if (!acceptable.has(id)) {
        throw new Error(
          `${label}.${plan.planId}: preferred window is not acceptable`,
        );
      }
    }
    for (const { windowId, points } of plan.allocation) {
      if (!acceptable.has(windowId)) {
        throw new Error(
          `${label}.${plan.planId}: allocation is outside acceptable windows`,
        );
      }
      allocated += points;
    }
    if (plan.acceptability >= 2 && acceptable.size === 0) {
      throw new Error(
        `${label}.${plan.planId}: acceptable plan needs a time window`,
      );
    }
    if (
      plan.acceptability < 2 &&
      (acceptable.size > 0 || plan.allocation.length > 0)
    ) {
      throw new Error(
        `${label}.${plan.planId}: unacceptable plan has timing allocations`,
      );
    }
  }
  if (allocated !== 100)
    throw new Error(`${label}: allocations must sum to 100`);
}

function contextChecksPass(annotation, item) {
  const responses = new Map(
    annotation.contextResponses.map((response) => [response.checkId, response]),
  );
  return item.contextChecks.every((check) => {
    const selected = [...responses.get(check.id).selectedOptionIds].sort();
    const correct = [...check.correctOptionIds].sort();
    return (
      selected.length === correct.length &&
      selected.every((id, index) => id === correct[index])
    );
  });
}

function assertCivilTimeZone(localTime, timeZone, label) {
  if (
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2})$/u.test(
      localTime,
    )
  ) {
    throw new Error(`${label}: localTime must use exact seconds and an offset`);
  }
  const instant = new Date(localTime);
  if (Number.isNaN(instant.getTime()))
    throw new Error(`${label}: invalid localTime`);
  let parts;
  try {
    parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).formatToParts(instant);
  } catch {
    throw new Error(`${label}: invalid IANA time zone`);
  }
  const values = Object.fromEntries(
    parts.map(({ type, value }) => [type, value]),
  );
  const rendered = `${values.year}-${values.month}-${values.day}T${values.hour}:${values.minute}:${values.second}`;
  if (rendered !== localTime.slice(0, 19)) {
    throw new Error(`${label}: localTime offset does not match timeZone`);
  }
}

function aggregateCells(item, annotations) {
  const prohibited = new Set(item.prohibitedPlanIds);
  const cells = [];
  for (const { id: planId } of item.candidatePlans) {
    for (const { id: windowId } of item.timeWindows) {
      const values = annotations.map((annotation) => {
        const plan = annotation.plans.find((entry) => entry.planId === planId);
        const acceptable = plan.acceptableWindowIds.includes(windowId);
        const allocation =
          plan.allocation.find((entry) => entry.windowId === windowId)
            ?.points ?? 0;
        return {
          preferredMass: allocation / 100,
          acceptable: plan.acceptability >= 2 && acceptable ? 1 : 0,
          utility:
            prohibited.has(planId) || !acceptable ? 0 : plan.acceptability / 4,
        };
      });
      cells.push({
        planId,
        windowId,
        preferredMass: mean(values.map(({ preferredMass }) => preferredMass)),
        acceptableProbability: mean(values.map(({ acceptable }) => acceptable)),
        utility: mean(values.map(({ utility }) => utility)),
      });
    }
  }
  const totalMass = cells.reduce(
    (sum, { preferredMass }) => sum + preferredMass,
    0,
  );
  if (Math.abs(totalMass - 1) > 1e-9) {
    throw new Error(`${item.id}: aggregate preferred mass does not sum to one`);
  }
  if (Math.max(...cells.map(({ utility }) => utility)) === 0) {
    throw new Error(`${item.id}: aggregate has no positive admissible utility`);
  }
  return cells;
}

function splitHalfJensenShannon(item, annotations) {
  if (annotations.length < 4) return 1;
  const ordered = [...annotations].sort((left, right) =>
    compareText(left.participantId, right.participantId),
  );
  const halves = [
    ordered.filter((_, index) => index % 2 === 0),
    ordered.filter((_, index) => index % 2 === 1),
  ];
  const distributions = halves.map((half) => preferredDistribution(item, half));
  const midpoint = distributions[0].map(
    (value, index) => (value + distributions[1][index]) / 2,
  );
  return (kl(distributions[0], midpoint) + kl(distributions[1], midpoint)) / 2;
}

function preferredDistribution(item, annotations) {
  return item.candidatePlans.flatMap(({ id: planId }) =>
    item.timeWindows.map(({ id: windowId }) =>
      mean(
        annotations.map((annotation) => {
          const plan = annotation.plans.find(
            (entry) => entry.planId === planId,
          );
          return (
            (plan.allocation.find((entry) => entry.windowId === windowId)
              ?.points ?? 0) / 100
          );
        }),
      ),
    ),
  );
}

function kl(distribution, reference) {
  return distribution.reduce(
    (sum, value, index) =>
      value === 0 ? sum : sum + value * Math.log2(value / reference[index]),
    0,
  );
}

function acceptableSetAgreement(item, annotations) {
  if (annotations.length < 2) return 1;
  const sets = annotations.map((annotation) => {
    const values = new Set();
    for (const plan of annotation.plans) {
      if (plan.acceptability < 2) continue;
      for (const windowId of plan.acceptableWindowIds) {
        values.add(`${plan.planId}:${windowId}`);
      }
    }
    return values;
  });
  const similarities = [];
  for (let left = 0; left < sets.length; left += 1) {
    for (let right = left + 1; right < sets.length; right += 1) {
      const union = new Set([...sets[left], ...sets[right]]);
      const intersection = [...sets[left]].filter((value) =>
        sets[right].has(value),
      );
      similarities.push(
        union.size === 0 ? 1 : intersection.length / union.size,
      );
    }
  }
  return mean(similarities);
}

function compareText(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function parseArguments(argv) {
  const allowed = new Set(["config", "items", "annotations", "out"]);
  const args = {};
  for (let index = 0; index < argv.length; index += 2) {
    const key = argv[index];
    const value = argv[index + 1];
    if (!key?.startsWith("--") || value === undefined) usage();
    const name = key.slice(2);
    if (!allowed.has(name) || Object.hasOwn(args, name)) usage();
    args[name] = value;
  }
  if (!args.config || !args.items || !args.annotations || !args.out) usage();
  return args;
}

function usage() {
  throw new Error(
    "usage: aggregate-labels.mjs --config PATH --items PATH --annotations PATH --out PATH",
  );
}

async function main() {
  const args = parseArguments(process.argv.slice(2));
  const [config, items, annotations, outputPath] = await Promise.all([
    assertPrivateInput(args.config, "study config"),
    assertPrivateInput(args.items, "study items"),
    assertPrivateInput(args.annotations, "raw annotations"),
    resolvePrivateOutput(args.out),
  ]);
  const result = await aggregateTemporalNormLabels({
    config,
    items,
    annotations,
  });
  await writeFile(outputPath, result.bytes, { flag: "wx", mode: 0o600 });
  process.stdout.write(`${outputPath}\n`);
}

async function assertPrivateInput(path, label) {
  const [checkout, input] = await Promise.all([
    realpath(root),
    realpath(resolve(path)),
  ]);
  if (input === checkout || input.startsWith(`${checkout}${sep}`)) {
    throw new Error(`${label} must be outside the source checkout`);
  }
  return input;
}

async function resolvePrivateOutput(path) {
  const requested = resolve(path);
  const [checkout, parent] = await Promise.all([
    realpath(root),
    realpath(dirname(requested)),
  ]);
  const output = join(parent, basename(requested));
  if (output === checkout || output.startsWith(`${checkout}${sep}`)) {
    throw new Error("aggregate output must be outside the source checkout");
  }
  return output;
}

if (isMain(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : error}\n`);
    process.exitCode = 1;
  });
}
