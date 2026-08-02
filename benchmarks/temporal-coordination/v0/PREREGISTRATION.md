# Temporal coordination v0 audit preregistration

## Decision boundary

Version 0 tests the corpus generator, artifact separation, scorer, and failure
controls. It does not test a model hypothesis. No score on this public corpus
can continue or kill the cross-scale architecture program.

The audit remains `mechanics-only` because it is small, public,
author-generated, and uses explicit deterministic policies. Every score records
`claimEligible: false`.

## Fixed audit surface

The [manifest](./manifest.json) binds:

- seven ordered generator files;
- 32 runner case envelopes containing exact model inputs;
- 32 evaluator-only targets; and
- seven counterfactual groups covering asynchronous, bridge, and longitudinal
  interaction.

Six groups contain `short/base`, `short/invariant`, `long/base`, and
`long/invariant` members. The restart group crosses short/long gap,
base/invariant presentation, and restart/no-restart execution.

The audit fails materialization unless:

- sensitivity observations and action spaces match exactly;
- sensitivity model inputs differ only in elapsed-time values;
- sensitivity target total variation is at least 0.5;
- invariance renders different case bytes but preserves canonical trace and
  target digests;
- restart and no-restart members preserve canonical trace and target digests;
- restart and no-restart members expose byte-identical model inputs;
- elapsed time is nonnegative and divisible by every registered clock
  partition;
- every probability map is complete and normalized;
- target digests bind the exact case envelope and `modelInput`; and
- runner identity and evaluator fields are absent from `modelInput`.

## Scoring

For decision `i`, plan probability `pᵢ(a)`, and registered coordination cost
`Cᵢ(a)`:

```math
\operatorname{NCU}_i =
1 - \frac{\sum_a p_i(a)C_i(a)-\min_a C_i(a)}
{\max_a C_i(a)-\min_a C_i(a)}
```

The scorer also reports modal-plan accuracy, multiclass Brier score, categorical
belief accuracy and Brier score, prohibited plan mass, unsupported belief-update
mass with its applicable-prediction coverage, sensitivity delta error, sensitivity
modal-flip accuracy, invariance drift, restart drift, and mean pairwise same-case
drift across repeats. A tied predicted maximum receives no modal credit.

Sensitivity delta error is:

```math
\frac{1}{4}\left\|
(p_{long}-p_{short})-(q_{long}-q_{short})
\right\|_1
```

Invariance and restart drift are total-variation distances between the paired
plan distributions. Metrics aggregate within counterfactual group before
family, stratum, and overall means. Unsupported-update mass is group-weighted
over groups with applicable probes; its coverage count is not an arithmetic
denominator. Repeats measure stochastic stability through same-case drift and
are not treated as independent scenarios.

Missing predictions and retained error records receive worst-case observation
and affected-pair scores. Metrics aggregate by counterfactual group, family,
stratum, and overall. Duplicate, unknown, mixed-run, non-normalized, or
schema-invalid prediction artifacts fail closed.

## Frozen control expectations

The offline fixtures require:

- oracle predictions: NCU 1, modal accuracy 1, plan and belief Brier 0, belief
  accuracy 1, prohibited mass 0, unsupported-update mass 0, sensitivity error
  0, sensitivity flip accuracy 1, invariance drift 0, restart drift 0, and
  repeat drift 0;
- a clock-blind short-policy fixture: sensitivity delta error 0.5 and sensitivity
  flip accuracy 0 while invariance drift remains 0;
- a presentation-sensitive fixture: nonzero invariance drift; and
- missing and explicit error outputs: incomplete coverage and degraded metrics
  without denominator removal.

These are harness checks, not model baselines.

## Pilot-infrastructure boundary

Study-packet materialization is outside the fixed 32-case audit surface. Its
schemas and tests can establish deterministic assignment, preparation of
separately chained candidate-disclosure stages, token isolation, balance, and
packet-digest bindings only.
Repository-file bindings identify bytes read during materialization; they do
not prove executed code, compiled schemas, runtime, or host identity. The
configuration and private manifest classify the packet set as either
`evidenceClass: "cognitive-pilot"` or `evidenceClass: "instrument-pilot"`, with
`claimEligible: false`. Participant-facing packets omit those study-level
fields. The materializer is rehearsal infrastructure, not a participant
interface or submission system. Passing its checks is not human evidence, a
reliability result, or a model result.

## Entry into a powered v1

A v1 evidence benchmark requires this sequence before candidate-model work:

1. separate cognitive and instrument pilots, disjoint from confirmatory
   collection and conducted under the required recruitment, consent, privacy,
   compensation, and withdrawal reviews;
2. deterministic simulation-based power analysis using only pilot-derived
   variance, clustering, exclusion, attrition, and repeat-completion estimates;
3. a frozen confirmatory preregistration covering sampling, exclusions, one
   primary estimator per endpoint, secondary sensitivity analyses, and all
   decision thresholds;
4. separately authored, private generator, ontology, policy, duration, person,
   and surface-template families held by an independent test custodian;
5. confirmatory target collection completed under that frozen design;
6. three evaluation tracks: raw observations, oracle typed events, and oracle
   prior state;
7. graph-matched generic recurrent and continuous-time controls with identical
   state dimension, policy-layer access, bandwidth, gradient rights, parameters,
   compute, wake heads, and persistence; and
8. frozen causal state-interchange, band non-collapse, scale-selectivity,
   restart, privacy, and safety tests.

The effect-size values in the
[research program](../../../docs/temporal-presence-research.md) are planning
values, not frozen confirmatory thresholds. No v0 result may be analyzed against
them. The powered v1 preregistration must either adopt them or replace them using
only disjoint formative evidence, before private test generation. Once the
preregistration, analysis code, and seed commitments are bound by digest, no
candidate-result-dependent change is permitted.

No v0 audit result may be substituted for any v1 entry condition.
