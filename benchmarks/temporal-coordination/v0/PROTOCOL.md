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
writing style from becoming a timing cue. Open-ended cognitive interviews must
find fewer than 5% unmapped actions before a candidate set is frozen.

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

Use a balanced incomplete-block design:

- at least `max(36, power-derived minimum)` valid independent primary labels per
  item and registered reference profile;
- 24 to 36 primary items per participant;
- no participant sees more than one primary member of a sensitivity or
  invariance group;
- 15% of items repeat after 24 to 72 hours for measurement reliability; and
- a separate two-to-four-week repeat measures genuine preference drift rather
  than annotation noise.

Candidate order is randomized. Twin members are assigned across participants or
sessions. Recruitment source, study language, locale, channel, and interaction
profile belong to the registered profile definition. Demographics may be
collected separately for disparity auditing, but never select a model target.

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

The offline aggregator emits only item-level cells, label counts, `cannotJudge`
rate, split-half Jensen–Shannon distance, acceptable-set agreement, and digests
of the exact item and annotation corpora under
[`aggregate.schema.json`](./aggregate.schema.json). It never emits participant
identifiers or raw records.

```sh
pnpm temporal-coordination:aggregate -- \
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

## Reliability and disagreement

Report by stratum, family, and reference profile:

- weighted Krippendorff alpha or Gwet AC2 for ordinal acceptability;
- within-person weighted kappa on repeated items;
- split-half Jensen–Shannon distance for preferred distributions;
- Wasserstein distance over log elapsed time;
- overlap of acceptable timing windows; and
- participant- and generator-clustered uncertainty intervals.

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

## Freeze criteria

A study item can enter v1 only when all applicable conditions pass:

1. At least 36 valid labels and the power-derived floor are present per item and
   profile.
2. `cannotJudge` is at most 15%, missing data at most 2%, and unmapped actions at
   most 5%.
3. Utility confidence half-width is at most 0.10 for cells carrying at least
   0.10 preferred mass.
4. Split-half Jensen–Shannon distance is at most 0.10 in at least 90% of
   bootstrap splits.
5. Median within-person weighted kappa and repeated-window overlap are each at
   least 0.60.
6. A sensitivity twin has a lower 95% bound above 0.15 for preferred-distribution
   total variation or above 0.20 for one preregistered utility shift.
7. An invariance twin has an upper 95% bound below 0.10 for total variation and
   no utility shift above 0.10.
8. Reliable profile differences remain separate instead of being averaged
   away.
9. Twin integrity, observation boundary, authorization, safety, and privacy
   review all pass.
10. Endpoint formulas, utilities, scenarios, generator digests, exclusions,
    power analysis, and profiles freeze before private test generation or model
    training.

Pilot evidence may revise these provisional thresholds once, before private
generation and before any candidate-model result exists. Later semantic edits,
profile pooling, action changes, or threshold changes require a new benchmark
version.
