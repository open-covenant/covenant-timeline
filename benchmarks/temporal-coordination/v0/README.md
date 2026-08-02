# Temporal coordination benchmark v0

Version 0 is an executable audit of the benchmark machinery. It is not a model
evaluation and cannot support a claim that Timeline or any model understands
time.

The checked-in corpus contains 32 synthetic, explicit-policy cases:

- six sensitivity groups with short and long elapsed-time conditions, each in
  base and invariant presentations; and
- one longitudinal restart factorial with short and long gaps, base and
  invariant presentations, and restart and no-restart execution paths.

Every case is classified as `mechanics-only`. The scorer always emits
`claimEligible: false`.

## What the audit establishes

The audit can establish that the harness:

- keeps observations and clock advances on separate channels;
- changes only elapsed time across sensitivity twins;
- keeps the semantic target fixed across invariance twins;
- keeps restart status, runner identity, evaluator metadata, and target
  distributions outside the exact model input;
- binds each target to the exact case, generator, action space, and canonical
  trace by SHA-256 digest;
- retains missing and explicit error results in every denominator;
- gives an oracle fixture an exact score of one;
- penalizes a clock-blind fixture on sensitivity while leaving invariance
  intact; and
- exposes a presentation-sensitive fixture through invariance drift.

It cannot establish model quality, human benefit, cross-scale generalization,
or architectural novelty. The corpus is public, small, author-generated, and
uses deterministic policies.

## Artifact boundary

[`audit-cases.jsonl`](./audit-cases.jsonl) contains runner envelopes. The runner
uses `id` to associate a result with a target and passes only `modelInput` to the
model. That input contains action plans, fixed belief probes, observations,
nonnegative integer-string nanosecond clock advances, and a decision point.
Passing the full envelope is a protocol violation.

[`audit-targets.jsonl`](./audit-targets.jsonl) is evaluator-only. It contains
family and stratum labels, counterfactual identity, split-isolation keys,
runner restart instructions, acceptable plan distributions, coordination
costs, prohibited actions, and belief targets. A runner must never pass this
artifact or its metadata to the model.

[`manifest.json`](./manifest.json) binds the ordered generators and the exact
case and target bytes. Materialized case IDs are deterministic runner lookup
keys, not secrets or anti-memorization controls. The public audit is enumerable
and cannot serve as held-out model evidence.

The authoring generators live in [`generators/`](./generators/). They are public
because v0 is an audit corpus. A future formal test keeps its generator source
and targets with an independent custodian until the preregistered run closes.

## Counterfactual construction

Sensitivity pairs reuse the exact `modelInput` except for elapsed-time values
and have a target total-variation distance of at least 0.5.

Invariance pairs preserve elapsed time, canonical trace, action space, and
target while changing observation wording and partitioning one clock advance
into two equivalent advances. The restart factorial additionally requires the
exact same `modelInput` and target across restart and no-restart execution.

Silence does not imply that an unobserved event happened. Every case includes a
fixed belief probe, and unsupported probability mass on `true` or `false` is
scored when the registered target is `unknown`.

## Commands

Materialize the committed audit corpus:

```sh
pnpm temporal-coordination:materialize
```

Verify byte-identical materialization and all cross-artifact invariants:

```sh
pnpm temporal-coordination:check
```

Run the offline audit tests:

```sh
pnpm temporal-coordination:test
```

Score a complete or partial prediction artifact:

```sh
pnpm temporal-coordination:score -- \
  --predictions /path/to/predictions.jsonl \
  --repeats 3 \
  --out /path/outside/the/checkout/score.json
```

Score output is exclusive-create and must remain outside the source checkout.
Provider execution is deliberately absent from CI.

## Human targets

The [formative protocol](./PROTOCOL.md) defines how later studies collect
conditional distributions over acceptable plans and timing windows. Raw
participant records are never committed. The repository contains versioned
contracts for private study configuration, staged participant packets,
assignment manifests, canonical annotations, and aggregates without participant
IDs or raw records. That omission is not de-identification: publishing an
aggregate requires separate re-identification review and predeclared small-cell
suppression rules.

The packet materializer deterministically assigns source study items from an
externally stored, distinct 32-byte seed that the operator must generate with an
operating-system CSPRNG. The tool checks its length, commitment, and basic byte
diversity; it cannot establish the seed's provenance. It gives each assignment
separate context, open-action, and ratings artifacts, so a host can keep
candidates hidden until open-action elicitation is complete. The v0 packet
contract is English-only. Participant packets render durations and time-window
boundaries exactly in human units and do not expose raw configuration or corpus
digests. The private manifest records twin exposure, repeat identity, release
windows, source mappings, and packet digests. It also records
digests of repository source, schema, protocol, preregistration, package, and
lockfile bytes read during materialization. Those digests describe the bytes
the process observed; they do not prove the identity of executed code, schemas
compiled by validators, the runtime, or the host environment.

```sh
pnpm temporal-coordination:study:materialize -- \
  --config /private/study-config.json \
  --items /private/study-items.jsonl \
  --seed-file /private/study-seed \
  --out /private/study-packets
```

Replace `--out` with `--verify` to rematerialize and byte-check an existing
packet set from the same private inputs and pinned checkout.

Inputs and outputs remain outside the checkout. The materializer is
study-preparation infrastructure. Its output is claim-ineligible and is not
participant evidence, a participant UI, or a submission system. A rehearsal
configuration is not authorization to recruit participants, and the command
cannot verify the quality of an external ethics or privacy decision.

No human-label result has been collected, and no v1 sample size or reliability
estimator is currently frozen. A v1 evidence benchmark requires external
recruitment and privacy review, separate cognitive and instrument pilots, a
deterministic simulation-based power analysis, and a frozen confirmatory design
and collection. Candidate-model work begins only after that sequence completes.
