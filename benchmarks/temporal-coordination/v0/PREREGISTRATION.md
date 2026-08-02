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

## Entry into a powered v1

A v1 evidence benchmark requires, before candidate training:

1. formative labels satisfying the [protocol](./PROTOCOL.md);
2. power analysis and frozen cluster-aware estimators;
3. separately authored, private generator, ontology, policy, duration, person,
   and surface-template families;
4. an independent test custodian;
5. three evaluation tracks: raw observations, oracle typed events, and
   oracle prior state;
6. graph-matched generic recurrent and continuous-time controls with identical
   state dimension, policy-layer access, bandwidth, gradient rights, parameters,
   compute, wake heads, and persistence; and
7. frozen causal state-interchange, band non-collapse, scale-selectivity,
   restart, privacy, and safety tests.

Provisional powered-corpus gates remain the ones in the
[research program](../../../docs/temporal-presence-research.md): a lower 95%
bound above five points for normalized coordination utility over the strongest
matched baseline, equivalence within three points as a kill result, a causal
interaction lower bound above three points, and noninferiority on invariance,
safety, semantic quality, and restart behavior. Formative evidence may change
those numbers only once, before the private corpus exists.

No v0 audit result may be substituted for any v1 entry condition.
