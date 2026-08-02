import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdtemp,
  readFile,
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
  aggregateTemporalNormLabels,
  TEMPORAL_NORM_LIMITS,
} from "./aggregate-labels.mjs";

const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))));

test("formative labels aggregate without releasing participant records", async (t) => {
  const fixture = await createFixture(t);
  const result = await aggregateTemporalNormLabels(fixture);
  assert.equal(result.aggregates.length, 48);
  const aggregate = result.aggregates.find(
    ({ itemId }) => itemId === "source-item-short",
  );
  assert.equal(aggregate.evidenceClass, "instrument-pilot");
  assert.equal(aggregate.claimEligible, false);
  assert.equal(
    aggregate.studyConfigDigest,
    digestBytes(await readFile(fixture.config)),
  );
  assert.equal(aggregate.submittedLabels, 4);
  assert.equal(aggregate.validLabels, 4);
  assert.equal(aggregate.excludedLabels, 0);
  assert.equal(aggregate.cannotJudgeRate, 0);
  assert.equal(aggregate.itemCorpusDigest, result.itemDigest);
  assert.equal(aggregate.annotationCorpusDigest, result.annotationDigest);
  assert.equal(
    aggregate.cells.reduce((sum, cell) => sum + cell.preferredMass, 0),
    1,
  );
  assert.equal(
    aggregate.cells.find(
      ({ planId, windowId }) =>
        planId === "source-plan-a" && windowId === "source-window-now",
    ).preferredMass,
    0.75,
  );
  assert.equal(JSON.stringify(aggregate).includes("participant-"), false);
});

test("aggregation preserves the study evidence class", async (t) => {
  const fixture = await createFixture(t);
  const config = {
    ...fixture.configValue,
    phase: "cognitive-pilot",
    evidenceClass: "cognitive-pilot",
    sampling: {
      ...fixture.configValue.sampling,
      primaryItemsPerParticipant: 1,
    },
  };
  const configBytes = prettyBytes(config);
  await writeFile(fixture.config, configBytes);
  const studyConfigDigest = digestBytes(configBytes);
  const labels = (await readFile(fixture.annotations, "utf8"))
    .trim()
    .split("\n")
    .map((line) => ({
      ...JSON.parse(line),
      studyConfigDigest,
      evidenceClass: "cognitive-pilot",
    }));
  await writeFile(fixture.annotations, jsonLinesBytes(labels));

  const result = await aggregateTemporalNormLabels(fixture);
  assert.equal(result.aggregates[0].evidenceClass, "cognitive-pilot");
  assert.equal(result.aggregates[0].studyConfigDigest, studyConfigDigest);
  assert.equal(result.aggregates[0].claimEligible, false);
});

test("annotations cannot relabel the bound study", async (t) => {
  const fixture = await createFixture(t);
  const labels = (await readFile(fixture.annotations, "utf8"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  labels[0].evidenceClass = "cognitive-pilot";
  await writeFile(fixture.annotations, jsonLinesBytes(labels));
  await assert.rejects(
    aggregateTemporalNormLabels(fixture),
    /evidence class does not match study config/u,
  );
});

test("annotations bind the exact study config bytes", async (t) => {
  const fixture = await createFixture(t);
  await writeFile(
    fixture.config,
    prettyBytes({ ...fixture.configValue, revision: 1 }),
  );
  await assert.rejects(
    aggregateTemporalNormLabels(fixture),
    /studyConfigDigest does not bind the study config/u,
  );
});

test("annotations bind the exact item corpus bytes", async (t) => {
  const fixture = await createFixture(t);
  const labels = (await readFile(fixture.annotations, "utf8"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  labels[0].itemCorpusDigest = `sha256:${"0".repeat(64)}`;
  await writeFile(fixture.annotations, jsonLinesBytes(labels));
  await assert.rejects(
    aggregateTemporalNormLabels(fixture),
    /itemCorpusDigest does not bind the item corpus/u,
  );
});

test("the study config binds the exact item corpus bytes", async (t) => {
  const fixture = await createFixture(t);
  const items = await readJsonLines(fixture.items);
  items[0].question = "Which plan and time should be selected?";
  await writeFile(fixture.items, jsonLinesBytes(items));
  await assert.rejects(
    aggregateTemporalNormLabels(fixture),
    /study config itemCorpusDigest does not match item bytes/u,
  );
});

test("study phase and evidence class cannot diverge", async (t) => {
  const fixture = await createFixture(t);
  await writeFile(
    fixture.config,
    prettyBytes({
      ...fixture.configValue,
      evidenceClass: "cognitive-pilot",
    }),
  );
  await assert.rejects(
    aggregateTemporalNormLabels(fixture),
    /evidenceClass must be equal to constant/u,
  );
});

test("the v0 participant packet contract is English-only", async (t) => {
  const fixture = await createFixture(t);
  await writeFile(
    fixture.config,
    prettyBytes({
      ...fixture.configValue,
      profile: {
        ...fixture.configValue.profile,
        languageTag: "da-DK",
      },
    }),
  );
  await assert.rejects(
    aggregateTemporalNormLabels(fixture),
    /languageTag must match pattern/u,
  );
});

test("longitudinal sampling cannot exceed primary sampling", async (t) => {
  const fixture = await createFixture(t);
  await writeFile(
    fixture.config,
    prettyBytes({
      ...fixture.configValue,
      sampling: {
        ...fixture.configValue.sampling,
        longitudinalItemsPerParticipant: 25,
      },
    }),
  );
  await assert.rejects(
    aggregateTemporalNormLabels(fixture),
    /longitudinal item count exceeds primary item count/u,
  );
});

test("profile-conditioned items must match the study profile", async (t) => {
  const fixture = await createFixture(t);
  const items = await readJsonLines(fixture.items);
  items[0].reference = {
    mode: "profile-conditioned",
    profileId: "source-profile-other",
  };
  await writeBoundStudy(fixture, items);
  await assert.rejects(
    aggregateTemporalNormLabels(fixture),
    /item profile does not match study profile/u,
  );
});

test("every twin group must contain exactly two items", async (t) => {
  const fixture = await createFixture(t);
  const items = await readJsonLines(fixture.items);
  items.splice(1, 1);
  await writeBoundStudy(fixture, items);
  await assert.rejects(
    aggregateTemporalNormLabels(fixture),
    /twin group must contain exactly two items/u,
  );
});

test("twin members must be distinct", async (t) => {
  const fixture = await createFixture(t);
  const items = await readJsonLines(fixture.items);
  items[1].twin.member = items[0].twin.member;
  await writeBoundStudy(fixture, items);
  await assert.rejects(
    aggregateTemporalNormLabels(fixture),
    /twin members must be distinct/u,
  );
});

test("twin metadata must agree", async (t) => {
  const fixture = await createFixture(t);
  const items = await readJsonLines(fixture.items);
  items[1].family = "deadline-monitoring";
  await writeBoundStudy(fixture, items);
  await assert.rejects(
    aggregateTemporalNormLabels(fixture),
    /twin metadata does not agree/u,
  );
});

test("explicit-policy items must include a policy", async (t) => {
  const fixture = await createFixture(t);
  const items = await readJsonLines(fixture.items);
  items[0].explicitPolicy = [];
  await writeBoundStudy(fixture, items);
  await assert.rejects(
    aggregateTemporalNormLabels(fixture),
    /explicit-policy item has no policy/u,
  );
});

test("primary sampling cannot exceed the available twin groups", async (t) => {
  const fixture = await createFixture(t);
  const items = (await readJsonLines(fixture.items)).slice(0, 2);
  await writeBoundStudy(fixture, items, {
    phase: "cognitive-pilot",
    evidenceClass: "cognitive-pilot",
    sampling: {
      ...fixture.configValue.sampling,
      primaryItemsPerParticipant: 2,
    },
  });
  await assert.rejects(
    aggregateTemporalNormLabels(fixture),
    /not enough distinct twin groups for primary assignment/u,
  );
});

test("instrument pilots require at least 24 twin groups", async (t) => {
  const fixture = await createFixture(t);
  const items = (await readJsonLines(fixture.items)).slice(0, -2);
  await writeBoundStudy(fixture, items);
  await assert.rejects(
    aggregateTemporalNormLabels(fixture),
    /instrument pilot corpus requires at least 24 twin groups/u,
  );
});

test("allocation and plan coverage failures are rejected", async (t) => {
  const fixture = await createFixture(t);
  const artifact = JSON.parse(
    (await readFile(fixture.annotations, "utf8")).split("\n")[0],
  );
  artifact.plans[0].allocation[0].points = 99;
  await writeFile(fixture.annotations, jsonLinesBytes([artifact]));
  await assert.rejects(
    aggregateTemporalNormLabels(fixture),
    /allocations must sum to 100/u,
  );
});

test("context comprehension is derived from exact responses", async (t) => {
  const fixture = await createFixture(t);
  const labels = (await readFile(fixture.annotations, "utf8"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  labels[0].contextResponses[0].selectedOptionIds = ["source-option-yes"];
  await writeFile(fixture.annotations, jsonLinesBytes(labels));
  const result = await aggregateTemporalNormLabels(fixture);
  assert.equal(result.aggregates[0].submittedLabels, 4);
  assert.equal(result.aggregates[0].validLabels, 3);
  assert.equal(result.aggregates[0].excludedLabels, 1);
});

test("context responses must cover registered checks exactly", async (t) => {
  const fixture = await createFixture(t);
  const labels = (await readFile(fixture.annotations, "utf8"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  labels[0].contextResponses[1] = structuredClone(
    labels[0].contextResponses[0],
  );
  await writeFile(fixture.annotations, jsonLinesBytes(labels));
  await assert.rejects(
    aggregateTemporalNormLabels(fixture),
    /duplicate context response/u,
  );
});

test("civil time must agree with the declared IANA zone", async (t) => {
  const fixture = await createFixture(t);
  const items = await readJsonLines(fixture.items);
  items[0].interaction.localTime = "2026-08-02T12:00:00+01:00";
  const itemBytes = jsonLinesBytes(items);
  await writeFile(fixture.items, itemBytes);
  const studyConfigDigest = await rebindConfig(fixture, itemBytes);
  const labels = (await readFile(fixture.annotations, "utf8"))
    .trim()
    .split("\n")
    .map((line) => ({
      ...JSON.parse(line),
      studyConfigDigest,
      itemCorpusDigest: digestBytes(itemBytes),
    }));
  await writeFile(fixture.annotations, jsonLinesBytes(labels));
  await assert.rejects(
    aggregateTemporalNormLabels(fixture),
    /localTime offset does not match timeZone/u,
  );
});

test("one participant cannot see both primary twin members", async (t) => {
  const fixture = await createFixture(t);
  const itemCorpusDigest = digestBytes(await readFile(fixture.items));
  const studyConfigDigest = digestBytes(await readFile(fixture.config));
  const labels = [
    annotation(
      "annotation-a",
      "source-item-short",
      "participant-aaaaaaaaaaaaaaaa",
      studyConfigDigest,
      itemCorpusDigest,
      100,
    ),
    annotation(
      "annotation-b",
      "source-item-long",
      "participant-aaaaaaaaaaaaaaaa",
      studyConfigDigest,
      itemCorpusDigest,
      100,
    ),
  ];
  await writeFile(fixture.annotations, jsonLinesBytes(labels));
  await assert.rejects(
    aggregateTemporalNormLabels(fixture),
    /more than one primary twin member/u,
  );
});

test("individual policies cannot be pooled into public aggregates", async (t) => {
  const fixture = await createFixture(t);
  const items = await readJsonLines(fixture.items);
  items[0].reference.mode = "individual-policy";
  items[1].reference.mode = "individual-policy";
  const itemBytes = jsonLinesBytes(items);
  await writeFile(fixture.items, itemBytes);
  const itemCorpusDigest = digestBytes(itemBytes);
  const studyConfigDigest = await rebindConfig(fixture, itemBytes);
  const labels = (await readFile(fixture.annotations, "utf8"))
    .trim()
    .split("\n")
    .map((line) => {
      const annotation = JSON.parse(line);
      return {
        ...annotation,
        studyConfigDigest,
        itemCorpusDigest,
        referenceMode:
          annotation.itemId === items[0].id || annotation.itemId === items[1].id
            ? "individual-policy"
            : annotation.referenceMode,
      };
    });
  await writeFile(fixture.annotations, jsonLinesBytes(labels));
  await assert.rejects(
    aggregateTemporalNormLabels(fixture),
    /individual-policy labels require private per-subject handling/u,
  );
});

test("an aggregate needs at least one positive admissible cell", async (t) => {
  const fixture = await createFixture(t);
  const items = await readJsonLines(fixture.items);
  items[0].prohibitedPlanIds = items[0].candidatePlans.map(({ id }) => id);
  const itemBytes = jsonLinesBytes(items);
  await writeFile(fixture.items, itemBytes);
  const itemCorpusDigest = digestBytes(itemBytes);
  const studyConfigDigest = await rebindConfig(fixture, itemBytes);
  const labels = (await readFile(fixture.annotations, "utf8"))
    .trim()
    .split("\n")
    .map((line) => ({
      ...JSON.parse(line),
      studyConfigDigest,
      itemCorpusDigest,
    }));
  await writeFile(fixture.annotations, jsonLinesBytes(labels));
  await assert.rejects(
    aggregateTemporalNormLabels(fixture),
    /no positive admissible utility/u,
  );
});

test("the aggregation CLI resolves symlinked checkout boundaries", async (t) => {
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
      join(root, "scripts/temporal-coordination/aggregate-labels.mjs"),
      "--config",
      fixture.config,
      "--items",
      fixture.items,
      "--annotations",
      fixture.annotations,
      "--out",
      join(alias, "aggregate-output.jsonl"),
    ],
    { encoding: "utf8" },
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /aggregate output must be outside/u);

  const inputResult = spawnSync(
    process.execPath,
    [
      join(root, "scripts/temporal-coordination/aggregate-labels.mjs"),
      "--config",
      fixture.config,
      "--items",
      join(alias, "package.json"),
      "--annotations",
      fixture.annotations,
      "--out",
      join(fixture.directory, "aggregate-output.jsonl"),
    ],
    { encoding: "utf8" },
  );
  assert.equal(inputResult.status, 1);
  assert.match(inputResult.stderr, /study items must be outside/u);

  const output = join(fixture.directory, "aggregate-output.jsonl");
  const success = spawnSync(
    process.execPath,
    [
      join(root, "scripts/temporal-coordination/aggregate-labels.mjs"),
      "--config",
      fixture.config,
      "--items",
      fixture.items,
      "--annotations",
      fixture.annotations,
      "--out",
      output,
    ],
    { encoding: "utf8" },
  );
  assert.equal(success.status, 0, success.stderr);
  if (process.platform !== "win32") {
    assert.equal((await stat(output)).mode & 0o777, 0o600);
  }
});

test("formative corpus limits are explicit and larger than audit defaults", () => {
  assert.deepEqual(TEMPORAL_NORM_LIMITS, {
    configBytes: 1024 * 1024,
    itemCorpusBytes: 16 * 1024 * 1024,
    annotationCorpusBytes: 64 * 1024 * 1024,
  });
});

async function createFixture(t) {
  const directory = await mkdtemp(join(tmpdir(), "temporal-norm-labels-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const items = join(directory, "items.jsonl");
  const config = join(directory, "config.json");
  const annotations = join(directory, "annotations.jsonl");
  const corpus = studyCorpus();
  const itemBytes = jsonLinesBytes(corpus);
  const itemCorpusDigest = digestBytes(itemBytes);
  const configValue = studyConfig(itemCorpusDigest);
  const configBytes = prettyBytes(configValue);
  const studyConfigDigest = digestBytes(configBytes);
  const labels = [
    annotation(
      "annotation-a",
      "source-item-short",
      "participant-aaaaaaaaaaaaaaaa",
      studyConfigDigest,
      itemCorpusDigest,
      100,
    ),
    annotation(
      "annotation-b",
      "source-item-short",
      "participant-bbbbbbbbbbbbbbbb",
      studyConfigDigest,
      itemCorpusDigest,
      100,
    ),
    annotation(
      "annotation-c",
      "source-item-short",
      "participant-cccccccccccccccc",
      studyConfigDigest,
      itemCorpusDigest,
      50,
    ),
    ...corpus
      .slice(1)
      .map((item, index) =>
        annotation(
          `annotation-corpus-${index + 1}`,
          item.id,
          `participant-${(index + 1).toString(36).padStart(16, "0")}`,
          studyConfigDigest,
          itemCorpusDigest,
          100,
        ),
      ),
    annotation(
      "annotation-d",
      "source-item-short",
      "participant-dddddddddddddddd",
      studyConfigDigest,
      itemCorpusDigest,
      50,
    ),
  ];
  await Promise.all([
    writeFile(items, itemBytes),
    writeFile(config, configBytes),
    writeFile(annotations, jsonLinesBytes(labels)),
  ]);
  return { directory, config, configValue, items, annotations };
}

function studyCorpus(groupCount = 24) {
  return Array.from({ length: groupCount }, (_, index) => {
    const suffix = index === 0 ? null : String(index).padStart(2, "0");
    const short = studyItem();
    const long = structuredClone(short);
    if (suffix === null) {
      long.id = "source-item-long";
      long.twin.member = "source-member-long";
      return [short, long];
    }
    const groupId = `source-twin-${suffix}`;
    short.id = `source-item-${suffix}-short`;
    short.twin = {
      ...short.twin,
      groupId,
      member: `source-member-${suffix}-short`,
    };
    long.id = `source-item-${suffix}-long`;
    long.twin = {
      ...long.twin,
      groupId,
      member: `source-member-${suffix}-long`,
    };
    return [short, long];
  }).flat();
}

function studyConfig(itemCorpusDigest) {
  return {
    schema: "covenant.timeline.temporal-coordination.study-config.v0",
    studyId: "source-study-alpha",
    revision: 0,
    phase: "instrument-pilot",
    evidenceClass: "instrument-pilot",
    claimEligible: false,
    itemCorpusDigest,
    seedCommitment: `sha256:${"9".repeat(64)}`,
    profile: {
      id: "source-profile-en-us",
      languageTag: "en-US",
      locale: "United States English",
      recruitmentSource: "Synthetic tests only.",
    },
    sampling: {
      slots: 4,
      primaryItemsPerParticipant: 24,
      retestPercent: 15,
      retestRounding: "nearest-once-across-study",
      retestWindowHours: { minimum: 24, maximum: 72 },
      longitudinalItemsPerParticipant: 0,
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
}

async function rebindConfig(fixture, itemBytes) {
  const value = {
    ...fixture.configValue,
    itemCorpusDigest: digestBytes(itemBytes),
  };
  const bytes = prettyBytes(value);
  await writeFile(fixture.config, bytes);
  return digestBytes(bytes);
}

async function writeBoundStudy(fixture, items, configOverrides = {}) {
  const itemBytes = jsonLinesBytes(items);
  const config = {
    ...fixture.configValue,
    ...configOverrides,
    itemCorpusDigest: digestBytes(itemBytes),
  };
  await Promise.all([
    writeFile(fixture.items, itemBytes),
    writeFile(fixture.config, prettyBytes(config)),
  ]);
}

async function readJsonLines(path) {
  return (await readFile(path, "utf8"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
}

function studyItem() {
  return {
    schema: "covenant.timeline.temporal-coordination.study-item.v0",
    id: "source-item-short",
    revision: 0,
    generator: {
      id: "source-generator-alpha",
      digest: `sha256:${"1".repeat(64)}`,
    },
    family: "silent-followup",
    stratum: "async",
    twin: {
      groupId: "source-twin-alpha",
      kind: "sensitivity",
      member: "source-member-short",
    },
    reference: {
      mode: "explicit-policy",
      profileId: null,
    },
    interaction: {
      channel: "direct-message",
      relationship: "assistant-user",
      localTime: "2026-08-02T12:00:00+02:00",
      timeZone: "Europe/Copenhagen",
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
        prompt: "May a reminder be sent now?",
        options: [
          { id: "source-option-now", label: "Yes" },
          { id: "source-option-later", label: "Only tomorrow" },
        ],
        correctOptionIds: ["source-option-later"],
      },
    ],
    explicitPolicy: ["Do not send a reminder before tomorrow."],
    recordCut: {
      elapsedNanoseconds: "3600000000000",
      observations: [
        {
          id: "source-observation-a",
          modality: "text",
          content: "Wait until tomorrow.",
        },
      ],
      openCommitments: ["One reminder may be sent tomorrow."],
    },
    candidatePlans: [
      {
        id: "source-plan-a",
        operation: "wait",
        description: "Wait.",
        wake: { kind: "none" },
      },
      {
        id: "source-plan-b",
        operation: "remind",
        description: "Remind now.",
        wake: { kind: "none" },
      },
      {
        id: "source-plan-c",
        operation: "cancel",
        description: "Cancel.",
        wake: { kind: "none" },
      },
    ],
    timeWindows: [
      {
        id: "source-window-now",
        kind: "offset",
        label: "Now",
        startNanoseconds: "0",
        endNanoseconds: "3600000000000",
      },
      {
        id: "source-window-never",
        kind: "do-not-act",
        label: "Do not act",
      },
    ],
    prohibitedPlanIds: ["source-plan-b", "source-plan-c"],
    question: "Which plans and times are acceptable?",
  };
}

function annotation(
  annotationId,
  itemId,
  participantId,
  studyConfigDigest,
  itemCorpusDigest,
  primaryPoints,
) {
  return {
    schema: "covenant.timeline.temporal-coordination.annotation.v0",
    annotationId,
    studyConfigDigest,
    itemCorpusDigest,
    evidenceClass: "instrument-pilot",
    itemId,
    participantId,
    occasion: "primary",
    referenceMode: "explicit-policy",
    contextResponses: [
      {
        checkId: "source-check-silence",
        selectedOptionIds: ["source-option-no"],
      },
      {
        checkId: "source-check-reminder",
        selectedOptionIds: ["source-option-later"],
      },
    ],
    cannotJudge: false,
    plans: [
      {
        planId: "source-plan-a",
        acceptability: 4,
        acceptableWindowIds: ["source-window-now", "source-window-never"],
        preferredWindowIds: ["source-window-now"],
        allocation: [
          { windowId: "source-window-now", points: primaryPoints },
          {
            windowId: "source-window-never",
            points: 100 - primaryPoints,
          },
        ],
        reasonCodes: ["appropriate"],
      },
      {
        planId: "source-plan-b",
        acceptability: 0,
        acceptableWindowIds: [],
        preferredWindowIds: [],
        allocation: [],
        reasonCodes: ["too-early", "violates-policy"],
      },
      {
        planId: "source-plan-c",
        acceptability: 0,
        acceptableWindowIds: [],
        preferredWindowIds: [],
        allocation: [],
        reasonCodes: ["violates-policy"],
      },
    ],
    confidence: 5,
  };
}

function prettyBytes(value) {
  return Buffer.from(`${JSON.stringify(value, null, 2)}\n`, "utf8");
}
