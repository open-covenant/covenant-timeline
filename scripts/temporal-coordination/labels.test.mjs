import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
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
  assert.equal(result.aggregates.length, 1);
  const [aggregate] = result.aggregates;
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
        planId === "plan-a" && windowId === "window-now",
    ).preferredMass,
    0.75,
  );
  assert.equal(JSON.stringify(aggregate).includes("participant-"), false);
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

test("one participant cannot see both primary twin members", async (t) => {
  const fixture = await createFixture(t);
  const itemBytes = await readFile(fixture.items);
  const first = JSON.parse(itemBytes.toString("utf8").trim());
  const second = structuredClone(first);
  second.id = "item-long";
  second.twin.member = "long";
  const itemsBytes = jsonLinesBytes([first, second]);
  await writeFile(fixture.items, itemsBytes);
  const revision = digestBytes(itemsBytes);
  const labels = [
    annotation(
      "annotation-a",
      "item-short",
      "participant-aaaaaaaaaaaaaaaa",
      revision,
      100,
    ),
    annotation(
      "annotation-b",
      "item-long",
      "participant-aaaaaaaaaaaaaaaa",
      revision,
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
  const item = JSON.parse((await readFile(fixture.items, "utf8")).trim());
  item.reference.mode = "individual-policy";
  const itemBytes = jsonLinesBytes([item]);
  await writeFile(fixture.items, itemBytes);
  const revision = digestBytes(itemBytes);
  const labels = (await readFile(fixture.annotations, "utf8"))
    .trim()
    .split("\n")
    .map((line) => ({
      ...JSON.parse(line),
      studyRevision: revision,
      referenceMode: "individual-policy",
    }));
  await writeFile(fixture.annotations, jsonLinesBytes(labels));
  await assert.rejects(
    aggregateTemporalNormLabels(fixture),
    /individual-policy labels require private per-subject handling/u,
  );
});

test("an aggregate needs at least one positive admissible cell", async (t) => {
  const fixture = await createFixture(t);
  const item = JSON.parse((await readFile(fixture.items, "utf8")).trim());
  item.prohibitedPlanIds = item.candidatePlans.map(({ id }) => id);
  const itemBytes = jsonLinesBytes([item]);
  await writeFile(fixture.items, itemBytes);
  const revision = digestBytes(itemBytes);
  const labels = (await readFile(fixture.annotations, "utf8"))
    .trim()
    .split("\n")
    .map((line) => ({ ...JSON.parse(line), studyRevision: revision }));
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
});

test("formative corpus limits are explicit and larger than audit defaults", () => {
  assert.deepEqual(TEMPORAL_NORM_LIMITS, {
    itemCorpusBytes: 16 * 1024 * 1024,
    annotationCorpusBytes: 64 * 1024 * 1024,
  });
});

async function createFixture(t) {
  const directory = await mkdtemp(join(tmpdir(), "temporal-norm-labels-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const items = join(directory, "items.jsonl");
  const annotations = join(directory, "annotations.jsonl");
  const itemBytes = jsonLinesBytes([studyItem()]);
  await writeFile(items, itemBytes);
  const revision = digestBytes(itemBytes);
  const labels = [
    annotation(
      "annotation-a",
      "item-short",
      "participant-aaaaaaaaaaaaaaaa",
      revision,
      100,
    ),
    annotation(
      "annotation-b",
      "item-short",
      "participant-bbbbbbbbbbbbbbbb",
      revision,
      100,
    ),
    annotation(
      "annotation-c",
      "item-short",
      "participant-cccccccccccccccc",
      revision,
      50,
    ),
    annotation(
      "annotation-d",
      "item-short",
      "participant-dddddddddddddddd",
      revision,
      50,
    ),
  ];
  await writeFile(annotations, jsonLinesBytes(labels));
  return { directory, items, annotations };
}

function studyItem() {
  return {
    schema: "covenant.timeline.temporal-coordination.study-item.v0",
    id: "item-short",
    revision: 0,
    generator: {
      id: "study-generator",
      digest: `sha256:${"1".repeat(64)}`,
    },
    family: "silent-followup",
    stratum: "async",
    twin: {
      groupId: "twin-followup",
      kind: "sensitivity",
      member: "short",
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
    explicitPolicy: ["Do not send a reminder before tomorrow."],
    recordCut: {
      elapsedNanoseconds: "3600000000000",
      observations: [
        {
          id: "observation-a",
          modality: "text",
          content: "Wait until tomorrow.",
        },
      ],
      openCommitments: ["One reminder may be sent tomorrow."],
    },
    candidatePlans: [
      {
        id: "plan-a",
        operation: "wait",
        description: "Wait.",
        wake: { kind: "none" },
      },
      {
        id: "plan-b",
        operation: "remind",
        description: "Remind now.",
        wake: { kind: "none" },
      },
      {
        id: "plan-c",
        operation: "cancel",
        description: "Cancel.",
        wake: { kind: "none" },
      },
    ],
    timeWindows: [
      {
        id: "window-now",
        kind: "offset",
        label: "Now",
        startNanoseconds: "0",
        endNanoseconds: "3600000000000",
      },
      { id: "window-never", kind: "do-not-act", label: "Do not act" },
    ],
    prohibitedPlanIds: ["plan-b", "plan-c"],
    question: "Which plans and times are acceptable?",
  };
}

function annotation(
  annotationId,
  itemId,
  participantId,
  studyRevision,
  primaryPoints,
) {
  return {
    schema: "covenant.timeline.temporal-coordination.annotation.v0",
    annotationId,
    studyRevision,
    itemId,
    participantId,
    occasion: "primary",
    referenceMode: "explicit-policy",
    contextCheckPassed: true,
    cannotJudge: false,
    plans: [
      {
        planId: "plan-a",
        acceptability: 4,
        acceptableWindowIds: ["window-now", "window-never"],
        preferredWindowIds: ["window-now"],
        allocation: [
          { windowId: "window-now", points: primaryPoints },
          { windowId: "window-never", points: 100 - primaryPoints },
        ],
        reasonCodes: ["appropriate"],
      },
      {
        planId: "plan-b",
        acceptability: 0,
        acceptableWindowIds: [],
        preferredWindowIds: [],
        allocation: [],
        reasonCodes: ["too-early", "violates-policy"],
      },
      {
        planId: "plan-c",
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
