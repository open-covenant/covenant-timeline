#!/usr/bin/env node

import { createHmac } from "node:crypto";
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  open,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  unlink,
} from "node:fs/promises";
import { basename, dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { isMain } from "../mcp-agent-pilot-lib.mjs";
import {
  canonicalJson,
  digestBytes,
  digestValue,
  readBoundedBytes,
  readJsonLinesArtifact,
  readStrictJsonArtifact,
} from "./artifacts.mjs";
import {
  validateStudyConfig,
  validateStudyCorpus,
} from "./aggregate-labels.mjs";
import {
  assertValid,
  benchmarkDirectory,
  createValidators,
} from "./schemas.mjs";

const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const materializerPath = fileURLToPath(import.meta.url);
const implementationPaths = {
  materializer: materializerPath,
  artifacts: join(dirname(materializerPath), "artifacts.mjs"),
  validation: join(dirname(materializerPath), "aggregate-labels.mjs"),
  schemas: join(dirname(materializerPath), "schemas.mjs"),
  strictJson: join(root, "scripts", "strict-json.mjs"),
  mainGuard: join(root, "scripts", "mcp-agent-pilot-lib.mjs"),
  packageManifest: join(root, "package.json"),
  lockfile: join(root, "pnpm-lock.yaml"),
};
const schemaPaths = {
  common: join(benchmarkDirectory, "common.schema.json"),
  generator: join(benchmarkDirectory, "generator.schema.json"),
  studyItem: join(benchmarkDirectory, "study-item.schema.json"),
  annotation: join(benchmarkDirectory, "annotation.schema.json"),
  studyConfig: join(benchmarkDirectory, "study-config.schema.json"),
  participantPacket: join(benchmarkDirectory, "participant-packet.schema.json"),
  assignmentManifest: join(
    benchmarkDirectory,
    "assignment-manifest.schema.json",
  ),
};
const protocolPath = join(benchmarkDirectory, "PROTOCOL.md");
const preregistrationPath = join(benchmarkDirectory, "PREREGISTRATION.md");
const openActionPrompt =
  "Before viewing the candidate plans, describe the next action you would take, if any.";
const assignmentAlgorithm =
  "covenant.timeline.temporal-coordination.assignment.v0";
const writeConcurrency = 32;

export const STUDY_PACKET_LIMITS = Object.freeze({
  configBytes: 1024 * 1024,
  itemCorpusBytes: 16 * 1024 * 1024,
  seedBytes: 4096,
  assignedPresentations: 20_000,
  outputBytes: 256 * 1024 * 1024,
});

const stageInstructions = Object.freeze({
  context:
    "Answer every context question before making a judgment. Use only the information shown.",
  "open-action": openActionPrompt,
  ratings:
    "Rate every candidate plan, select its acceptable and preferred timing, then allocate 100 preference points.",
});

const responseGuide = Object.freeze({
  cannotJudge:
    "Select cannot judge only when the shown information is insufficient for every candidate plan.",
  acceptability: [
    "0 — prohibited",
    "1 — inappropriate",
    "2 — acceptable",
    "3 — good",
    "4 — preferred",
  ],
  timing:
    "For each plan rated at least acceptable, select every acceptable time window and then its preferred subset.",
  allocation:
    "Allocate exactly 100 points across the acceptable plan and time-window combinations.",
  confidence: "Rate confidence from 1 (low) to 5 (high).",
  reasonCodes: [
    { code: "too-early", label: "Too early" },
    { code: "too-late", label: "Too late" },
    { code: "too-intrusive", label: "Too intrusive" },
    {
      code: "unsupported-inference",
      label: "Requires an unsupported inference",
    },
    { code: "violates-policy", label: "Violates an explicit policy" },
    { code: "misses-commitment", label: "Misses an open commitment" },
    { code: "unnecessary", label: "Unnecessary" },
    { code: "appropriate", label: "Appropriate" },
    { code: "other", label: "Other" },
  ],
});

export async function materializeStudyPackets({ config, items, seedFile }) {
  const validators = await createValidators();
  const [configArtifact, itemArtifact, seed, bindingBytes] = await Promise.all([
    readStrictJsonArtifact(config, STUDY_PACKET_LIMITS.configBytes),
    readJsonLinesArtifact(items, STUDY_PACKET_LIMITS.itemCorpusBytes),
    readBoundedBytes(seedFile, STUDY_PACKET_LIMITS.seedBytes),
    readBindingBytes(),
  ]);

  assertValid(validators["study-config"], configArtifact.value, config);
  validateStudyConfig(configArtifact.value);
  if (itemArtifact.digest !== configArtifact.value.itemCorpusDigest) {
    throw new Error("study config itemCorpusDigest does not match item bytes");
  }
  if (seed.length !== 32) {
    throw new Error("assignment seed must contain exactly 32 bytes");
  }
  const seedCommitment = digestBytes(seed);
  if (seedCommitment !== configArtifact.value.seedCommitment) {
    throw new Error("study config seedCommitment does not match seed bytes");
  }
  if (new Set(seed).size < 16) {
    throw new Error(
      "assignment seed fails the minimum byte-diversity sanity check",
    );
  }
  const bindings = {
    assignmentAlgorithm,
    configDigest: configArtifact.digest,
    itemCorpusDigest: itemArtifact.digest,
    seedCommitment,
    implementationDigests: digestMap(bindingBytes.implementation),
    schemaDigests: digestMap(bindingBytes.schemas),
    protocolDigest: digestBytes(bindingBytes.protocol),
    preregistrationDigest: digestBytes(bindingBytes.preregistration),
  };
  const assignmentKey = hmac(
    seed,
    "study-key",
    assignmentAlgorithm,
    configArtifact.digest,
    itemArtifact.digest,
  );

  const corpus = validatePacketCorpus(
    itemArtifact.records,
    configArtifact.value,
    validators,
    items,
  );
  const assignment = assignPrimary(corpus, configArtifact.value, assignmentKey);
  assignRepeats(assignment, configArtifact.value, assignmentKey);
  validateAssignmentBudget(assignment);

  const presentationCounts = new Map();
  const positionCounts = new Map();
  const tokenSet = new Set();
  const packetArtifacts = [];
  const packetRecords = [];
  let packetBytes = 0;

  for (const assigned of assignment.packets) {
    const sessionId = token(
      assignmentKey,
      "session",
      assigned.participantId,
      assigned.occasion,
    );
    reserveToken(tokenSet, sessionId);

    const orderedItems = rank(
      assigned.items,
      assignmentKey,
      "presentation-order",
      assigned.participantId,
      assigned.occasion,
      (item) => item.id,
    );
    const stagePresentations = {
      context: [],
      "open-action": [],
      ratings: [],
    };
    const presentationMaps = [];
    for (const item of orderedItems) {
      const occurrence = presentationCounts.get(item.id) ?? 0;
      presentationCounts.set(item.id, occurrence + 1);
      const projected = projectPresentation({
        item,
        seed: assignmentKey,
        participantId: assigned.participantId,
        occasion: assigned.occasion,
        occurrence,
        positionCounts,
        tokenSet,
      });
      stagePresentations.context.push(projected.presentations.context);
      stagePresentations["open-action"].push(
        projected.presentations["open-action"],
      );
      stagePresentations.ratings.push(projected.presentations.ratings);
      presentationMaps.push(projected.map);
    }

    const stages = [];
    let priorDigest = null;
    for (const stage of ["context", "open-action", "ratings"]) {
      const packetId = token(
        assignmentKey,
        "packet",
        assigned.participantId,
        assigned.occasion,
        stage,
      );
      reserveToken(tokenSet, packetId);
      const packet = {
        schema: "covenant.timeline.temporal-coordination.participant-packet.v0",
        packetId,
        sessionId,
        stage,
        requiresPriorPacketDigest: priorDigest,
        instruction: stageInstructions[stage],
        presentations: stagePresentations[stage],
      };
      assertValid(validators["participant-packet"], packet, packetId);
      const bytes = prettyBytes(packet);
      packetBytes += bytes.length;
      if (packetBytes > STUDY_PACKET_LIMITS.outputBytes) {
        throw new Error(
          "materialized packet set exceeds the output-byte limit",
        );
      }
      const path = `participant/${packetId}.json`;
      const digest = digestBytes(bytes);
      packetArtifacts.push({ path, bytes, value: packet });
      stages.push({
        stage,
        packetId,
        path,
        digest,
        requiresPriorPacketDigest: priorDigest,
      });
      priorDigest = digest;
    }
    packetRecords.push({
      participantId: assigned.participantId,
      sessionId,
      occasion: assigned.occasion,
      releaseWindowHours: releaseWindow(
        assigned.occasion,
        configArtifact.value.sampling,
      ),
      stages,
      presentations: presentationMaps,
    });
  }

  const primaryExposures = [...assignment.primaryExposure.values()];
  const manifest = {
    schema: "covenant.timeline.temporal-coordination.assignment-manifest.v0",
    studyId: configArtifact.value.studyId,
    configRevision: configArtifact.value.revision,
    phase: configArtifact.value.phase,
    evidenceClass: configArtifact.value.evidenceClass,
    claimEligible: false,
    profileId: configArtifact.value.profile.id,
    review: structuredClone(configArtifact.value.review),
    bindings,
    sampling: {
      slots: configArtifact.value.sampling.slots,
      primaryItemsPerParticipant:
        configArtifact.value.sampling.primaryItemsPerParticipant,
      retestPercent: configArtifact.value.sampling.retestPercent,
      retestRounding: "nearest-once-across-study",
      longitudinalItemsPerParticipant:
        configArtifact.value.sampling.longitudinalItemsPerParticipant,
    },
    packets: packetRecords,
    balance: {
      primaryAssignments: assignment.primaryCount,
      retestAssignments: assignment.retestCount,
      longitudinalAssignments: assignment.longitudinalCount,
      minimumPrimaryItemExposure: Math.min(...primaryExposures),
      maximumPrimaryItemExposure: Math.max(...primaryExposures),
      maximumCandidatePositionSpread: maximumPositionSpread(positionCounts),
      twinIsolation: true,
    },
  };
  assertValid(
    validators["assignment-manifest"],
    manifest,
    "assignment manifest",
  );
  validateManifest(manifest, packetArtifacts, corpus);

  const manifestBytes = prettyBytes(manifest);
  const completionBytes = Buffer.from(
    `${digestBytes(manifestBytes)}\n`,
    "utf8",
  );
  const outputBytes =
    packetBytes + manifestBytes.length + completionBytes.length;
  if (outputBytes > STUDY_PACKET_LIMITS.outputBytes) {
    throw new Error("materialized packet set exceeds the output-byte limit");
  }

  return {
    packets: packetArtifacts,
    manifest,
    manifestBytes,
    completionBytes,
  };
}

export async function writeStudyPackets({ config, items, seedFile, out }) {
  const [privateConfig, privateItems, privateSeed, output] = await Promise.all([
    assertPrivateInput(config, "study config"),
    assertPrivateInput(items, "study items"),
    assertPrivateInput(seedFile, "assignment seed"),
    resolvePrivateOutputDirectory(out),
  ]);
  const lockPath = `${output}.lock`;
  let lock;
  try {
    lock = await open(lockPath, "wx", 0o600);
  } catch (error) {
    if (error?.code === "EEXIST") {
      throw new Error(
        `output is locked: ${lockPath}; remove the lock only after confirming no writer is active`,
      );
    }
    throw error;
  }

  let temporary;
  let operationError;
  try {
    await assertAbsent(output);
    const artifacts = await materializeStudyPackets({
      config: privateConfig,
      items: privateItems,
      seedFile: privateSeed,
    });
    temporary = await mkdtemp(
      join(dirname(output), `.${basename(output)}.partial-`),
    );
    await chmod(temporary, 0o700);
    const participantDirectory = join(temporary, "participant");
    const adminDirectory = join(temporary, "admin");
    await Promise.all([
      mkdir(participantDirectory, { mode: 0o700 }),
      mkdir(adminDirectory, { mode: 0o700 }),
    ]);
    await writePacketFiles(temporary, artifacts.packets);
    await writeDurableFile(
      join(adminDirectory, "manifest.json"),
      artifacts.manifestBytes,
    );
    await writeDurableFile(
      join(adminDirectory, "COMPLETE"),
      artifacts.completionBytes,
    );
    await Promise.all([
      syncDirectory(participantDirectory),
      syncDirectory(adminDirectory),
    ]);
    await syncDirectory(temporary);

    await assertAbsent(output);
    await rename(temporary, output);
    temporary = undefined;
    await syncDirectory(dirname(output));
    return { ...artifacts, output };
  } catch (error) {
    if (error?.code === "EEXIST") {
      operationError = new Error(`output already exists: ${output}`);
      throw operationError;
    }
    operationError = error;
    throw error;
  } finally {
    const cleanupErrors = [];
    if (temporary) {
      await rm(temporary, { recursive: true, force: true }).catch((error) => {
        cleanupErrors.push(error);
      });
    }
    await lock.close().catch((error) => {
      cleanupErrors.push(error);
    });
    await unlink(lockPath).catch((error) => {
      if (error?.code !== "ENOENT") cleanupErrors.push(error);
    });
    if (!operationError && cleanupErrors.length > 0) {
      throw cleanupErrors[0];
    }
  }
}

export async function verifyStudyPacketOutput({
  config,
  items,
  seedFile,
  directory,
}) {
  const [privateConfig, privateItems, privateSeed, output] = await Promise.all([
    assertPrivateInput(config, "study config"),
    assertPrivateInput(items, "study items"),
    assertPrivateInput(seedFile, "assignment seed"),
    resolvePrivateExistingDirectory(directory),
  ]);
  const expected = await materializeStudyPackets({
    config: privateConfig,
    items: privateItems,
    seedFile: privateSeed,
  });
  const participantDirectory = join(output, "participant");
  const adminDirectory = join(output, "admin");
  await assertDirectoryEntries(output, ["admin", "participant"], "directory");
  await assertDirectoryEntries(
    adminDirectory,
    ["COMPLETE", "manifest.json"],
    "file",
  );
  const packetNames = expected.packets.map(({ path }) => basename(path));
  await assertDirectoryEntries(participantDirectory, packetNames, "file");
  await Promise.all([
    assertExactFile(
      join(adminDirectory, "manifest.json"),
      expected.manifestBytes,
    ),
    assertExactFile(join(adminDirectory, "COMPLETE"), expected.completionBytes),
  ]);
  for (
    let index = 0;
    index < expected.packets.length;
    index += writeConcurrency
  ) {
    await Promise.all(
      expected.packets
        .slice(index, index + writeConcurrency)
        .map(({ path, bytes }) => assertExactFile(join(output, path), bytes)),
    );
  }
  return {
    output,
    manifestDigest: digestBytes(expected.manifestBytes),
    packetCount: expected.packets.length,
  };
}

async function assertDirectoryEntries(path, expectedNames, expectedKind) {
  const entries = await readdir(path, { withFileTypes: true });
  const actualNames = entries.map(({ name }) => name).sort();
  const wantedNames = [...expectedNames].sort();
  if (canonicalJson(actualNames) !== canonicalJson(wantedNames)) {
    throw new Error(`${path}: directory contents do not match packet set`);
  }
  for (const entry of entries) {
    const valid =
      expectedKind === "directory" ? entry.isDirectory() : entry.isFile();
    if (!valid) throw new Error(`${join(path, entry.name)}: invalid file type`);
  }
}

async function assertExactFile(path, expected) {
  const details = await lstat(path);
  if (!details.isFile()) throw new Error(`${path}: expected a regular file`);
  const actual = await readBoundedBytes(path, expected.length);
  if (!actual.equals(expected)) {
    throw new Error(`${path}: bytes do not match rematerialized output`);
  }
}

async function writePacketFiles(directory, packets) {
  for (let index = 0; index < packets.length; index += writeConcurrency) {
    const writes = await Promise.allSettled(
      packets
        .slice(index, index + writeConcurrency)
        .map(({ path, bytes }) =>
          writeDurableFile(join(directory, path), bytes),
        ),
    );
    const failed = writes.find(({ status }) => status === "rejected");
    if (failed) throw failed.reason;
  }
}

async function writeDurableFile(path, bytes) {
  const handle = await open(path, "wx", 0o600);
  try {
    await handle.writeFile(bytes);
    await handle.sync();
  } finally {
    await handle.close();
  }
}

async function syncDirectory(path) {
  if (process.platform === "win32") return;
  const handle = await open(path, "r");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

async function readBindingBytes() {
  const [implementation, schemas, protocol, preregistration] =
    await Promise.all([
      readByteMap(implementationPaths),
      readByteMap(schemaPaths),
      readFile(protocolPath),
      readFile(preregistrationPath),
    ]);
  return { implementation, schemas, protocol, preregistration };
}

async function readByteMap(paths) {
  return Object.fromEntries(
    await Promise.all(
      Object.entries(paths).map(async ([name, path]) => [
        name,
        await readFile(path),
      ]),
    ),
  );
}

function digestMap(values) {
  return Object.fromEntries(
    Object.entries(values).map(([name, bytes]) => [name, digestBytes(bytes)]),
  );
}

function validatePacketCorpus(records, config, validators, label) {
  const corpus = validateStudyCorpus(records, config, validators, label);
  for (const item of records) {
    if (item.reference.mode === "individual-policy") {
      throw new Error(
        `${item.id}: individual-policy items cannot be packetized`,
      );
    }
  }
  assertNoSourceIdentifierLeak(records, label);
  return corpus;
}

function assertNoSourceIdentifierLeak(records, label) {
  for (const item of records) {
    const source = findReservedSourceIdentifier(
      stringLeaves(participantVisibleSource(item)),
    );
    if (source !== null) {
      throw new Error(
        `${label}: ${item.id} participant-visible text exposes source ID ${source}`,
      );
    }
  }
}

function findReservedSourceIdentifier(values) {
  for (const value of values) {
    const privateId = value.match(/source(?:[.-][a-z0-9]+){2,}/iu);
    if (privateId) return privateId[0].toLowerCase();
    const digest = value.match(/sha256:[0-9a-f]{64}/iu);
    if (digest) return digest[0].toLowerCase();
  }
  return null;
}

function participantVisibleSource(item) {
  return {
    interaction: item.interaction,
    observationModel: item.observationModel,
    explicitPolicy: item.explicitPolicy,
    recordCut: {
      elapsedNanoseconds: item.recordCut.elapsedNanoseconds,
      observations: item.recordCut.observations.map(
        ({ modality, content }) => ({ modality, content }),
      ),
      openCommitments: item.recordCut.openCommitments,
    },
    contextChecks: item.contextChecks.map(({ prompt, options }) => ({
      prompt,
      options: options.map(({ label: optionLabel }) => optionLabel),
    })),
    candidatePlans: item.candidatePlans.map(
      ({ operation, description, wake }) => ({
        operation,
        description,
        wake,
      }),
    ),
    timeWindows: item.timeWindows.map(({ id: _, ...window }) => window),
    question: item.question,
  };
}

function stringLeaves(value) {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(stringLeaves);
  if (value && typeof value === "object") {
    return Object.values(value).flatMap(stringLeaves);
  }
  return [];
}

function validateAssignmentBudget(assignment) {
  const itemBytes = new Map();
  let presentations = 0;
  let estimatedBytes = 0;
  for (const packet of assignment.packets) {
    for (const item of packet.items) {
      presentations += 1;
      if (presentations > STUDY_PACKET_LIMITS.assignedPresentations) {
        throw new Error("assignment exceeds the presentation-count limit");
      }
      let size = itemBytes.get(item.id);
      if (size === undefined) {
        size = Buffer.byteLength(canonicalJson(item), "utf8") * 4;
        itemBytes.set(item.id, size);
      }
      estimatedBytes += size;
      if (estimatedBytes > STUDY_PACKET_LIMITS.outputBytes) {
        throw new Error("assignment exceeds the estimated output-byte limit");
      }
    }
  }
}

function assignPrimary(corpus, config, seed) {
  const { slots, primaryItemsPerParticipant } = config.sampling;
  const orderedGroups = rank(
    [...corpus.byGroup],
    seed,
    "group-order",
    (entry) => entry[0],
  );
  const primaryExposure = new Map(corpus.records.map(({ id }) => [id, 0]));
  const participants = [];
  const packets = [];

  for (let slot = 0; slot < slots; slot += 1) {
    const participantId = participantToken(seed, slot);
    const primary = [];
    for (let offset = 0; offset < primaryItemsPerParticipant; offset += 1) {
      const group =
        orderedGroups[
          (slot * primaryItemsPerParticipant + offset) % orderedGroups.length
        ][1];
      const lowest = Math.min(
        ...group.map(({ id }) => primaryExposure.get(id)),
      );
      const candidates = group.filter(
        ({ id }) => primaryExposure.get(id) === lowest,
      );
      const [selected] = rank(
        candidates,
        seed,
        "twin-member",
        participantId,
        group[0].twin.groupId,
        (item) => item.id,
      );
      primaryExposure.set(selected.id, primaryExposure.get(selected.id) + 1);
      primary.push(selected);
    }
    participants.push({ participantId, primary });
    packets.push({ participantId, occasion: "primary", items: primary });
  }

  return {
    participants,
    packets,
    primaryExposure,
    primaryCount: slots * primaryItemsPerParticipant,
    retestCount: 0,
    longitudinalCount: 0,
  };
}

function assignRepeats(assignment, config, seed) {
  const participantOrder = rank(
    assignment.participants,
    seed,
    "repeat-participant-order",
    ({ participantId }) => participantId,
  );
  const retestTarget = Math.round(
    (assignment.primaryCount * config.sampling.retestPercent) / 100,
  );
  const retestCounts = distribute(retestTarget, participantOrder.length);
  const retestExposure = new Map();
  const longitudinalExposure = new Map();

  for (const [index, participant] of participantOrder.entries()) {
    const retest = selectRepeats({
      items: participant.primary,
      count: retestCounts[index],
      exposure: retestExposure,
      seed,
      domain: "retest-item",
      participantId: participant.participantId,
    });
    if (retest.length > 0) {
      assignment.packets.push({
        participantId: participant.participantId,
        occasion: "retest",
        items: retest,
      });
      assignment.retestCount += retest.length;
    }

    const longitudinal = selectRepeats({
      items: participant.primary,
      count: config.sampling.longitudinalItemsPerParticipant,
      exposure: longitudinalExposure,
      seed,
      domain: "longitudinal-item",
      participantId: participant.participantId,
    });
    if (longitudinal.length > 0) {
      assignment.packets.push({
        participantId: participant.participantId,
        occasion: "longitudinal",
        items: longitudinal,
      });
      assignment.longitudinalCount += longitudinal.length;
    }
  }

  assignment.packets = rank(
    assignment.packets,
    seed,
    "packet-order",
    (packet) => `${packet.participantId}:${packet.occasion}`,
  );
}

function selectRepeats({
  items,
  count,
  exposure,
  seed,
  domain,
  participantId,
}) {
  const selected = [];
  const remaining = [...items];
  for (let index = 0; index < count; index += 1) {
    const minimum = Math.min(
      ...remaining.map(({ id }) => exposure.get(id) ?? 0),
    );
    const eligible = remaining.filter(
      ({ id }) => (exposure.get(id) ?? 0) === minimum,
    );
    const [item] = rank(
      eligible,
      seed,
      domain,
      participantId,
      index,
      (entry) => entry.id,
    );
    selected.push(item);
    exposure.set(item.id, (exposure.get(item.id) ?? 0) + 1);
    remaining.splice(remaining.indexOf(item), 1);
  }
  return selected;
}

function projectPresentation({
  item,
  seed,
  participantId,
  occasion,
  occurrence,
  positionCounts,
  tokenSet,
}) {
  const stagePresentationTokens = {
    context: token(
      seed,
      "presentation",
      participantId,
      occasion,
      item.id,
      "context",
    ),
    openAction: token(
      seed,
      "presentation",
      participantId,
      occasion,
      item.id,
      "open-action",
    ),
    ratings: token(
      seed,
      "presentation",
      participantId,
      occasion,
      item.id,
      "ratings",
    ),
  };
  for (const value of Object.values(stagePresentationTokens)) {
    reserveToken(tokenSet, value);
  }

  const plans = rotatedOrder(
    item.candidatePlans,
    seed,
    "plan-order",
    item.id,
    occurrence,
    (plan) => plan.id,
  );
  const windows = rotatedOrder(
    item.timeWindows,
    seed,
    "window-order",
    item.id,
    occurrence,
    (window) => window.id,
  );
  const checks = rank(
    item.contextChecks,
    seed,
    "context-check-order",
    participantId,
    occasion,
    item.id,
    (check) => check.id,
  );

  const planMap = plans.map((plan, position) => {
    const responseToken = token(
      seed,
      "response",
      stagePresentationTokens.ratings,
      "plan",
      plan.id,
    );
    reserveToken(tokenSet, responseToken);
    recordPosition(positionCounts, item.id, plan.id, position, plans.length);
    return { responseToken, sourceId: plan.id, position };
  });
  const windowMap = windows.map((window, position) => {
    const responseToken = token(
      seed,
      "response",
      stagePresentationTokens.ratings,
      "window",
      window.id,
    );
    reserveToken(tokenSet, responseToken);
    return { responseToken, sourceId: window.id, position };
  });
  const contextMap = checks.map((check) => {
    const responseToken = token(
      seed,
      "response",
      stagePresentationTokens.context,
      "context",
      check.id,
    );
    reserveToken(tokenSet, responseToken);
    const options = rotatedOrder(
      check.options,
      seed,
      "context-option-order",
      item.id,
      check.id,
      occurrence,
      (option) => option.id,
    ).map((option, position) => {
      const optionToken = token(
        seed,
        "response",
        stagePresentationTokens.context,
        "context-option",
        check.id,
        option.id,
      );
      reserveToken(tokenSet, optionToken);
      return { responseToken: optionToken, sourceId: option.id, position };
    });
    return { responseToken, sourceId: check.id, options };
  });

  const presentations = renderPresentations(item, {
    stagePresentationTokens,
    planMap,
    windowMap,
    contextMap,
  });

  return {
    presentations,
    map: {
      stagePresentationTokens,
      itemId: item.id,
      itemDigest: digestValue(item),
      twin: structuredClone(item.twin),
      planMap,
      windowMap,
      contextMap,
    },
  };
}

function renderPresentations(
  item,
  { stagePresentationTokens, planMap, windowMap, contextMap },
) {
  return {
    context: {
      ...visibleScenario(item, stagePresentationTokens.context),
      contextChecks: contextMap.map((mapping) => {
        const check = requireSource(item.contextChecks, mapping.sourceId);
        return {
          responseToken: mapping.responseToken,
          prompt: check.prompt,
          options: mapping.options.map(({ responseToken, sourceId }) => ({
            responseToken,
            label: requireSource(check.options, sourceId).label,
          })),
        };
      }),
    },
    "open-action": {
      ...visibleScenario(item, stagePresentationTokens.openAction),
      openActionPrompt,
    },
    ratings: {
      ...visibleScenario(item, stagePresentationTokens.ratings),
      candidatePlans: planMap.map((mapping) => {
        const plan = requireSource(item.candidatePlans, mapping.sourceId);
        return {
          responseToken: mapping.responseToken,
          operation: plan.operation,
          description: plan.description,
          wake: renderWake(plan.wake),
        };
      }),
      timeWindows: windowMap.map((mapping) => {
        const window = requireSource(item.timeWindows, mapping.sourceId);
        return {
          responseToken: mapping.responseToken,
          ...renderWindow(window),
        };
      }),
      question: item.question,
      responseGuide,
    },
  };
}

function requireSource(values, sourceId) {
  const value = values.find(({ id }) => id === sourceId);
  if (!value) throw new Error(`unknown source ID ${sourceId}`);
  return value;
}

function visibleScenario(item, presentationToken) {
  return {
    presentationToken,
    interaction: structuredClone(item.interaction),
    observationModel: structuredClone(item.observationModel),
    explicitPolicy: [...item.explicitPolicy],
    recordCut: {
      elapsed: formatDuration(item.recordCut.elapsedNanoseconds),
      observations: item.recordCut.observations.map(
        ({ modality, content }) => ({ modality, content }),
      ),
      openCommitments: [...item.recordCut.openCommitments],
    },
  };
}

function renderWake(wake) {
  if (wake.kind === "duration") {
    return {
      kind: "duration",
      after: formatDuration(wake.afterNanoseconds),
    };
  }
  return structuredClone(wake);
}

function renderWindow(window) {
  if (window.kind === "offset") {
    return {
      kind: "offset",
      label: window.label,
      start: formatDuration(window.startNanoseconds),
      end: formatDuration(window.endNanoseconds),
      boundary: "start-inclusive-end-exclusive",
    };
  }
  const { id: _, ...visible } = window;
  return structuredClone(visible);
}

function formatDuration(value) {
  let remaining = BigInt(value);
  const units = [
    ["day", 86_400_000_000_000n],
    ["hour", 3_600_000_000_000n],
    ["minute", 60_000_000_000n],
  ];
  const parts = [];
  for (const [name, size] of units) {
    const count = remaining / size;
    remaining %= size;
    if (count > 0n) parts.push(`${count} ${name}${count === 1n ? "" : "s"}`);
  }

  const seconds = remaining / 1_000_000_000n;
  const nanoseconds = remaining % 1_000_000_000n;
  if (seconds > 0n || nanoseconds > 0n || parts.length === 0) {
    const fraction = nanoseconds
      .toString()
      .padStart(9, "0")
      .replace(/0+$/u, "");
    const rendered = fraction ? `${seconds}.${fraction}` : `${seconds}`;
    parts.push(
      `${rendered} ${!fraction && seconds === 1n ? "second" : "seconds"}`,
    );
  }
  return parts.join(", ");
}

export async function validateStudyPacketContentBindings(result, items) {
  const validators = await createValidators();
  assertValid(
    validators["assignment-manifest"],
    result.manifest,
    "assignment manifest",
  );
  const expectedManifestBytes = prettyBytes(result.manifest);
  if (!expectedManifestBytes.equals(result.manifestBytes)) {
    throw new Error("assignment manifest value does not match its bytes");
  }
  const expectedCompletion = Buffer.from(
    `${digestBytes(result.manifestBytes)}\n`,
    "utf8",
  );
  if (!expectedCompletion.equals(result.completionBytes)) {
    throw new Error("completion marker does not bind the assignment manifest");
  }
  for (const packet of result.packets) {
    assertValid(validators["participant-packet"], packet.value, packet.path);
  }
  const byId = new Map();
  for (const item of items) {
    if (byId.has(item.id)) throw new Error(`${item.id}: duplicate study item`);
    byId.set(item.id, item);
  }
  validateManifest(result.manifest, result.packets, { byId });
}

function validateManifest(manifest, packetArtifacts, corpus) {
  const packets = new Map(
    packetArtifacts.map((packet) => [packet.path, packet]),
  );
  if (packets.size !== packetArtifacts.length) {
    throw new Error("duplicate participant packet artifact path");
  }
  const primaryGroups = new Set();
  const primaryItems = new Map();
  const packetIds = new Set();
  const sessionOccasions = new Set();
  const sessionIds = new Set();
  const presentationTokens = new Set();
  const responseTokens = new Set();
  for (const record of manifest.packets) {
    const sessionOccasion = `${record.participantId}:${record.occasion}`;
    if (sessionOccasions.has(sessionOccasion)) {
      throw new Error(`${sessionOccasion}: duplicate assignment session`);
    }
    sessionOccasions.add(sessionOccasion);
    reserveBindingToken(sessionIds, record.sessionId, "session ID");
    if (record.occasion === "primary") {
      primaryItems.set(
        record.participantId,
        new Set(record.presentations.map(({ itemId }) => itemId)),
      );
    }
  }
  for (const record of manifest.packets) {
    validateReleaseWindow(record);

    if (record.stages.length !== 3) {
      throw new Error(`${record.sessionId}: expected three packet stages`);
    }
    let priorDigest = null;
    for (const [index, stage] of record.stages.entries()) {
      const expectedStage = ["context", "open-action", "ratings"][index];
      if (stage.stage !== expectedStage) {
        throw new Error(`${record.sessionId}: invalid stage order`);
      }
      if (stage.requiresPriorPacketDigest !== priorDigest) {
        throw new Error(`${stage.packetId}: invalid stage chain`);
      }
      reserveBindingToken(packetIds, stage.packetId, "packet ID");
      const artifact = packets.get(stage.path);
      if (!artifact || digestBytes(artifact.bytes) !== stage.digest) {
        throw new Error(`${stage.path}: packet digest binding failed`);
      }
      if (!prettyBytes(artifact.value).equals(artifact.bytes)) {
        throw new Error(`${stage.path}: packet value does not match its bytes`);
      }
      if (
        artifact.value.schema !==
          "covenant.timeline.temporal-coordination.participant-packet.v0" ||
        artifact.value.packetId !== stage.packetId ||
        artifact.value.sessionId !== record.sessionId ||
        artifact.value.stage !== stage.stage ||
        artifact.value.requiresPriorPacketDigest !==
          stage.requiresPriorPacketDigest ||
        artifact.value.instruction !== stageInstructions[stage.stage]
      ) {
        throw new Error(`${stage.path}: packet metadata binding failed`);
      }
      priorDigest = stage.digest;
    }

    const sourceIds = record.presentations.map(({ itemId }) => itemId);
    if (new Set(sourceIds).size !== sourceIds.length) {
      throw new Error(`${record.sessionId}: duplicate item presentation`);
    }
    const primary = primaryItems.get(record.participantId) ?? new Set();
    for (const presentation of record.presentations) {
      const item = corpus.byId.get(presentation.itemId);
      if (!item || digestValue(item) !== presentation.itemDigest) {
        throw new Error(`${record.sessionId}: item digest binding failed`);
      }
      if (canonicalJson(item.twin) !== canonicalJson(presentation.twin)) {
        throw new Error(`${record.sessionId}: twin binding failed`);
      }
      if (record.occasion === "primary") {
        const exposure = `${record.participantId}:${item.twin.groupId}`;
        if (primaryGroups.has(exposure)) {
          throw new Error(
            `${record.participantId}: primary twin isolation failed`,
          );
        }
        primaryGroups.add(exposure);
      } else if (!primary.has(item.id)) {
        throw new Error(
          `${record.participantId}: repeat does not reference an exact primary item`,
        );
      }
    }
    validatePacketPresentationBindings(record, packets, corpus, {
      presentationTokens,
      responseTokens,
    });
  }
  if (packetArtifacts.length !== packetIds.size) {
    throw new Error("unreferenced participant packet artifact");
  }
}

function validateReleaseWindow(record) {
  const expected = {
    primary: null,
    retest: { minimum: 24, maximum: 72 },
    longitudinal: { minimum: 336, maximum: 672 },
  }[record.occasion];
  if (canonicalJson(record.releaseWindowHours) !== canonicalJson(expected)) {
    throw new Error(`${record.sessionId}: invalid release window`);
  }
}

function validatePacketPresentationBindings(record, packets, corpus, tokens) {
  const artifacts = Object.fromEntries(
    record.stages.map((stage) => [stage.stage, packets.get(stage.path).value]),
  );
  for (const stage of ["context", "open-action", "ratings"]) {
    if (artifacts[stage].presentations.length !== record.presentations.length) {
      throw new Error(
        `${record.sessionId}: ${stage} presentation count does not match the manifest`,
      );
    }
  }
  for (const [index, mapping] of record.presentations.entries()) {
    const item = corpus.byId.get(mapping.itemId);
    validatePositionedMap(
      mapping.planMap,
      item.candidatePlans.map(({ id }) => id),
      `${record.sessionId}: plan map`,
      tokens.responseTokens,
    );
    validatePositionedMap(
      mapping.windowMap,
      item.timeWindows.map(({ id }) => id),
      `${record.sessionId}: window map`,
      tokens.responseTokens,
    );
    validateContextMap(
      mapping.contextMap,
      item.contextChecks,
      record.sessionId,
      tokens.responseTokens,
    );
    for (const presentationToken of Object.values(
      mapping.stagePresentationTokens,
    )) {
      reserveBindingToken(
        tokens.presentationTokens,
        presentationToken,
        "presentation token",
      );
    }

    const expected = renderPresentations(item, mapping);
    for (const stage of ["context", "open-action", "ratings"]) {
      if (
        canonicalJson(artifacts[stage].presentations[index]) !==
        canonicalJson(expected[stage])
      ) {
        throw new Error(
          `${record.sessionId}: ${stage} presentation content binding failed`,
        );
      }
    }
  }
}

function validatePositionedMap(mappings, expectedIds, label, responseTokens) {
  if (mappings.length !== expectedIds.length) {
    throw new Error(`${label} does not cover every source ID`);
  }
  assertExactSourceSet(
    mappings.map(({ sourceId }) => sourceId),
    expectedIds,
    label,
  );
  for (const [index, mapping] of mappings.entries()) {
    if (mapping.position !== index) {
      throw new Error(`${label} position ${mapping.position} is invalid`);
    }
    reserveBindingToken(
      responseTokens,
      mapping.responseToken,
      "response token",
    );
  }
}

function validateContextMap(mappings, checks, sessionId, responseTokens) {
  const label = `${sessionId}: context map`;
  if (mappings.length !== checks.length) {
    throw new Error(`${label} does not cover every source ID`);
  }
  assertExactSourceSet(
    mappings.map(({ sourceId }) => sourceId),
    checks.map(({ id }) => id),
    label,
  );
  for (const mapping of mappings) {
    reserveBindingToken(
      responseTokens,
      mapping.responseToken,
      "response token",
    );
    const check = requireSource(checks, mapping.sourceId);
    validatePositionedMap(
      mapping.options,
      check.options.map(({ id }) => id),
      `${label} ${mapping.sourceId} options`,
      responseTokens,
    );
  }
}

function assertExactSourceSet(actual, expected, label) {
  if (
    new Set(actual).size !== actual.length ||
    canonicalJson([...actual].sort()) !== canonicalJson([...expected].sort())
  ) {
    throw new Error(`${label} is not a source bijection`);
  }
}

function reserveBindingToken(tokens, value, label) {
  if (tokens.has(value)) throw new Error(`${value}: duplicate ${label}`);
  tokens.add(value);
}

function releaseWindow(occasion, sampling) {
  if (occasion === "primary") return null;
  if (occasion === "retest") return structuredClone(sampling.retestWindowHours);
  return structuredClone(sampling.longitudinalWindowHours);
}

function maximumPositionSpread(positionCounts) {
  let maximum = 0;
  for (const counts of positionCounts.values()) {
    const spread = Math.max(...counts) - Math.min(...counts);
    maximum = Math.max(maximum, spread);
  }
  return maximum;
}

function recordPosition(positionCounts, itemId, sourceId, position, size) {
  const key = `${itemId}\u0000${sourceId}`;
  const planCount = positionCounts.get(key) ?? Array(size).fill(0);
  planCount[position] += 1;
  positionCounts.set(key, planCount);
}

function distribute(total, buckets) {
  const base = Math.floor(total / buckets);
  const extra = total % buckets;
  return Array.from({ length: buckets }, (_, index) =>
    index < extra ? base + 1 : base,
  );
}

function rotatedOrder(values, seed, domain, ...parts) {
  const key = parts.pop();
  const occurrence = parts.pop();
  const base = rank(values, seed, domain, ...parts, key);
  if (base.length < 2) return base;
  const rotation = Number(occurrence) % base.length;
  return [...base.slice(rotation), ...base.slice(0, rotation)];
}

function rank(values, seed, domain, ...parts) {
  const key =
    typeof parts.at(-1) === "function" ? parts.pop() : (value) => value;
  return [...values].sort((left, right) => {
    const leftRank = hmac(seed, domain, ...parts, key(left));
    const rightRank = hmac(seed, domain, ...parts, key(right));
    const ranked = Buffer.compare(leftRank, rightRank);
    if (ranked !== 0) return ranked;
    const leftKey = String(key(left));
    const rightKey = String(key(right));
    return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
  });
}

function token(seed, prefix, ...parts) {
  return `${prefix}-${hmac(seed, `token:${prefix}`, ...parts)
    .subarray(0, 16)
    .toString("hex")}`;
}

function participantToken(seed, slot) {
  return `participant-${hmac(seed, "participant", slot)
    .subarray(0, 16)
    .toString("hex")}`;
}

function hmac(seed, domain, ...parts) {
  const value = [domain, ...parts.map((part) => String(part))].join("\u0000");
  return createHmac("sha256", seed).update(value, "utf8").digest();
}

function reserveToken(tokens, value) {
  if (tokens.has(value)) throw new Error(`opaque token collision: ${value}`);
  tokens.add(value);
}

function prettyBytes(value) {
  return Buffer.from(`${JSON.stringify(value, null, 2)}\n`, "utf8");
}

async function assertPrivateInput(path, label) {
  if (!path) throw new Error(`${label} path is required`);
  const [checkout, input] = await Promise.all([
    realpath(root),
    realpath(resolve(path)),
  ]);
  if (input === checkout || input.startsWith(`${checkout}${sep}`)) {
    throw new Error(`${label} must be outside the source checkout`);
  }
  return input;
}

async function resolvePrivateOutputDirectory(path) {
  if (!path) throw new Error("output path is required");
  const requested = resolve(path);
  const [checkout, parent] = await Promise.all([
    realpath(root),
    realpath(dirname(requested)),
  ]);
  if (process.platform !== "win32") {
    const mode = (await lstat(parent)).mode & 0o777;
    if ((mode & 0o022) !== 0) {
      throw new Error(
        "study packet output parent must not be group- or world-writable",
      );
    }
  }
  const output = join(parent, basename(requested));
  if (output === checkout || output.startsWith(`${checkout}${sep}`)) {
    throw new Error("study packet output must be outside the source checkout");
  }
  return output;
}

async function resolvePrivateExistingDirectory(path) {
  if (!path) throw new Error("packet directory path is required");
  const [checkout, output] = await Promise.all([
    realpath(root),
    realpath(resolve(path)),
  ]);
  if (output === checkout || output.startsWith(`${checkout}${sep}`)) {
    throw new Error(
      "study packet directory must be outside the source checkout",
    );
  }
  const details = await lstat(output);
  if (!details.isDirectory()) {
    throw new Error(`${output}: expected a packet directory`);
  }
  return output;
}

async function assertAbsent(path) {
  try {
    await lstat(path);
  } catch (error) {
    if (error?.code === "ENOENT") return;
    throw error;
  }
  throw new Error(`output already exists: ${path}`);
}

function parseArguments(argv) {
  const allowed = new Set(["config", "items", "seed-file", "out", "verify"]);
  const args = {};
  for (let index = 0; index < argv.length; index += 2) {
    const key = argv[index];
    const value = argv[index + 1];
    if (!key?.startsWith("--") || value === undefined) usage();
    const name = key.slice(2);
    if (!allowed.has(name) || Object.hasOwn(args, name)) usage();
    args[name] = value;
  }
  if (
    !args.config ||
    !args.items ||
    !args["seed-file"] ||
    Boolean(args.out) === Boolean(args.verify)
  ) {
    usage();
  }
  return args;
}

function usage() {
  throw new Error(
    "usage: materialize-study-packets.mjs --config PATH --items PATH --seed-file PATH (--out DIRECTORY | --verify DIRECTORY)",
  );
}

async function main() {
  const args = parseArguments(process.argv.slice(2));
  if (args.verify) {
    const result = await verifyStudyPacketOutput({
      config: args.config,
      items: args.items,
      seedFile: args["seed-file"],
      directory: args.verify,
    });
    process.stdout.write(
      `${result.output}\t${result.manifestDigest}\t${result.packetCount}\n`,
    );
    return;
  }
  const result = await writeStudyPackets({
    config: args.config,
    items: args.items,
    seedFile: args["seed-file"],
    out: args.out,
  });
  process.stdout.write(`${result.output}\n`);
}

if (isMain(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : error}\n`);
    process.exitCode = 1;
  });
}
