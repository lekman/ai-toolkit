# Verification and Risk

[ai-toolkit](../../README.md) / [Practices](../README.md) / [Software Factory](README.md)

When work in the [Software Factory](README.md) counts as complete, where each
check sits, and how the risk class of a requirement sets the amount of
verification it gets. Read it before you set the gates for stages 5 and 7,
or before you sign a release in stage 8.

Every task is verified. The system is validated. Effort follows risk, so a
low risk change costs little to verify and a high risk change costs a
person's time on its test design and on each change.

## Verification

### Three States of Complete

- **Code complete.** The change is merged and its functional tests pass.
- **Validated.** Every required check has evidence, and a person has
  reviewed it. This is done.
- **Value proven.** The epic's adoption measure is met after delivery.

Count work closed with a deviation separately. It lowers the open number
without proving anything.

### Where Each Check Sits

[Merge, Release and Ship](../engineering/merge-release-ship.md) defines
installation, operational and performance qualification (IQ, OQ and PQ) and
intended use (IU). It is the authority for what each one shows.

| Check | Level                  | Evidence                                                          |
| ----- | ---------------------- | ----------------------------------------------------------------- |
| IQ    | Release or environment | Pipeline record of versions and configuration                     |
| OQ    | Story                  | Automated tests traced to requirements                            |
| IU    | Epic or user journey   | Browser automation against intended use                           |
| PQ    | Epic or release        | Measured performance against a numeric limit set before the build |
| Value | Epic                   | Measure and baseline set before the build                         |

### Verification by Risk Class

| Risk   | CI gates | AI review                    | Person                               |
| ------ | -------- | ---------------------------- | ------------------------------------ |
| Low    | All      | One pass                     | Samples                              |
| Medium | All      | One pass, other model family | Approves the stack                   |
| High   | All      | Two reviewers                | Approves test design and each change |

The "Person" column is review during verification. The sign-off in stage 8
is separate, and a named person gives it on the evidence card at every risk
class. [Agent Code Review](../engineering/code-review/README.md) decides who
approves a merge by what a mistake would cost. Where its table names a
person for a change, that holds whatever the risk class says.

### What Counts as Evidence

- Release evidence is a run against the build recorded in stage 6 that
  names the test and shows it passed. It stays tied to that build's
  identity even if main moves before the merge. If the build changes, it is
  qualified again.
- The CI tests in stage 5 are task evidence only. They do not count toward
  the sign-off in stage 8.
- Reading the merged text is accepted for tooling and documentation. It is
  not accepted for code behaviour.
- AI review is a filter. Its output varies between runs, so it is not
  qualification evidence.
- A test written after the code must be shown to fail when the behaviour is
  broken.

### Verified Before the Merge, Built Once

The factory deploys the assembled stack to a sandbox in stage 6 and
qualifies it in stage 7, before the stack merges in stage 8. A person then
signs on evidence from a running system.
[Merge, Release and Ship](../engineering/merge-release-ship.md) tests after
the release instead, and forbids a release that is rebuilt for production.
The factory keeps that rule. Stage 6 records the build by its image
digest, and the release in stage 8 ships that exact build. Nothing is
rebuilt between the sandbox and production. When main moves before the
merge, the evidence still names the recorded build, and a change to that
build means qualifying it again.

## Risk

The risk class decides how much verification a requirement gets. Stage 2
sets it, and a person approves it where the class is high or the agents
disagree.

### Two Axes

- Regulatory risk, scored with the organisation's existing risk table.
- Security risk, scored separately.
- The risk class is the higher of the two.

### Regulatory Tiers

These tiers fit a system that keeps regulated records. Replace them with
the organisation's own risk table where it has one.

- **High.** The change can alter record identity, approvers, submission or
  voiding.
- **Medium.** It alters content generation rules or policy texts.
- **Low.** It alters formatting or presentation only.

Decide by the effect of the change, and ignore the wording of the ticket.

### Security Tiers

- **High.** Authentication or authorisation, secrets or keys, network
  exposure, production access, or access across tenants.
- **Medium.** Personal data or an external interface, without a change to
  access.
- **Low.** None of these.

### Two Independent Runs

- Two agents classify each requirement without seeing each other's answer.
- Agreement becomes a proposal. Disagreement goes to a person.
- Do not resolve a disagreement by taking the higher value, because that
  hides it.

Two runs cost twice the tokens of one. The second run is what makes a
disagreement visible, so it is the cost of knowing when to ask a person.
