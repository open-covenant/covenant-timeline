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
participant records are never committed. The repository contains only the
study-item, annotation, and de-identified aggregate schemas plus an offline
aggregator tested with synthetic temporary fixtures.

Version 0 remains mutable while the instrument is piloted. A frozen v1 can be
created only after the protocol's reliability, privacy, power, and twin-integrity
criteria pass and before candidate-model training begins.
