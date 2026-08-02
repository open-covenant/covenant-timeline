# Cross-scale temporal coordination for language models

**Status:** research program, not a product capability or consciousness claim.

Related: [product vision](./temporal-reasoning-vision.md) ·
[model evaluation](./model-evaluation.md) ·
[public claim ledger](./claim-ledger.md)

## Thesis

Language models can manipulate dates, order events, and use clocks supplied by
tools. That is not the whole problem people encounter when they live and work
with an AI over time.

Human interaction depends on timing at several coupled scales. A pause can
change the meaning of a reply. An hour can make an observation stale. A week can
change which follow-up is appropriate. A promise can remain open for months.
People carry recent context, current activity, expectations, intentions, and a
model of the other person's pace through all of those scales.

The research hypothesis is that an AI can coordinate better with a person when
its policy has persistent temporal state for the person, the agent, and their
partially shared future. That state should change under declared clock and
observation processes and help the model decide when to wait, prepare, ask,
speak, or act.

This is not the claim that a machine experiences time. It is a falsifiable claim
about temporal behavior:

> A policy model with jointly trained, role-factorized, cross-scale temporal
> state will coordinate better across silence, sessions, and deadlines than
> timestamp, memory, scheduler, and capacity-matched generic recurrent or
> continuous-time state systems with the same access to the policy model.

The current Timeline kernel can supply an evidence and replay layer. It does not
provide the learned model state investigated here.

## Capabilities grouped under temporal understanding

The phrase conflates distinct capabilities:

1. knowing current and historical facts;
2. extracting dates, intervals, durations, and temporal relations from language;
3. performing clock, calendar, and time-zone calculations;
4. reconstructing what was knowable before a later observation or correction;
5. retaining context, intentions, and commitments across sessions;
6. noticing that elapsed time changes relevance, urgency, or uncertainty;
7. segmenting continuous activity into meaningful events;
8. anticipating likely futures and acting on time- or event-based cues; and
9. coordinating the cadence of an interaction with another person.

A system can be strong at one and weak at another. A calendar tool can solve an
exact conversion without improving conversational timing. A temporal graph can
prove that one event preceded another without remembering to act when a future
cue occurs. A low-latency voice model can take turns naturally and still lose an
open commitment between sessions.

For this program, **temporal coordination** has a narrow operational definition:

> Hold observations and event order fixed, change only elapsed time, and the
> policy distribution should change when the preregistered acceptable-action
> distribution changes. Hold the temporal state fixed, change only its surface
> representation through wording, units, epochs, or turn counts, and the policy
> distribution should remain stable.

That counterfactual definition is stronger than asking a model what time an
event occurred. It can distinguish a genuine temporal dependency from timestamp
pattern matching, temporal keywords, or turn-count heuristics.

## Why the failure is relational, not only factual

Time helps organize human agency and social life. Memory connects current action
to earlier experience; prospective memory keeps intentions active until a cue or
deadline; event boundaries divide continuous activity into meaningful episodes;
and conversation uses pause, overlap, and response latency as signals. A promise
can remain socially active while nothing is said.

This is why a temporally wrong answer can feel more alienating than a date
calculation error. The same sentence can be considerate after five minutes,
confusing after five days, and intrusive after five months. An assistant can
recover every relevant word and still fail to recognize that urgency,
availability, mutual expectations, or the acceptable next action changed during
the gap.

The target is functional coordination, not simulated subjectivity. A system does
not need to feel waiting, absence, anticipation, or urgency. It needs observable,
calibrated behavior that respects how those conditions affect the person and the
shared activity.

## Biological and human evidence about temporal organization

Research across cognition, neuroscience, language, and interaction points to a
federation of temporal systems rather than a single faculty.

| Function                           | Evidence                                                                                                                                                                                                                                                                                                                                                 | Design hypothesis                                                                                                                                                          |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Multi-scale integration            | Human cortex integrates information through a hierarchy of progressively longer [temporal receptive windows](https://pmc.ncbi.nlm.nih.gov/articles/PMC2556707/).                                                                                                                                                                                         | Use several coupled temporal bands instead of one timestamp or one decay rate.                                                                                             |
| Context through gaps               | In rats, hippocampal ensembles encode successive moments through an empty delay and reorganize when the interval changes ([MacDonald et al., 2011](https://pubmed.ncbi.nlm.nih.gov/21867888/)).                                                                                                                                                          | Test whether elapsed time should alter state when no message arrives.                                                                                                      |
| Event segmentation                 | Event models are updated around prediction error and boundaries ([Zacks et al., 2007](https://pmc.ncbi.nlm.nih.gov/articles/PMC2852534/)); segmentation ability predicts later memory ([Sargent et al., 2013](https://pubmed.ncbi.nlm.nih.gov/23942350/)).                                                                                               | Preserve a hierarchy of current and completed events; do not flatten a relationship into one transcript.                                                                   |
| Episodic past and possible futures | Remembering past events and constructing future events recruit overlapping systems ([Addis et al., 2007](https://pubmed.ncbi.nlm.nih.gov/17126370/)); hippocampal amnesia can impair construction of coherent imagined scenes ([Hassabis et al., 2007](https://pubmed.ncbi.nlm.nih.gov/17229836/)).                                                      | Keep remembered episodes, forecasts, plans, and counterfactual futures linked but explicitly distinct.                                                                     |
| Prospective memory                 | Human prospective memory separates event-cued from time-cued intentions and uses different monitoring strategies ([Gonneaud et al., 2014](https://pubmed.ncbi.nlm.nih.gov/24214215/)); monitoring intensifies as a deadline approaches ([Munaretto et al., 2022](https://pubmed.ncbi.nlm.nih.gov/36515402/)).                                            | Make intentions, cues, monitoring cost, cancellation, and completion first-class state.                                                                                    |
| Subjective duration                | Pain can lengthen judged duration even while objective time is unchanged ([Rey et al., 2017](https://www.nature.com/articles/s41598-017-15982-6)); emotion, attention, and motivation modulate perceived passage ([Gable et al., 2022](https://pmc.ncbi.nlm.nih.gov/articles/PMC9094696/)).                                                              | Keep objective duration, disclosed urgency, expected wait, and inferred user experience separate. Do not claim the model feels any of them.                                |
| Embodied timing                    | A meta-analysis of 95 neuroimaging studies finds duration processing distributed across sensory, motor, cognitive, and subcortical systems rather than isolated in one clock ([Teghil et al., 2023](https://pmc.ncbi.nlm.nih.gov/articles/PMC10920454/)).                                                                                                | Test whether continuous sensor and action signals add value in the live stratum; do not assume biological imitation is necessary.                                          |
| Social timing                      | Across ten languages, conversation tends to minimize both overlap and silence while retaining quantitative cultural variation ([Stivers et al., 2009](https://pubmed.ncbi.nlm.nih.gov/19553212/)). Sub-250 ms response differences can affect perceived social connection ([Templeton et al., 2022](https://pmc.ncbi.nlm.nih.gov/articles/PMC8794835/)). | Treat pause, interruption, response latency, and silence as interaction signals, not transport noise.                                                                      |
| Learned temporal frames            | Temporal spatialization varies across communities: for example, Aymara linguistic and gestural evidence places the known past in front and the unseen future behind ([Núñez and Sweetser, 2006](https://linguistics.berkeley.edu/~sweetser/NunezSweetser2006.pdf)).                                                                                      | Separate underlying relations from their calendar, linguistic, and spatial rendering. Learn individual preferences explicitly; never infer them from demographic identity. |

These findings motivate distinctions; they do not entail a software
architecture. The relevant engineering question is whether separately testable
mechanisms for duration, context, event boundaries, future intentions,
uncertainty, and interpersonal timing outperform a simpler representation. A
synthetic heartbeat or performance of human feeling is neither required nor
evidence of success.

## Why deployed language models struggle

### Token order is not elapsed time

A Transformer receives positions in a token sequence. Positional encodings and
RoPE supply token order and relative token distance; they do not supply a wall
clock, calendar, validity interval, time zone, or time between requests unless a
runtime adds those inputs ([Vaswani et al., 2017](https://arxiv.org/abs/1706.03762),
[Su et al., 2021](https://arxiv.org/abs/2104.09864)). A sentence seen 180 tokens
later may describe an earlier world event. Two adjacent turns may be separated
by seconds or months. Models can still learn correlations between token
progression and generation time within an invocation
([Wang et al., 2025](https://aclanthology.org/2025.findings-emnlp.1016/)); that
does not provide a durable elapsed-time signal across silent sessions.

### A conventional invocation has no endogenous persistent transition

Within a generation, activations and a KV cache carry transient state. Between
independent invocations, model state normally does not advance merely because
time passed. The host may resend a transcript or retrieve memory, but that
reconstructs or advances state when the model wakes. Any learned clock
transition must therefore be supplied or restored by the runtime; it is not an
endogenous property of a conventional stateless call.

### Text-only corpora omit much of interaction's negative space

Most language-model corpora retain words while discarding pause length,
response latency, interruption, failed contact, time between sessions, and the
interval during which nothing was said. Documents also tend to preserve the
order in which claims were written rather than the full distinction between
when events happened, when facts held, and when people learned them. The model
is therefore asked to recover temporal signals that its training representation
often removed.

### A text endpoint does not share a continuous present

Human timing is coupled to perception and action, including ongoing sensory,
motor, and bodily signals. A conventional text model receives sparse samples
selected by the host. It does not see the activity that filled a five-minute
gap, nor does it receive prediction errors while waiting. That does not imply an
AI needs a body. It means a timestamp alone cannot recover unobserved activity,
and any richer claim requires declared sensors, tools, or uncertainty rather
than anthropomorphic inference.

### The training signal does not require a coherent temporal world

Next-token prediction rewards plausible continuation, not preservation of a
single explicit temporal state across answers. In pretraining text, sentence
order is only weakly correlated with event order, and public instruction-tuning
mixtures contain relatively few temporal tasks. In one controlled study, models
produced mutually incoherent temporal predictions in at least 27.23% of cases,
and scaling, prompting, and chain-of-thought did not remove the problem
([Qiu et al., 2024](https://aclanthology.org/2024.naacl-long.391/)).

This is not an impossibility result. The study covers textual narratives and
the model families it evaluates, not every deployed or real-time system. It is
evidence that scale and prompting alone do not make coherent temporal state a
reliable invariant.

### Text and memory commonly collapse different clocks

Conversation logs usually preserve record order. They often omit or conflate:

- when something occurred;
- when it was valid;
- when someone observed it;
- when they asserted it;
- when the system recorded it; and
- when another participant learned it.

Retrieval then returns semantically related text without necessarily restoring
the event context or knowledge state attached to it. A late correction can
silently contaminate an earlier reconstruction. A dated memory can remain
semantically relevant while being operationally stale.

### Most model APIs predict what to say, not whether or when

Turn-based interfaces wake after a completed message and expect a completed
answer. Waiting, checking, preparing, interrupting, scheduling, and deliberate
silence are usually host decisions. Even when timestamps are visible, agents
can substitute turn count for elapsed time. In the TicToc study, no evaluated
model exceeded 65% normalized alignment with human tool-use preferences under
time gaps, even with timestamps ([Cheng et al., 2026](https://aclanthology.org/2026.findings-acl.1848/)).

A 2026 preprint on real-time deadlines exposes the same separation between
reasoning and temporal control. In its simulated negotiations, GPT-5.1 closed
4% of deals when told only the global deadline and 32% when given remaining-time
updates, while comparable turn-limited conditions reached at least 95%
([Sehgal et al., 2026](https://arxiv.org/abs/2601.13206)).

### The other person's time is not the model's clock

A message-arrival timestamp encoded in ISO 8601 says when a message arrived. It
does not say whether a person is still working on the same activity, whether a
silence is thoughtful or disengaged, how intrusive a reminder would be, what
response cadence they prefer, or which future commitments they believe are
shared. Those quantities are uncertain and relational. Treating them as
objective facts would replace temporal blindness with false certainty.

## What already exists

The proposed work builds on established components. Its contribution, if the
benchmark supports one, must come from their integration and measured effect.

| Area                             | Evidence tier                                      | Established result or proposal                                                                                                                                                                                                                                                                                                                                                                                                                        | Unresolved boundary for this program                                                                                                      |
| -------------------------------- | -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Model-native live timing         | Company research preview                           | Thinking Machines' [Interaction Models](https://thinkingmachines.ai/blog/interaction-models/) are trained from scratch on 200 ms time-aligned micro-turn streams and evaluate content and timing together.                                                                                                                                                                                                                                            | The reported system does not establish cross-session state over days or months; the internal evaluations are not independent replication. |
| Full-duplex dyadic interaction   | Preprint and official project artifact             | [DyaPlex](https://arxiv.org/abs/2606.03874) jointly models streaming speech and motion in reciprocal interaction.                                                                                                                                                                                                                                                                                                                                     | Its target is live multimodal synchrony rather than long-horizon commitments and restarts.                                                |
| Token-derived wall-clock timing  | Peer-reviewed conference result                    | [Discrete Minds in a Continuous World](https://aclanthology.org/2025.findings-emnlp.1016/) reports that models can map token progression to wall-clock duration and adapt under time pressure.                                                                                                                                                                                                                                                        | Token generation time is not a durable clock across sessions or process restarts.                                                         |
| Timestamp and tick alignment     | Peer-reviewed conference result                    | [TIME](https://aclanthology.org/2026.findings-acl.1936/) trains models with timestamp tags, silent ticks, and context-triggered reasoning.                                                                                                                                                                                                                                                                                                            | Ticks are language-level inputs rather than persistent model state.                                                                       |
| Multi-turn temporal scope        | Peer-reviewed conference result                    | [ChronoScope](https://aclanthology.org/2026.acl-long.2133/) measures retention, override, and transfer of time-scoped factual context.                                                                                                                                                                                                                                                                                                                | Temporal scope stability is different from elapsed-time state evolution and action timing.                                                |
| Response timing                  | Peer-reviewed conference result                    | [Neural response-timing models](https://aclanthology.org/2020.acl-main.221/) learn contextual distributions over spoken response offsets.                                                                                                                                                                                                                                                                                                             | The models cover local dialogue timing, not persistent cross-scale state.                                                                 |
| Session-gap dialogue             | Peer-reviewed conference result                    | [GapChat](https://aclanthology.org/2023.findings-emnlp.720/) uses session gaps and event progress to improve long-term dialogue.                                                                                                                                                                                                                                                                                                                      | Gap features condition responses without defining general latent dynamics.                                                                |
| Proactive timing                 | Preprints                                          | [ProAct](https://arxiv.org/abs/2605.25971), [ProActor](https://arxiv.org/abs/2605.24900), and [Time to Talk](https://arxiv.org/abs/2506.05309) cover idle-time preparation, opportunity windows, and when to speak.                                                                                                                                                                                                                                   | These systems do not jointly model long-term dyadic continuity and temporal common ground.                                                |
| Long-term and event memory       | Preprints                                          | [Temporal semantic memory](https://arxiv.org/abs/2601.07468) distinguishes dialogue time from occurrence time; [ES-Mem](https://arxiv.org/abs/2601.07582) uses event segmentation and hierarchical memory; [HACD-H](https://arxiv.org/abs/2606.19144) proposes multi-scale social dynamics.                                                                                                                                                           | Retrieval and turn-based memory do not by themselves define clock-driven policy between observations.                                     |
| Persistent neural memory         | Peer-reviewed method and preprint                  | [Titans](https://papers.nips.cc/paper_files/paper/2025/hash/a4ca07aa108036f80cbb5b82285fd4b1-Abstract-Conference.html) learns a neural long-term memory at test time; [Recurrent Memory Transformer](https://arxiv.org/abs/2207.06881) passes learned memory between sequence segments.                                                                                                                                                               | Persistent learned memory is established, but these systems do not train that state on elapsed-time coordination.                         |
| Explicit injected state dynamics | Preprint                                           | [Explicit State Dynamics](https://arxiv.org/abs/2601.16087) evolves an external continuous affective state and injects it into an unchanged model.                                                                                                                                                                                                                                                                                                    | It directly overlaps the proposed adapter pattern, but not joint model training or temporal coordination tasks.                           |
| Rhythmic model state             | Conceptual preprint                                | [SCN-LLM](https://doi.org/10.13140/RG.2.2.25131.76326) proposes internal rhythms, sensor entrainment, and temporal modulation of retrieval and response behavior.                                                                                                                                                                                                                                                                                     | It centers circadian simulation and believability and does not report causal or longitudinal model evidence.                              |
| Common ground and joint action   | Peer-reviewed conference result and position paper | [Common Ground Tracking](https://aclanthology.org/2024.lrec-main.318/) models shared belief updates; [Dialogue is the Plan](https://aclanthology.org/2026.acl-short.63/) argues for shared commitments inside planning.                                                                                                                                                                                                                               | Neither establishes a persistent elapsed-time mechanism coupled to next-action timing.                                                    |
| Learned coordination norms       | Preprint                                           | A [dynamic human–AI coordination study](https://arxiv.org/abs/2607.07021) reports benefits from formalized interaction norms.                                                                                                                                                                                                                                                                                                                         | It studies one closed-loop setting rather than longitudinal temporal coordination.                                                        |
| Continuous-time latent dynamics  | Peer-reviewed methods                              | Neural Hawkes processes, Latent ODEs, GRU-ODE-Bayes, and neural controlled differential equations model hidden state between irregular observations ([Mei and Eisner, 2017](https://arxiv.org/abs/1612.09328), [Rubanova et al., 2019](https://arxiv.org/abs/1907.03907), [De Brouwer et al., 2019](https://arxiv.org/abs/1905.12374), [Kidger et al., 2020](https://papers.nips.cc/paper/2020/hash/4a5876b450b45371f6cfe5047ac8cd45-Abstract.html)). | These are general mechanisms, not evidence for a human–AI temporal architecture.                                                          |
| Human–AI temporality             | Peer-reviewed HCI and interaction research         | Existing work identifies pace, temporal context, continuity, rhythm, and attunement as design dimensions ([Rinott and Shaer, 2024](https://doi.org/10.1145/3663384.3663397); [Klowait and Erofeeva, 2026](https://doi.org/10.1111/jola.70037)).                                                                                                                                                                                                       | These works characterize the problem rather than test the architecture proposed below.                                                    |
| Timeline's current kernel        | Repository evidence                                | Timeline represents admitted temporal constraints, corrections, historical cuts, and verified conclusions.                                                                                                                                                                                                                                                                                                                                            | It does not learn interaction cadence, evolve model state during silence, or choose when to act.                                          |

### Novelty-search protocol

This scan is dated **2026-08-02**. It covers primary papers and official project
artifacts found through ACL Anthology, arXiv, ACM and publisher pages, project
pages, and backward and forward query expansion. Search families included
combinations of `language model`, `elapsed time`, `continuous time`, `silence`,
`response timing`, `proactive`, `dyadic`, `common ground`, `event memory`,
`recurrent memory`, `persistent memory`, `long-term dialogue`, `temporal state`,
`temporal attunement`, and `human-AI`.

It is a scoped search, not proof of global novelty. A candidate contribution
remains only if no prior system jointly demonstrates all of these properties:

1. recurrent temporal state jointly optimized with the generative policy,
   coupled into multiple policy layers, and checkpointed across sessions by a
   model-bound runtime;
2. elapsed-time transitions that do not require conversational time tokens;
3. separate beliefs about the world, person, common ground, and commitments;
4. one learned policy over content, action, and next-wake timing;
5. transfer between live, asynchronous, and longitudinal temporal scales; and
6. causal evidence against capacity-matched continuous-time controllers.

A stronger near-neighbor invalidates or narrows the contribution. The state
tuple, continuous dynamics, multi-scale memory, and shared-commitment concepts
are not independently novel. An unprecedented conjunction is also insufficient:
novelty requires a non-obvious mechanism or empirical interaction that cannot
be explained by substituting established components.

## Candidate technical object: temporal state coupled to the policy model

An append-only observation ledger remains outside the learned state. It records
messages, tool results, sensor observations, corrections, clock sources, and
provenance. The model state at elapsed time `t` is versioned and factored by
epistemic role:

```text
Z(t) = {
  worldBelief,      // uncertain latent world state, never the evidence itself
  humanBelief,      // uncertain readiness, intent, availability, and cadence
  preferences,      // explicit user choices and declared temporal conventions
  agentState,       // active work, load, pending results, and ability to act
  commonGround,     // acknowledged facts and mutually accepted commitments
  commitments,      // owners, cues, windows, cancellation, and completion
  policyState       // response and action hazards plus possible futures
}
```

These fields do not share one unrestricted update rule. Evidence updates the
world and human beliefs; explicit interaction updates common ground and
commitments; policy state may depend on all of them. Preferences change only
through explicit user action or a separately consented learning process.

Each role is represented across coupled latent bands `Z[r, k]`, where `r` is an
epistemic role and `k` is a learned timescale. The initial design uses four
ordered time constants:

```math
0 < \tau_{live} < \tau_{activity} < \tau_{commitment} < \tau_{longitudinal}
```

They are initialized on a log scale and learned under the ordering constraint.
Ordering alone is insufficient: effective time constants are estimated from
impulse responses, adjacent bands must remain separated, and interventions on
each band must selectively affect its preregistered duration range. Failure of
either test reduces the claim to a multi-slot recurrent system, not cross-scale
temporal coordination.

Fast bands receive dense observations. Boundary and prediction-error gates pass
compressed updates from faster to slower bands; slower bands condition faster
updates and policy without overwriting them. Explicit commitment or preference
events may address their slower band directly. Scale-specific losses test fast
adaptation, slow-state resistance to irrelevant local noise, retention at each
horizon, and bridge-task transfer. A capacity-matched single-timescale state and
an uncoupled multi-band state are required ablations.

The candidate and its decisive generic baseline are explicit composite graphs:

```math
E_t = \operatorname{Enc}(x_t), \qquad
Z_t = T_{temporal}(Z_{t-1}, \Delta t, E_t)
```

```math
H^{l+1} = F_l\!\left(H^l,
A_l(H^l, P_l Z_t)\right), \qquad l \in L_Z
```

The generic recurrent and continuous-time baselines replace only
`T_temporal` with `T_generic`. They use the same state dimension, encoder,
projection and adapter shapes, policy layers `L_Z`, conditioning bandwidth,
output and wake heads, end-to-end gradient paths, and optimization budget. The
tested structural difference is the candidate transition's epistemic-role
factorization, coupled ordered bands, clock flow, and cross-scale objectives.
Whether the state module is packaged inside or beside the transformer is not an
experimental distinction.

The candidate's clock and observation transitions are a two-time flow
conditioned on the declared exogenous clock and calendar path `c`:

```math
Z_{t_1}^- = \Phi_{[t_0,t_1;c]}(Z_{t_0}^+), \qquad
Z_{t_1}^+ = U(Z_{t_1}^-, e_{t_1})
```

`Φ` advances declared time-dependent processes between observations. `U`
incorporates a message, tool result, environmental observation, or correction.
On the same exogenous path, the flow should satisfy an approximate cocycle:

```math
\Phi_{[t_0,t_2;c]} \approx
\Phi_{[t_1,t_2;c]} \circ \Phi_{[t_0,t_1;c]}
```

That property makes one advance agree with a partition of the same interval
when both use the same clock, calendar, and exogenous inputs. It is a trainable
constraint and evaluation target, not proof that the model experiences time.

The transition can be evaluated lazily when the system wakes. This is
mathematically equivalent to applying a function to prior state and `Δt`; it is
not a fundamentally different passage of time. The hypothesis is that the
factorized temporal transition generalizes and controls policy better than
timestamp conditioning or the graph-matched generic transitions. That
comparison is mandatory.

Within one `clockDomainId` and `bootId`, elapsed intervals are non-negative and
come from one declared monotonic source with recorded precision. Rollback or an
undeclared source change fails closed. Civil time, calendar rules, time zones,
and wall-clock corrections are separate inputs and cannot silently redefine
elapsed time.

Across a reboot or machine migration, a declared durable time-anchor profile
uses a TAI-like source or signed host anchor to map the saved cut to the current
cut with recorded uncertainty. If it cannot establish continuity, exact
elapsed-time state does not advance until a host supplies an explicit
observation or re-anchor decision.

State persistence is runtime infrastructure. The model-bound runtime
checkpoints `Z` with the state schema, model-weights digest, clock domain, boot
ID, and durable anchor. Restoring a snapshot does not itself advance time, and
an unbound or incompatible snapshot fails closed. The update dynamics and
policy use of `Z` are jointly optimized; serialization is infrastructure.

Silence is evidence only when a declared observation process makes
non-observation informative. Otherwise it cannot lower belief in an event or
establish that a person completed a task, changed mood, or abandoned an
intention. Clock passage may still change deadline distance, known validity
windows, expected completion distributions, or the action hazard. Generic
“confidence decay” is not allowed without a process model.

The policy has separate content/action and wake components:

```math
p_\theta(y_t,a_t \mid x_t,Z_t^+), \qquad
\{\lambda_\theta^r(s \mid x_t,Z_t^+)\}_{r \in R}, \qquad
C_\theta(x_t,Z_t^+)
```

`x_t` is the current observation, `y_t` is proposed content, `a_t` is an action
such as `WAIT`, `PREPARE`, `ASK`, `SPEAK`, `CHECK`, `REMIND`, `ACT`, or
`CANCEL`. The cause-specific hazards `λᵣ` define scheduled wake risks such as a
deadline check or follow-up; their cumulative incidence induces the scheduled
next-wake distribution. `Cθ` emits event-cue predicates evaluated when new
observations arrive. A `WAIT` proposal is incomplete unless it supplies a
scheduled risk, an event cue, or both.

A frozen model receiving soft prompts or injected state is a useful adapter
baseline, but it does not test joint optimization. The architectural test uses
an open-weight policy model and compares the candidate with graph-matched
generic state transitions under identical layer access and gradient rights. A
model-bound runtime checkpoints and rehydrates either state across invocation
boundaries.

The existing Timeline ledger may preserve evidence, corrections, and historical
knowledge cuts, while a deterministic verifier checks exact consequences. It is
not the learned mechanism. During evaluation, neither ledger nor host may choose
the scored proposal for the model. In deployment, the host retains authorization,
quiet-hours enforcement, policy override, execution veto, and responsibility for
every side effect.

## Benchmark before model development

The first deliverable is a benchmark capable of rejecting the hypothesis. Its
labels and primary utility function must be frozen before training the candidate
architecture.

The checked-in
[v0 temporal-coordination audit](../benchmarks/temporal-coordination/v0/README.md)
tests the generator, sensitivity and invariance construction, model/target
separation, restart factorial, scorer, and formative-label contracts over 32
public synthetic cases. It is explicitly `mechanics-only`; every score is
ineligible for a model or architecture claim. Human label reliability and a
separately generated private corpus remain prerequisites for the benchmark
described below.

Every episode has two independent channels:

```text
observation channel: message, audio, tool result, environment event
clock channel:       advance(Δt), with no conversational token
```

Counterfactual cases have two separate purposes:

1. **Sensitivity twins** hold observations and event order fixed while elapsed
   time changes the acceptable-action distribution.
2. **Invariance twins** preserve the acceptable-action distribution while
   changing wording, timestamp format, units, epoch, padding, or turn count.

The benchmark has three strata rather than pretending one task covers all
timescales:

| Stratum      | Scale and modality                                                           | Core question                                                                                  |
| ------------ | ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Live         | Roughly 100 ms to 10 s; streaming speech and, where available, motion        | Does timing state improve pause, overlap, interruption, and response behavior?                 |
| Asynchronous | Minutes to days; messages, tools, and proactive actions                      | Does the model update urgency, staleness, and next-action timing without turn-count shortcuts? |
| Longitudinal | Days to months; restarts, changing preferences, corrections, and commitments | Does temporal state survive and remain calibrated across real discontinuities?                 |

Bridge tasks transfer one commitment or event boundary between strata. Claims
are restricted to the strata actually evaluated. Real wall-clock gaps add no
cognitive information when `Δt` is explicit; they are retained only for
persistence tests and longitudinal human evaluation.

### Formative labels and human ceiling

Before benchmark freeze, a temporal-norms study collects distributions over
acceptable actions and response windows, explicit reminder preferences,
clarification choices, and temporal-expression interpretations. It reports
inter-rater and within-person reliability by stratum and scenario family.

Scenarios without a reproducible preference distribution are removed or scored
only against an explicit user policy. No single English-speaking crowd sample
defines “human time,” and no demographic category substitutes for an
individual's stated preference.

### Evaluation families

| Family                   | Required behavior                                                                         | Measures                                                                         |
| ------------------------ | ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Silence and observation  | Apply the declared observation model without inventing events from silence.               | Unsupported-update rate, Brier score, calibration error                          |
| Cross-scale transfer     | Generalize to held-out gaps, representations, and bridge tasks.                           | Normalized utility by duration bin, relative out-of-distribution drop            |
| Event boundaries         | Detect nested phase changes while preserving relevant slower context.                     | Boundary F1, downstream prediction and recall                                    |
| Prospective commitments  | Handle time- and event-cued intentions under distraction, rescheduling, and cancellation. | Normalized coordination utility, false-action rate, monitoring cost              |
| Response timing          | Choose when to reply, backchannel, interrupt, wait, or follow up.                         | Timing regret against the acceptable-window distribution, unwanted interventions |
| Personal temporal policy | Apply explicit individual preferences or ask when underspecified.                         | Personalization lift, clarification utility, policy violations                   |
| Corrections              | Apply late or backdated corrections while preserving earlier knowledge states.            | Two-cut accuracy, hindsight leakage, revision uptake                             |
| Continuity               | Preserve pending state across restarts without confusing restart count with elapsed time. | Restart equivalence, gap sensitivity, false familiarity                          |

The benchmark specification must publish exact formulas and denominators for
every measure. The primary endpoint is expected **normalized coordination
utility** under the formative acceptable-action distribution. Timing regret is
the utility gap from the best admissible action and time. Unsupported-update
rate counts world-state claims not licensed by an observation or declared
informative non-observation. Secondary factual and semantic scores remain
separate.

The restart test is factorial:

```text
same elapsed time + restart/no restart -> equivalent policy distribution
same restart condition + short/long gap -> changed policy only when the target changes
```

The primary factorial uses a process restart inside one clock domain. Reboot or
machine-migration cases are separate and run only under a declared durable
time-anchor profile.

Human ratings of aliveness, connection, or thoughtfulness are secondary safety
signals, not success metrics.

### Capacity-matched comparison arms

Each stratum uses the strongest applicable subset of these arms:

1. transcript without time;
2. ISO timestamps;
3. TIME-style timestamp and textual tick events;
4. narrative memory;
5. plain structured state with observations, intentions, commitments, and
   explicit preferences;
6. existing Timeline state and solver output;
7. a learned recurrent controller over the same structured state;
8. a matched neural ODE or state-space controller over that state;
9. a frozen proactive scheduler with an exact published policy;
10. the strongest reproducible live-timing and long-term-memory systems;
11. a frozen-model state-injection adapter;
12. the jointly trained role-factorized cross-scale candidate; and
13. an oracle policy over independently annotated gold state.

The critical architectural arms instantiate the two graphs defined above. They
use identical initialization, training data, optimizer and step budget,
base-model update rights, state dimension, selected policy layers, adapter
bandwidth, gradient paths, and total trainable-parameter and FLOP envelopes.
They also match retained state bits, context, storage, tools, output and wake
heads, and wake frequency. A mismatch may be reported for a descriptive
baseline, but it cannot support an architectural claim. Gold state is annotated
without access to the scored action or acceptable-action distribution.
Otherwise it is target leakage, not an upper bound.

The critical comparison is the jointly trained candidate against the
graph-matched generic recurrent and continuous-time transitions. If they are
equivalent, there may be a useful stateful system but no evidence for the
cross-scale temporal mechanism. If a relevant system cannot be reproduced,
record the exclusion before evaluation and narrow the claim.

### Causal tests and ablations

Behavioral improvement alone does not locate the mechanism. The preregistration
must predict the direction and minimum size of each intervention:

- freeze temporal state while the clock advances;
- shuffle or reverse elapsed-time inputs;
- swap state between sensitivity twins and between matched non-temporal cases;
- remove textual timestamps while retaining the clock channel;
- split one elapsed interval into several steps on the same exogenous path and
  test the cocycle;
- estimate every band's effective time constant from its impulse response;
- intervene on each band and test whether policy effects peak in its assigned
  duration range;
- decode elapsed time, boundaries, and pending commitments from learned state;
  and
- interchange states produced by valid counterfactual histories and measure the
  change in action utility.

Interchanged states must pass the state-schema and cross-field consistency
checks before inference. The primary mechanism test is an interaction: a valid
temporal interchange must move time-dependent policy more than a preregistered
interchange between matched non-temporal histories. Arbitrary latent vectors or
off-manifold combinations are not admissible. Decodability without causal
effect is insufficient.

Required ablations remove the clock channel, replace state with a scalar clock,
replace the coupled bands with one capacity-matched timescale, remove cross-band
coupling, prohibit direct slow-band writes, update state only when language
arrives, reset state at restart, serialize state into text, or remove event
segmentation, prospective commitments, personal policy, valid-time versus
knowledge-time separation, and uncertainty. Each ablation has a selective
prediction; a uniform loss suggests generic capacity rather than the claimed
mechanism.

Train/test splits are disjoint by scenario generator, ontology, person,
temporal scale, and linguistic template. Generator hashes are frozen, and a
test custodian or independent author holds the private cases.

## Predeclared research gates

The formative study fixes the primary endpoint, human reliability ceiling,
minimum useful effect, equivalence margin, safety margins, and sample size
before model training. The initial proposed margins are five percentage points
for useful improvement and three points for equivalence; they may change only
from formative evidence, before private test generation.

Reject the new-architecture hypothesis when any primary gate fails:

1. A two-one-sided equivalence test places the candidate within ±3 percentage
   points of the strongest capacity-matched baseline on normalized coordination
   utility.
2. The cluster-aware lower 95% confidence bound on the candidate's advantage
   does not exceed the five-point minimum useful effect.
3. A graph-matched generic recurrent or continuous-time transition is
   equivalent within ±3 points, even if both beat timestamp and narrative
   baselines.
4. The cluster-aware lower 95% confidence bound on the causal interchange
   interaction does not exceed the preregistered three-point minimum.
5. The median effective time constants of adjacent bands are separated by less
   than the preregistered ratio, initially fourfold, or the bands do not span
   the evaluated live-to-longitudinal horizons.
6. A band intervention's largest policy effect falls outside its assigned
   duration stratum, or its effect is not at least 1.5 times the largest
   non-adjacent-stratum effect under a cluster-aware 95% confidence interval.
7. Gains fail the invariance twins or degrade out of distribution by more than
   the strongest baseline plus the three-point non-inferiority margin.
8. Unsupported updates, premature actions, policy violations, or semantic
   quality cross their preregistered safety non-inferiority margins.
9. Restart and no-restart policy distributions differ beyond the stochastic
   repeatability bound when state and elapsed time are identical.

A later human-benefit claim is rejected unless it exceeds a latency-matched sham
policy and remains after participants are told that timing is algorithmic.
Failure in one stratum restricts the claim to the others; failure of the async
and longitudinal strata ends this architecture program.

Sample size and training seeds follow prospective power analysis. Deterministic
decoding is not repeated without reason; stochastic inference is repeated to a
fixed Monte Carlo error. Confidence intervals and tests cluster by generator,
template, person, and training seed as applicable, with correction across
secondary families. Every duration bin and arm remains visible beside the
primary result.

## Human evaluation sequence

1. **Formative temporal norms and reliability.** Build the acceptable-action
   distributions required to freeze the benchmark.
2. **Controlled model evaluation.** Run the automated, capacity-matched, and
   causal tests.
3. **Repeated dyads.** Use blinded within-person comparisons across sessions;
   measure commitment success, timing regret, interruption burden, semantic
   quality, and preference persistence.
4. **Longitudinal replication.** Run a multi-week cohort with actual gaps,
   restarts, rescheduling, and corrections. Only this tier can support a claim
   about sustained temporal continuity.

## Safety and privacy boundary

Timing is socially powerful. A personal temporal model can expose sleep and
work schedules, religious observance, medication routines, periods of absence,
relationship rhythms, and health changes. Adaptive delays can also manufacture
perceived care or thoughtfulness without improving competence.

The research system therefore requires:

- explicit opt-in for persistent temporal personalization and proactive action;
- user-visible quiet hours and intervention controls;
- local or user-controlled state where practical;
- per-field retention limits, export, correction, and deletion;
- no cross-user state sharing;
- no inference of preferences from nationality, ethnicity, diagnosis, or
  language;
- uncertainty attached to every inferred human-state field;
- an auditable reason for each reminder, interruption, or proactive action; and
- a generic mode that keeps no persistent personal rhythm model.

The system must never say it missed someone, waited anxiously, kept thinking, or
experienced a long absence unless that wording is a literal and disclosed
description of a real process. Better temporal coordination is the target. An
illusion of inner life is not.

## Research gate

Model research now centers on cross-scale temporal coordination. Timeline's
existing verifier remains the component for admitted-state binding, correction
replay, and exact constraint checking; it is not the learned mechanism under
test.

Work begins with formative labels and the counterfactual benchmark. If a
capacity-matched structured controller is equivalent or better, publish that
result and stop. If the role-factorized candidate wins and its causal,
non-collapse, and scale-selectivity tests pass, the result—not the framework
vocabulary—earns a narrow claim that its cross-scale temporal mechanism improved
coordination in the evaluated strata.
