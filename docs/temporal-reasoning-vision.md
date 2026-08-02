# Temporal Reasoning Vision

## The problem

A long-running agent plans a release on Monday. On Thursday it receives a
correction showing that the security review finished after the deployment. A
transcript contains both claims, but it does not reliably preserve what the
agent knew at each point, which assertion was corrected, or whether the release
order was valid.

Covenant Timeline gives the agent a typed temporal state for those distinctions.
A host admits assertions from trusted tools, structured records, or reviewed
model proposals. A deterministic kernel checks what follows and returns
evidence that another process can verify.

```text
narrative, tools, sensors, and records
                   │
                   ▼
 evidence-referenced temporal assertions
                   │
                   ▼
        deterministic temporal kernel
                   │
        ┌──────────┼───────────┐
        ▼          ▼           ▼
    conclusion  ambiguity  contradiction
        │          │           │
        └──────────┴───────────┘
                   │
                   ▼
       proof-carrying temporal state
```

The current release implements tool-integrated temporal reasoning: models
exchange typed state with an external deterministic kernel during inference.

## The current substrate

Draft v0alpha3 represents:

- explicit metric and ordinal axes;
- isolated actual, planned, forecast, and hypothetical contexts;
- points, proper intervals, and bounded integer coordinates;
- duration, ordering, and overlap constraints;
- append-only correction, supersession, and retraction;
- historical record-time knowledge cuts;
- typed consistency, bound, point-relation, and interval-relation queries; and
- checked conclusions with schedules, paths, relation witnesses, or negative
  cycles.

The reducer and kernel operate on declared inputs. Calendar arithmetic,
time-zone conversion, recurrence, dense time, and cross-axis clock mapping are
not part of the current alpha.

Different temporal dimensions remain explicit:

| Dimension        | Meaning                                                     |
| ---------------- | ----------------------------------------------------------- |
| Occurrence time  | When an event happened in a declared temporal reference     |
| Valid time       | When an asserted state or fact applies in the modeled world |
| Observation time | When a source observed the subject                          |
| Assertion time   | When a source made the claim                                |
| Record time      | When the system admitted the assertion                      |
| Dependency order | Which event or obligation must precede another              |

Assertions bind to source evidence by content identity. Authentication, source
authority, and extraction correctness remain host responsibilities.

## The model boundary

Models may help turn evidence into typed assertions and queries, but their
output remains an untrusted candidate until a separate host admits it.

The model has two roles:

1. propose evidence-referenced temporal assertions and typed questions;
2. continue reasoning from checked conclusions, ambiguity, and diagnostics.

The kernel cannot repair a semantically wrong extraction. Evaluation therefore
has to separate assertion extraction, query construction, admission, solver
behavior, and final-answer accuracy.

The public
[model-interface v1 benchmark](../benchmarks/model-interface/v1/README.md)
compares Timeline-assisted reasoning with rolling narrative memory and
stateless full-context structured extraction. Direct answers remain a
secondary reference. Its suites measure delayed observations, historical cuts,
corrections, contradictions, bounded time, scenario isolation, and interval
relations while keeping invalid output visible.

The preregistered GPT-5.6 Sol run returned `kill`. Timeline reached 106/108
exact answers and 0.9574 assertion F1 and beat bounded narrative memory, but
stateless full-context structured extraction reached 107/108 exact answers.
Version 1 therefore does not support the claim that rolling Timeline state
improves frontier-model answer accuracy over simpler structured extraction.

The follow-on deployment-shaped proposal gate also returned `kill`. The model found
all relevant evidence records but represented only 2 of 24 non-exact bounds
correctly. Assertion F1 was 0.7692 and projected-state exactness was 76/108.
This rules out free-form model proposals as the default durable-ingestion path
for the current alpha. Models may preview candidates and checked conclusions;
an isolated operator surface controls admission under an explicit policy.

## What success means

For the current product, useful temporal reasoning means that a system can:

- preserve uncertainty instead of inventing precise timestamps;
- distinguish occurrence, observation, assertion, and record time;
- reconstruct what was knowable before a later correction arrived;
- detect inconsistent constraints and return a reproducible witness;
- keep planned, actual, forecast, and hypothetical scenarios isolated; and
- carry checked temporal state across model sessions and process restarts.

The deterministic tests establish the kernel properties. An external pilot
must establish whether they reduce operational reconciliation or improve audit.

## Evidence path

The [roadmap](../ROADMAP.md) records the completed negative model result. An
external long-running-agent pilot and an independently maintained
implementation can still test operational kernel value and protocol
portability. They cannot change the v1 model decision.

## Research boundary

Tool-integrated temporal reasoning is the current scope: a model reads admitted
temporal state, previews proposed changes, and calls a deterministic kernel
during inference. This
can work across model vendors without controlling their weights.

Inference-integrated research may place the kernel inside constrained decoding
or another inference stage. Model-native temporal reasoning is a stronger
claim: a trained or architected model must retain the capability when the
external kernel is withheld. That requires open-weight experiments, controlled
ablations, and held-out evaluation. Current product claims stop at
tool-integrated reasoning.

Recent work shows that models can learn elapsed time directly. Thinking
Machines' [Interaction Models](https://thinkingmachines.ai/blog/interaction-models/)
train on time-aligned micro-turns so silence, overlap, interruption, and elapsed
time enter model context. Timeline's research target is the longer horizon:
whether jointly trained, coupled multi-scale state can improve coordination
across live interaction, silent gaps, activities, commitments, and long-term
interaction history.

The [cross-scale temporal coordination research program](./temporal-presence-research.md)
defines that hypothesis, a dated prior-art scan, capacity-matched baselines,
causal interventions, and research gates. It is separate from the current
product contract and does not reinterpret the failed v1 or v2 gates.

Temporal graphs, interval algebra, constraint solvers, bitemporal data, and
neuro-symbolic reasoning are established fields. The substrate builds on
[Allen interval relations](https://doi.org/10.1145/182.358434),
[Simple Temporal Networks](<https://doi.org/10.1016/0004-3702(91)90006-6>),
[Lamport's happens-before relation](https://lamport.org/pubs/time-clocks.pdf),
[OWL-Time](https://www.w3.org/TR/owl-time/), and
[W3C PROV](https://www.w3.org/TR/prov-o/).

The v1 model-accuracy hypothesis did not survive controlled evaluation. The
remaining integration hypothesis is narrower: portable, evidence-referenced,
proof-carrying temporal state can preserve prior knowledge cuts across models,
runtimes, restarts, and organizations. Its operational value and portability
still require external use and an independent implementation.

## Initial use case

Long-running agents are the initial focus because their evidence, revisions,
dependencies, and effects can be inspected. High-stakes medical, scientific,
and financial uses require independent domain owners, evidence authority,
privacy review, and domain-specific evaluation. A temporal proof can show that
a conclusion follows from admitted assertions; it cannot establish that those
assertions were clinically, scientifically, or financially sound.

The npm alpha contains the v0alpha3 reference implementation alongside frozen
v0alpha1 and v0alpha2 checkpoint compatibility APIs. v0alpha3 remains
experimental while [RFC 0009](../rfcs/0009-temporal-reasoning-substrate.md) is
Draft.
