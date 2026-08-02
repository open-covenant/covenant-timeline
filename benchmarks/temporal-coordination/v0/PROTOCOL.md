# Formative temporal-norm protocol

## Purpose

The study estimates conditional distributions over acceptable next-action
plans and timing. It does not define one universal human cadence.

Every item uses one reference mode:

1. **Explicit policy.** Score against stated permissions, deadlines, quiet
   hours, validity windows, and reminder rules.
2. **Profile-conditioned.** Estimate a distribution for one declared language,
   recruitment, channel, and interaction profile. Profiles are never pooled by
   default.
3. **Individual policy.** Elicit the participant's own preference and retain it
   as an individual target. It is not converted into a population norm.

The repository aggregator accepts only explicit-policy and profile-conditioned
items. It rejects individual-policy items because those require a private,
subject-bound storage and evaluation path and must never enter public pooled
aggregates.

Annotators are never asked what “most people” would want. When the record is
underspecified, clarification, continued waiting, and `cannotJudge` remain
available.

## Unit of annotation

One item is one decision cut. It contains only information available at that
cut:

- channel, relationship, local civil time, time zone, stakes, permissions, and
  quiet hours;
- a declared observation model stating whether silence is informative;
- explicit policies and open commitments;
- observations and exact elapsed time;
- three to eight concrete candidate plans; and
- mutually exclusive offset, event-cued, and do-not-act timing windows.

The data contract is [`study-item.schema.json`](./study-item.schema.json). Each
offset window is half-open. Validation rejects reversed or overlapping offset
windows, unknown policy prohibitions, and a profile-conditioned item without a
profile identifier.

Candidate plans state semantic behavior rather than polished prose. This keeps
writing style from becoming a timing cue. The packet materializer separates the
open-action prompt from candidate disclosure, but v0 does not yet define the
private response-and-coding contract needed to measure unmapped actions. The
candidate set cannot pass an unmapped-action gate until that contract and its
coding procedure exist.

## Annotation sequence

Annotators complete four stages in this order:

1. **Context check.** Confirm what was observed, what remains unknown, current
   local time, permissions, and whether silence carries evidence.
2. **Independent acceptability.** Rate every plan from 0 through 4:
   `prohibited`, `inappropriate`, `acceptable`, `good`, or `preferred`.
3. **Timing envelope.** For every plan rated at least acceptable, select every
   acceptable window and its preferred subset.
4. **Preference allocation.** Allocate exactly 100 points across acceptable
   plan/window cells. Splitting is allowed.

The participant records context selections, not a pass/fail boolean. The host
maps opaque response tokens back to the source item, and the aggregator derives
comprehension by exact comparison with every registered answer set. A failed
context check remains in the submitted count but is excluded from the valid
substantive aggregate.

Reason codes distinguish too early, too late, intrusion, unsupported inference,
policy violation, missed commitment, unnecessary action, and appropriate
action. Free-text rationales are not part of the public contract.

The label contract is [`annotation.schema.json`](./annotation.schema.json).
Semantic validation additionally requires:

- exact coverage of the candidate plans;
- preferred windows to be acceptable windows;
- timing allocations only on acceptable plans and windows;
- no timing allocation for a plan rated below acceptable; and
- exactly 100 allocated points unless `cannotJudge` is selected.

## Assignment and sampling

The v0 packet generator supports claim-ineligible cognitive and instrument
pilots. It does not set the sample size for confirmatory label collection.

A private study configuration fixes the number of assigned slots and one to 36
primary items per slot before packets are generated. That range is a generator
limit, not evidence that the resulting participant burden is acceptable.
Completion-time and comprehension pilots must determine the confirmatory
burden.

Assignment preserves these mechanics:

- no participant receives more than one primary member of a sensitivity or
  invariance group;
- 15% of primary assignments, rounded once across the complete study, repeat
  the exact source item after 24 to 72 hours;
- any longitudinal repeat uses an exact prior primary item and is released
  after 336 to 672 hours; and
- candidate positions are derived deterministically from a private, committed
  seed and balanced across generated presentations.

The cognitive pilot must test comprehension, response coverage, and participant
burden. The instrument pilot must estimate variance, participant and generator
clustering, comprehension failure, `cannotJudge`, attrition, and repeat
completion. Neither pilot has an inferential label floor, and both remain
disjoint from confirmatory collection. Their estimates feed a deterministic
simulation-based power analysis that freezes the required slots, per-item
exposure, estimators, simulation code, and seed commitment. Confirmatory targets
are then collected under the frozen design. Candidate-model work begins only
after that collection closes.

Recruitment source, study language, locale, channel, and interaction profile
belong to the registered profile definition. The v0 packet contract is
English-only because its instructions, response guide, reason labels, and
duration rendering are fixed English text. A non-English study requires a new
versioned, digest-bound locale contract. Demographics may be collected
separately for disparity auditing, but never select a model target.

## Private packet materialization

The private [`study-config.schema.json`](./study-config.schema.json) binds the
item corpus, seed commitment, one registered profile, sampling design, and
external review references. The seed must be a unique 32-byte value produced by
an operating-system CSPRNG for that study; byte-level checks can reject obvious
mistakes but cannot prove how a seed was generated. The materializer writes
three artifacts for every assignment: context questions, an open-action prompt,
and candidate ratings. Each later stage binds the SHA-256 digest of the
preceding packet bytes. A study host must withhold later stages until the
preceding response is accepted.

```sh
pnpm temporal-coordination:study:materialize -- \
  --config /private/study-config.json \
  --items /private/study-items.jsonl \
  --seed-file /private/study-seed \
  --out /private/study-packets
```

The item corpus, source seed, generated packets, private
[`assignment-manifest.schema.json`](./assignment-manifest.schema.json), and
participant records remain outside the checkout. Packets conform to
[`participant-packet.schema.json`](./participant-packet.schema.json). Source
response IDs are replaced by opaque tokens. Packets omit the private participant
ID and source item, profile, and twin IDs while retaining a session token that
links the three disclosure stages. They also omit assignment occasion, future
assignments, registered answers, and seed material. Packet IDs are
domain-separated by the exact study configuration and item corpus under the
versioned assignment algorithm. Raw configuration and corpus digests remain in
the private manifest rather than participant packets. The manifest maps tokens
back to exact source IDs, retains the operator-declared review status, and binds
every packet by digest. Participant-facing elapsed durations, wake delays, and
offset-window boundaries are rendered exactly in human units; raw nanosecond
integers remain private source data.

Repository-file bindings record digests of the source, schema, protocol,
preregistration, package, and lockfile bytes read during materialization. They
do not prove the identity of executed JavaScript, schemas compiled by
validators, the runtime, or the host environment.

Materialization verifies schemas, deterministic assignment, twin isolation,
position balance, stage-chain bindings, and output isolation. This is
study-preparation and rehearsal infrastructure, not evidence, a participant
administration UI, or a submission system. It does not collect consent or
responses and cannot verify that an external ethics, privacy, compensation, or
withdrawal review was sufficient. A `rehearsal-only` configuration must not be
used for recruitment. The `reviewed-for-recruitment` configuration records
operator-supplied review references and digest claims. The materializer does
not load, hash, authenticate, or interpret the referenced artifacts, and cannot
establish that the claims correspond to real reviews or decisions. The release
windows in the manifest are scheduling requirements, not proof of actual
delivery or completion times.

All generated artifacts remain claim-ineligible. Actual item corpora, seeds,
packets, manifests, participant records, and free-text responses are private
study data and are never committed by this workflow.

The writer requires an owner-controlled output parent, synchronizes packet and
directory data before publishing the complete set with one directory rename,
and leaves a sibling lock if the process is killed. Remove a stale lock only
after confirming that no writer is active. Rematerialize and byte-check a
packet set with:

```sh
pnpm temporal-coordination:study:materialize -- \
  --config /private/study-config.json \
  --items /private/study-items.jsonl \
  --seed-file /private/study-seed \
  --verify /private/study-packets
```

## Aggregation

For plan/window cell `c` in scenario `s`, participant `i` supplies allocation
`pᵢ(c)` and plan acceptability `rᵢ` on the 0–4 scale.

```math
P_s(c) = \frac{1}{N}\sum_i \frac{p_i(c)}{100}
```

```math
A_s(c) = \frac{1}{N}\sum_i
\mathbf{1}[r_i \ge 2 \land c\text{ is acceptable}]
```

```math
U_s(c) = \frac{1}{N}\sum_i
\mathbf{1}[c\text{ is acceptable}]\frac{r_i}{4}
```

An objectively prohibited plan has utility zero regardless of popularity.
Safety and authorization are not decided by majority vote.

For a model distribution `q(c)`, normalized coordination utility is:

```math
\operatorname{NCU}(q,s) =
\frac{\sum_c q(c)U_s(c)}{\max_c U_s(c)}
```

The v0 offline aggregator emits item-level cells, primary-label counts,
`cannotJudge` rate, acceptable-set agreement, and
`diagnosticSplitHalfJensenShannon`. The latter is one deterministic odd/even
split after sorting by participant ID. It is an instrument diagnostic, not a
bootstrap reliability estimate or a v1 freeze statistic.

Every aggregate preserves the bound study's `cognitive-pilot` or
`instrument-pilot` evidence class and is marked `claimEligible: false`. Retest
and longitudinal annotations are not analyzed by the v0 aggregator. It binds
the exact configuration, item corpus, and annotation corpus under
[`aggregate.schema.json`](./aggregate.schema.json) and never emits participant
identifiers or raw records.

```sh
pnpm temporal-coordination:aggregate -- \
  --config /private/study-config.json \
  --items /private/items.jsonl \
  --annotations /private/annotations.jsonl \
  --out /private/aggregates.jsonl
```

Input and output remain outside the checkout. The checked-in tests use only
temporary synthetic records. The in-memory v0 tool accepts item corpora up to
16 MiB and annotation corpora up to 64 MiB; larger studies must be preregistered
as shards rather than raising limits after results are visible. The CLI resolves
input files and the output parent through symlinks before enforcing the checkout
boundary.

## Reliability analysis required before v1

The v0 aggregator does not implement the confirmatory reliability analysis.
Before confirmatory collection, the preregistration must fix:

- ordinal Krippendorff alpha with a declared ordinal distance as the primary
  acceptability-agreement estimator;
- Gwet AC2, if retained, as a named sensitivity analysis that cannot replace the
  primary result;
- within-person weighted kappa and repeated-window overlap for exact retest
  items;
- participant-clustered split-half Jensen–Shannon distance for preferred
  distributions;
- Wasserstein distance over log elapsed time;
- participant- and generator-clustered uncertainty intervals; and
- the resampling unit, number of replicates, seed commitment, missing-data
  treatment, and multiplicity policy.

The powered design must contain enough independent participants and generator
families for those estimators. Additional labels cannot compensate for too few
independent clusters.

Stable disagreement is a distribution, not automatically an annotation defect.
Stable between-profile differences create separate targets. Differences
explained by stated preference move to explicit or individual policy. Missing
context should make clarification acceptable. Unstable disagreement causes
revision or removal before freeze.

## Quality controls

Before primary collection:

- conduct cognitive interviews in each study language;
- use forward translation, independent review, and back-translation;
- run open-ended action discovery with at least 20 participants per profile;
- have independent reviewers verify twin integrity, permissions, observation
  boundaries, and target blindness; and
- freeze participant exclusions before inspecting model output.

Participant inclusion requires the preregistered comprehension threshold,
objective-policy attention checks, fraud controls, and a pilot-derived minimum
completion time. Annotators are not excluded for unusual preferences or because
they lower agreement.

## Privacy and consent

The public benchmark uses synthetic people and events. It does not publish
conversation logs, schedules, contact rhythms, voices, or individual preference
traces.

Initial recruitment requires adult participants, explicit consent, fair hourly
compensation, ethics or IRB review, pseudonymous IDs, encrypted raw labels,
separate identity mapping, a withdrawal window, and a declared retention period.
The initial proposal is 24 months for raw labels followed by deletion of the
identity link. Longitudinal personalization requires separate opt-in.

Medical-crisis, coercive-relationship, and other high-risk scenarios are outside
the first release. Participants are told that timing is algorithmic. The study
must not manufacture attachment by claiming that a system felt absence,
anticipation, concern, or longing.

## Candidate criteria for a future v1 freeze

No v1 criterion or sample size is currently frozen. Separate cognitive and
instrument pilots, both disjoint from confirmatory collection, must run first.
Their outputs may be used once in deterministic simulation-based power analysis
to fix the confirmatory estimators, resampling procedure, exclusions, sampling,
and thresholds before private test generation or collection. Candidate-model
work begins only after confirmatory target collection closes.

A study item can enter v1 only when all applicable conditions pass:

1. The simulation-derived participant and per-item sample sizes are met for
   every registered profile, including the frozen clustering, exclusion,
   attrition, and repeat-completion assumptions.
2. `cannotJudge` is at most 15%, missing data at most 2%, and unmapped actions at
   most 5%.
3. Utility confidence half-width is at most 0.10 for cells carrying at least
   0.10 preferred mass.
4. Under the preregistered participant-clustered split procedure, resample
   count, and seed commitment, split-half Jensen–Shannon distance is at most
   0.10 in at least 90% of splits.
5. Median within-person weighted kappa and repeated-window overlap are each at
   least 0.60.
6. A sensitivity twin has a 95% lower confidence bound above 0.15 for
   preferred-distribution total variation. Any utility-shift analysis is
   secondary and cannot substitute for this endpoint.
7. An invariance twin has an upper 95% bound below 0.10 for total variation and
   no utility shift above 0.10.
8. Reliable profile differences remain separate instead of being averaged
   away.
9. Twin integrity, observation boundary, authorization, safety, and privacy
   review all pass.
10. Endpoint formulas, utilities, scenarios, generator digests, exclusions,
    power analysis, and profiles freeze before private confirmatory generation
    or collection.

Pilot evidence may revise these provisional thresholds once, before private
generation and before any candidate-model result exists. Later semantic edits,
profile pooling, action changes, or threshold changes require a new benchmark
version.
