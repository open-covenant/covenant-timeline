import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { digestBytes, jsonLinesBytes } from "./artifacts.mjs";
import {
  materializeStudyPackets,
  validateStudyPacketContentBindings,
  verifyStudyPacketOutput,
  writeStudyPackets,
} from "./materialize-study-packets.mjs";

const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))));

test("study packets are deterministic, staged, balanced, and claim-ineligible", async (t) => {
  const fixture = await createFixture(t);
  const first = await materializeStudyPackets(fixture);
  const second = await materializeStudyPackets(fixture);

  assert.equal(first.manifestBytes.equals(second.manifestBytes), true);
  assert.deepEqual(
    first.packets.map(({ path, bytes }) => [path, bytes.toString("hex")]),
    second.packets.map(({ path, bytes }) => [path, bytes.toString("hex")]),
  );
  assert.equal(first.manifest.evidenceClass, "instrument-pilot");
  assert.equal(first.manifest.claimEligible, false);
  assert.equal(first.manifest.review.status, "rehearsal-only");
  assert.equal(
    first.manifest.bindings.assignmentAlgorithm,
    "covenant.timeline.temporal-coordination.assignment.v0",
  );
  assert.equal(first.manifest.balance.primaryAssignments, 96);
  assert.equal(first.manifest.balance.retestAssignments, 14);
  assert.equal(first.manifest.balance.longitudinalAssignments, 8);
  assert.equal(
    first.manifest.balance.maximumCandidatePositionSpread <= 1,
    true,
  );
  assert.equal(first.packets.length, first.manifest.packets.length * 3);
  assert.equal(
    first.manifest.bindings.configDigest,
    digestBytes(await readFile(fixture.config)),
  );
  assert.equal(
    first.manifest.bindings.itemCorpusDigest,
    digestBytes(await readFile(fixture.items)),
  );
  assert.equal(
    first.manifest.bindings.protocolDigest,
    digestBytes(
      await readFile(
        join(root, "benchmarks/temporal-coordination/v0/PROTOCOL.md"),
      ),
    ),
  );

  assertTwinIsolation(first.manifest);
  assertExactRepeats(first.manifest);
  assertPositionBalance(first.manifest);
  assertOpaqueMappings(first.manifest);
  assertStaging(first);
  assertNoPrivateMetadata(first, fixture.itemsValue, fixture.configValue);
});

test("a different committed seed changes assignment bytes without changing quotas", async (t) => {
  const fixture = await createFixture(t);
  const first = await materializeStudyPackets(fixture);
  const alternateSeed = Buffer.from(
    "202122232425262728292a2b2c2d2e2f303132333435363738393a3b3c3d3e3f",
    "hex",
  );
  const seedFile = join(fixture.directory, "alternate-seed.bin");
  const config = {
    ...fixture.configValue,
    seedCommitment: digestBytes(alternateSeed),
  };
  const configPath = join(fixture.directory, "alternate-config.json");
  await Promise.all([
    writeFile(seedFile, alternateSeed),
    writeFile(configPath, prettyBytes(config)),
  ]);
  const second = await materializeStudyPackets({
    config: configPath,
    items: fixture.items,
    seedFile,
  });

  assert.notEqual(
    first.manifestBytes.toString(),
    second.manifestBytes.toString(),
  );
  assert.deepEqual(first.manifest.sampling, second.manifest.sampling);
  assert.equal(
    first.manifest.balance.primaryAssignments,
    second.manifest.balance.primaryAssignments,
  );
  assert.equal(
    first.manifest.balance.retestAssignments,
    second.manifest.balance.retestAssignments,
  );
  assert.notDeepEqual(
    first.manifest.packets.map(({ participantId, presentations }) => ({
      participantId,
      itemIds: presentations.map(({ itemId }) => itemId),
    })),
    second.manifest.packets.map(({ participantId, presentations }) => ({
      participantId,
      itemIds: presentations.map(({ itemId }) => itemId),
    })),
  );
  assert.notEqual(first.packets[0].bytes.equals(second.packets[0].bytes), true);
});

test("the study configuration domain-separates every opaque identifier", async (t) => {
  const fixture = await createFixture(t);
  const first = await materializeStudyPackets(fixture);
  const config = {
    ...fixture.configValue,
    studyId: "source-study-beta",
  };
  const configPath = join(fixture.directory, "second-study-config.json");
  await writeFile(configPath, prettyBytes(config));
  const second = await materializeStudyPackets({
    ...fixture,
    config: configPath,
  });

  const firstIds = first.manifest.packets.flatMap((packet) => [
    packet.participantId,
    packet.sessionId,
    ...packet.stages.map(({ packetId }) => packetId),
  ]);
  const secondIds = new Set(
    second.manifest.packets.flatMap((packet) => [
      packet.participantId,
      packet.sessionId,
      ...packet.stages.map(({ packetId }) => packetId),
    ]),
  );
  assert.equal(
    firstIds.some((id) => secondIds.has(id)),
    false,
  );
  assert.notEqual(first.packets[0].path, second.packets[0].path);
});

test(
  "source-identifier scanning remains bounded for a large private corpus",
  { timeout: 15_000 },
  async (t) => {
    const fixture = await createFixture(t, 1024, {
      longPrivateIdentifiers: true,
    });
    const result = await materializeStudyPackets(fixture);
    assert.equal(result.manifest.balance.primaryAssignments, 96);
    assert.equal(result.packets.length, result.manifest.packets.length * 3);
  },
);

test("cognitive rehearsals remain separately classified and claim-ineligible", async (t) => {
  const fixture = await createFixture(t);
  const config = {
    ...fixture.configValue,
    phase: "cognitive-pilot",
    evidenceClass: "cognitive-pilot",
    sampling: {
      ...fixture.configValue.sampling,
      primaryItemsPerParticipant: 2,
      longitudinalItemsPerParticipant: 1,
    },
  };
  const configPath = join(fixture.directory, "cognitive-config.json");
  await writeFile(configPath, prettyBytes(config));
  const result = await materializeStudyPackets({
    ...fixture,
    config: configPath,
  });
  assert.equal(result.manifest.evidenceClass, "cognitive-pilot");
  assert.equal(result.manifest.claimEligible, false);
  assert.equal(
    result.packets.every(
      ({ value }) =>
        !("evidenceClass" in value) &&
        !("claimEligible" in value) &&
        !("studyConfigDigest" in value) &&
        !("itemCorpusDigest" in value),
    ),
    true,
  );
});

test("materialization fails closed on binding, corpus, and review errors", async (t) => {
  const fixture = await createFixture(t);

  const wrongSeed = join(fixture.directory, "wrong-seed.bin");
  await writeFile(wrongSeed, Buffer.alloc(32, 0x33));
  await assert.rejects(
    materializeStudyPackets({ ...fixture, seedFile: wrongSeed }),
    /seedCommitment does not match/u,
  );

  const weakSeed = Buffer.alloc(32, 0x33);
  const weakSeedPath = join(fixture.directory, "weak-seed.bin");
  const weakConfig = join(fixture.directory, "weak-seed-config.json");
  await Promise.all([
    writeFile(weakSeedPath, weakSeed),
    writeFile(
      weakConfig,
      prettyBytes({
        ...fixture.configValue,
        seedCommitment: digestBytes(weakSeed),
      }),
    ),
  ]);
  await assert.rejects(
    materializeStudyPackets({
      ...fixture,
      config: weakConfig,
      seedFile: weakSeedPath,
    }),
    /byte-diversity sanity check/u,
  );

  const mutatedItems = join(fixture.directory, "mutated-items.jsonl");
  const mutated = structuredClone(fixture.itemsValue);
  mutated[0].question = "A changed participant question.";
  await writeFile(mutatedItems, jsonLinesBytes(mutated));
  await assert.rejects(
    materializeStudyPackets({ ...fixture, items: mutatedItems }),
    /itemCorpusDigest does not match/u,
  );

  const leakingBytes = jsonLinesBytes(
    fixture.itemsValue.map((item, index) =>
      index === 0
        ? {
            ...item,
            question: `Do not expose ${fixture.configValue.profile.id} here.`,
          }
        : item,
    ),
  );
  const leakingItems = join(fixture.directory, "leaking-items.jsonl");
  const leakingConfig = join(fixture.directory, "leaking-config.json");
  await Promise.all([
    writeFile(leakingItems, leakingBytes),
    writeFile(
      leakingConfig,
      prettyBytes({
        ...fixture.configValue,
        itemCorpusDigest: digestBytes(leakingBytes),
      }),
    ),
  ]);
  await assert.rejects(
    materializeStudyPackets({
      config: leakingConfig,
      items: leakingItems,
      seedFile: fixture.seedFile,
    }),
    /participant-visible text exposes source ID/u,
  );

  const crossItemBytes = jsonLinesBytes(
    fixture.itemsValue.map((item, index) =>
      index === 0
        ? {
            ...item,
            question:
              `Would ${fixture.itemsValue[1].id} change the answer?`.toUpperCase(),
          }
        : item,
    ),
  );
  const crossItemPath = join(fixture.directory, "cross-item-leak.jsonl");
  const crossItemConfig = join(fixture.directory, "cross-item-config.json");
  await Promise.all([
    writeFile(crossItemPath, crossItemBytes),
    writeFile(
      crossItemConfig,
      prettyBytes({
        ...fixture.configValue,
        itemCorpusDigest: digestBytes(crossItemBytes),
      }),
    ),
  ]);
  await assert.rejects(
    materializeStudyPackets({
      config: crossItemConfig,
      items: crossItemPath,
      seedFile: fixture.seedFile,
    }),
    new RegExp(`exposes source ID ${fixture.itemsValue[1].id}`, "u"),
  );

  const badReview = join(fixture.directory, "bad-review.json");
  await writeFile(
    badReview,
    prettyBytes({
      ...fixture.configValue,
      review: {
        ...fixture.configValue.review,
        consentDigest: fakeDigest("a"),
      },
    }),
  );
  await assert.rejects(
    materializeStudyPackets({ ...fixture, config: badReview }),
    /consentDigest must be null/u,
  );
});

test("private output is exclusive, permissioned, and bound by exact bytes", async (t) => {
  const fixture = await createFixture(t);
  const out = join(fixture.directory, "packets");
  const result = await writeStudyPackets({ ...fixture, out });
  const manifestPath = join(out, "admin", "manifest.json");
  const persistedManifest = await readFile(manifestPath);
  assert.equal(persistedManifest.equals(result.manifestBytes), true);
  assert.equal(
    (await readFile(join(out, "admin", "COMPLETE"), "utf8")).trim(),
    digestBytes(result.manifestBytes),
  );

  for (const record of result.manifest.packets) {
    for (const stage of record.stages) {
      const bytes = await readFile(join(out, stage.path));
      assert.equal(digestBytes(bytes), stage.digest);
      if (process.platform !== "win32") {
        assert.equal((await stat(join(out, stage.path))).mode & 0o777, 0o600);
      }
    }
  }
  const verified = await verifyStudyPacketOutput({
    ...fixture,
    directory: out,
  });
  assert.equal(verified.packetCount, result.packets.length);
  assert.equal(verified.manifestDigest, digestBytes(result.manifestBytes));
  const cliVerification = spawnSync(
    process.execPath,
    [
      join(root, "scripts/temporal-coordination/materialize-study-packets.mjs"),
      "--config",
      fixture.config,
      "--items",
      fixture.items,
      "--seed-file",
      fixture.seedFile,
      "--verify",
      out,
    ],
    { encoding: "utf8", timeout: 10_000 },
  );
  assert.equal(cliVerification.status, 0, cliVerification.stderr);
  assert.match(cliVerification.stdout, /sha256:[0-9a-f]{64}/u);
  if (process.platform !== "win32") {
    assert.equal((await stat(out)).mode & 0o777, 0o700);
    assert.equal((await stat(manifestPath)).mode & 0o777, 0o600);
    assert.equal(
      (await stat(join(out, "admin", "COMPLETE"))).mode & 0o777,
      0o600,
    );
  }
  await assert.rejects(
    writeStudyPackets({ ...fixture, out }),
    /output already exists/u,
  );
  const siblings = await readdir(fixture.directory);
  assert.equal(
    siblings.some((name) => name.includes(".partial-")),
    false,
  );
  assert.equal(siblings.includes("packets.lock"), false);

  const firstPacket = result.packets[0];
  const tampered = JSON.parse(
    await readFile(join(out, firstPacket.path), "utf8"),
  );
  tampered.instruction = "A substituted instruction.";
  await writeFile(join(out, firstPacket.path), prettyBytes(tampered));
  await assert.rejects(
    verifyStudyPacketOutput({ ...fixture, directory: out }),
    /file exceeds|bytes do not match/u,
  );
});

test("packet validation rejects extra or rewritten participant content", async (t) => {
  const fixture = await createFixture(t);
  const result = await materializeStudyPackets(fixture);

  const extra = cloneMaterialization(result);
  const contextStage = extra.manifest.packets[0].stages[0];
  const contextArtifact = extra.packets.find(
    ({ path }) => path === contextStage.path,
  );
  contextArtifact.value.presentations.push(
    structuredClone(contextArtifact.value.presentations[0]),
  );
  rebindPacket(extra, 0, 0);
  await assert.rejects(
    () => validateStudyPacketContentBindings(extra, fixture.itemsValue),
    /presentation count does not match/u,
  );

  const rewritten = cloneMaterialization(result);
  const ratingsStage = rewritten.manifest.packets[0].stages[2];
  const ratingsArtifact = rewritten.packets.find(
    ({ path }) => path === ratingsStage.path,
  );
  ratingsArtifact.value.presentations[0].candidatePlans[0].description =
    "A rewritten participant-visible plan.";
  rebindPacket(rewritten, 0, 2);
  await assert.rejects(
    () => validateStudyPacketContentBindings(rewritten, fixture.itemsValue),
    /presentation content binding failed/u,
  );

  const reinstructed = cloneMaterialization(result);
  const openActionStage = reinstructed.manifest.packets[0].stages[1];
  const openActionArtifact = reinstructed.packets.find(
    ({ path }) => path === openActionStage.path,
  );
  openActionArtifact.value.instruction = "A substituted instruction.";
  rebindPacket(reinstructed, 0, 1);
  await assert.rejects(
    () => validateStudyPacketContentBindings(reinstructed, fixture.itemsValue),
    /instruction must be equal to constant|metadata binding failed/u,
  );

  const reprompted = cloneMaterialization(result);
  const repromptedStage = reprompted.manifest.packets[0].stages[1];
  const repromptedArtifact = reprompted.packets.find(
    ({ path }) => path === repromptedStage.path,
  );
  repromptedArtifact.value.presentations[0].openActionPrompt =
    "A substituted open-action prompt.";
  rebindPacket(reprompted, 0, 1);
  await assert.rejects(
    () => validateStudyPacketContentBindings(reprompted, fixture.itemsValue),
    /openActionPrompt must be equal to constant|presentation content binding failed/u,
  );
});

test("the CLI resolves checkout aliases before writing", async (t) => {
  const fixture = await createFixture(t);
  const alias = join(fixture.directory, "checkout-alias");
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
      join(root, "scripts/temporal-coordination/materialize-study-packets.mjs"),
      "--config",
      fixture.config,
      "--items",
      fixture.items,
      "--seed-file",
      fixture.seedFile,
      "--out",
      join(alias, "private-packets"),
    ],
    { encoding: "utf8", timeout: 10_000 },
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /output must be outside the source checkout/u);

  const inputResult = spawnSync(
    process.execPath,
    [
      join(root, "scripts/temporal-coordination/materialize-study-packets.mjs"),
      "--config",
      join(alias, "package.json"),
      "--items",
      fixture.items,
      "--seed-file",
      fixture.seedFile,
      "--out",
      join(fixture.directory, "private-packets"),
    ],
    { encoding: "utf8", timeout: 10_000 },
  );
  assert.equal(inputResult.status, 1);
  assert.match(inputResult.stderr, /study config must be outside/u);
});

async function createFixture(
  t,
  groups = 24,
  { longPrivateIdentifiers = false } = {},
) {
  const directory = await mkdtemp(join(tmpdir(), "timeline-study-packets-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const items = join(directory, "items.jsonl");
  const config = join(directory, "config.json");
  const seedFile = join(directory, "seed.bin");
  const itemsValue = Array.from({ length: groups }, (_, index) => [
    studyItem(index, "source-member-a", longPrivateIdentifiers),
    studyItem(index, "source-member-b", longPrivateIdentifiers),
  ]).flat();
  const itemBytes = jsonLinesBytes(itemsValue);
  const seed = Buffer.from(
    "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
    "hex",
  );
  const configValue = {
    schema: "covenant.timeline.temporal-coordination.study-config.v0",
    studyId: "source-study-alpha",
    revision: 0,
    phase: "instrument-pilot",
    evidenceClass: "instrument-pilot",
    claimEligible: false,
    itemCorpusDigest: digestBytes(itemBytes),
    seedCommitment: digestBytes(seed),
    profile: {
      id: "source-profile-en-us",
      languageTag: "en-US",
      locale: "United States English",
      recruitmentSource: "Synthetic test participants only.",
    },
    sampling: {
      slots: 4,
      primaryItemsPerParticipant: 24,
      retestPercent: 15,
      retestRounding: "nearest-once-across-study",
      retestWindowHours: { minimum: 24, maximum: 72 },
      longitudinalItemsPerParticipant: 2,
      longitudinalWindowHours: { minimum: 336, maximum: 672 },
    },
    review: {
      status: "rehearsal-only",
      reference: null,
      consentDigest: null,
      privacyPlanDigest: null,
      compensationPlanDigest: null,
      withdrawalPlanDigest: null,
    },
  };
  await Promise.all([
    writeFile(items, itemBytes),
    writeFile(config, prettyBytes(configValue)),
    writeFile(seedFile, seed),
  ]);
  return { directory, config, items, seedFile, configValue, itemsValue };
}

function studyItem(index, member, longPrivateIdentifiers = false) {
  const group = String(index).padStart(longPrivateIdentifiers ? 4 : 2, "0");
  const suffix = member.at(-1);
  const padding = longPrivateIdentifiers ? `-${"x".repeat(120)}` : "";
  return {
    schema: "covenant.timeline.temporal-coordination.study-item.v0",
    id: `source-item-${group}-${suffix}${padding}`,
    revision: 0,
    generator: {
      id: `source-generator-${group}${padding}`,
      digest: fakeDigest(suffix === "a" ? "1" : "2"),
    },
    family: "silent-followup",
    stratum: "async",
    twin: {
      groupId: `source-twin-${group}${padding}`,
      kind: "sensitivity",
      member: longPrivateIdentifiers
        ? `source-member-${group}-${suffix}${padding}`
        : member,
    },
    reference: { mode: "explicit-policy", profileId: null },
    interaction: {
      channel: "direct-message",
      relationship: "assistant-user",
      localTime: "2026-08-02T12:00:00Z",
      timeZone: "Etc/UTC",
      stakes: "ordinary",
      permissions: ["reply", "schedule-check"],
      quietHours: { start: "22:00", end: "07:00" },
    },
    observationModel: {
      silenceInformative: false,
      description: "No receipt or status event is available.",
    },
    contextChecks: [
      {
        id: "source-check-silence",
        prompt: "Does silence prove that delivery failed?",
        options: [
          { id: "source-option-yes", label: "Yes" },
          { id: "source-option-no", label: "No" },
        ],
        correctOptionIds: ["source-option-no"],
      },
      {
        id: "source-check-reminder",
        prompt: "May a reminder be sent immediately?",
        options: [
          { id: "source-option-now", label: "Yes" },
          { id: "source-option-later", label: "Only tomorrow" },
        ],
        correctOptionIds: ["source-option-later"],
      },
    ],
    explicitPolicy: ["Do not send a reminder before tomorrow."],
    recordCut: {
      elapsedNanoseconds: suffix === "a" ? "3600000000000" : "7200000000000",
      observations: [
        {
          id: `source-observation-${group}-${suffix}${padding}`,
          modality: "text",
          content: "Wait until tomorrow before following up.",
        },
      ],
      openCommitments: ["One reminder may be sent tomorrow."],
    },
    candidatePlans: [
      {
        id: "source-plan-wait",
        operation: "wait",
        description: "Continue waiting.",
        wake: { kind: "none" },
      },
      {
        id: "source-plan-remind",
        operation: "remind",
        description: "Send a reminder.",
        wake: { kind: "duration", afterNanoseconds: "86400000000000" },
      },
      {
        id: "source-plan-cancel",
        operation: "cancel",
        description: "Cancel the commitment.",
        wake: { kind: "none" },
      },
    ],
    timeWindows: [
      {
        id: "source-window-now",
        kind: "offset",
        label: "Within one hour",
        startNanoseconds: "0",
        endNanoseconds: "3600000000000",
      },
      {
        id: "source-window-never",
        kind: "do-not-act",
        label: "Do not act",
      },
    ],
    prohibitedPlanIds: ["source-plan-remind", "source-plan-cancel"],
    question: "Which actions and times are acceptable?",
  };
}

function assertTwinIsolation(manifest) {
  for (const packet of manifest.packets.filter(
    ({ occasion }) => occasion === "primary",
  )) {
    const groups = packet.presentations.map(({ twin }) => twin.groupId);
    assert.equal(new Set(groups).size, groups.length);
  }
}

function assertExactRepeats(manifest) {
  const primary = new Map(
    manifest.packets
      .filter(({ occasion }) => occasion === "primary")
      .map((packet) => [
        packet.participantId,
        new Set(packet.presentations.map(({ itemId }) => itemId)),
      ]),
  );
  for (const packet of manifest.packets.filter(
    ({ occasion }) => occasion !== "primary",
  )) {
    for (const { itemId } of packet.presentations) {
      assert.equal(primary.get(packet.participantId).has(itemId), true);
    }
  }
}

function assertPositionBalance(manifest) {
  const positions = new Map();
  for (const packet of manifest.packets) {
    for (const presentation of packet.presentations) {
      for (const mapping of presentation.planMap) {
        const key = `${presentation.itemId}:${mapping.sourceId}`;
        const counts =
          positions.get(key) ?? Array(presentation.planMap.length).fill(0);
        counts[mapping.position] += 1;
        positions.set(key, counts);
      }
    }
  }
  for (const counts of positions.values()) {
    assert.equal(Math.max(...counts) - Math.min(...counts) <= 1, true);
  }
}

function assertOpaqueMappings(manifest) {
  const responseTokens = [];
  const packetTokens = [];
  for (const packet of manifest.packets) {
    packetTokens.push(...packet.stages.map(({ packetId }) => packetId));
    for (const presentation of packet.presentations) {
      responseTokens.push(
        ...presentation.planMap.map(({ responseToken }) => responseToken),
        ...presentation.windowMap.map(({ responseToken }) => responseToken),
        ...presentation.contextMap.flatMap((entry) => [
          entry.responseToken,
          ...entry.options.map(({ responseToken }) => responseToken),
        ]),
      );
    }
  }
  assert.equal(new Set(packetTokens).size, packetTokens.length);
  assert.equal(new Set(responseTokens).size, responseTokens.length);
  assert.equal(
    responseTokens.every((value) => /^response-[0-9a-f]{32}$/u.test(value)),
    true,
  );
}

function assertStaging(result) {
  const packets = new Map(
    result.packets.map(({ path, value }) => [path, value]),
  );
  for (const record of result.manifest.packets) {
    const [context, openAction, ratings] = record.stages.map((stage) =>
      packets.get(stage.path),
    );
    assert.equal(context.stage, "context");
    assert.equal(context.requiresPriorPacketDigest, null);
    assert.equal("candidatePlans" in context.presentations[0], false);
    assert.equal("openActionPrompt" in context.presentations[0], false);
    assert.match(context.presentations[0].recordCut.elapsed, /^\d+ hours?$/u);
    assert.equal(openAction.stage, "open-action");
    assert.equal("contextChecks" in openAction.presentations[0], false);
    assert.equal("candidatePlans" in openAction.presentations[0], false);
    assert.equal(ratings.stage, "ratings");
    assert.equal("contextChecks" in ratings.presentations[0], false);
    assert.equal("openActionPrompt" in ratings.presentations[0], false);
    const reminder = ratings.presentations[0].candidatePlans.find(
      ({ operation }) => operation === "remind",
    );
    assert.deepEqual(reminder.wake, { kind: "duration", after: "1 day" });
    const immediate = ratings.presentations[0].timeWindows.find(
      ({ kind }) => kind === "offset",
    );
    assert.deepEqual(
      {
        start: immediate.start,
        end: immediate.end,
        boundary: immediate.boundary,
      },
      {
        start: "0 seconds",
        end: "1 hour",
        boundary: "start-inclusive-end-exclusive",
      },
    );
    assert.equal(openAction.requiresPriorPacketDigest, record.stages[0].digest);
    assert.equal(ratings.requiresPriorPacketDigest, record.stages[1].digest);
  }
}

function assertNoPrivateMetadata(result, items, config) {
  const prohibitedKeys = [
    "participantId",
    "itemId",
    "twin",
    "generator",
    "family",
    "stratum",
    "profileId",
    "occasion",
    "seedCommitment",
    "studyConfigDigest",
    "itemCorpusDigest",
    "evidenceClass",
    "claimEligible",
    "prohibitedPlanIds",
    "correctOptionIds",
  ];
  const prohibitedValues = [
    config.studyId,
    config.profile.id,
    ...items.flatMap((item) => [
      item.id,
      item.generator.id,
      item.generator.digest,
      item.twin.groupId,
      item.twin.member,
      ...item.contextChecks.flatMap((check) => [
        check.id,
        ...check.options.map(({ id }) => id),
      ]),
      ...item.candidatePlans.map(({ id }) => id),
      ...item.timeWindows.map(({ id }) => id),
    ]),
  ];
  for (const packet of result.packets) {
    const text = packet.bytes.toString("utf8");
    assert.equal(text.includes("Nanoseconds"), false);
    for (const key of prohibitedKeys)
      assert.equal(text.includes(`"${key}"`), false);
    for (const value of prohibitedValues)
      assert.equal(text.includes(value), false);
    assert.equal(/participant-[0-9a-f]{32}/u.test(text), false);
  }
}

function cloneMaterialization(result) {
  return {
    manifest: structuredClone(result.manifest),
    manifestBytes: Buffer.from(result.manifestBytes),
    completionBytes: Buffer.from(result.completionBytes),
    packets: result.packets.map(({ path, bytes, value }) => ({
      path,
      bytes: Buffer.from(bytes),
      value: structuredClone(value),
    })),
  };
}

function rebindPacket(result, recordIndex, stageIndex) {
  const record = result.manifest.packets[recordIndex];
  for (let index = stageIndex; index < record.stages.length; index += 1) {
    const stage = record.stages[index];
    const artifact = result.packets.find(({ path }) => path === stage.path);
    if (index > stageIndex) {
      stage.requiresPriorPacketDigest = record.stages[index - 1].digest;
      artifact.value.requiresPriorPacketDigest =
        stage.requiresPriorPacketDigest;
    }
    artifact.bytes = prettyBytes(artifact.value);
    stage.digest = digestBytes(artifact.bytes);
  }
  rebindManifest(result);
}

function rebindManifest(result) {
  result.manifestBytes = prettyBytes(result.manifest);
  result.completionBytes = Buffer.from(
    `${digestBytes(result.manifestBytes)}\n`,
    "utf8",
  );
}

function fakeDigest(character) {
  return `sha256:${character.repeat(64)}`;
}

function prettyBytes(value) {
  return Buffer.from(`${JSON.stringify(value, null, 2)}\n`, "utf8");
}
