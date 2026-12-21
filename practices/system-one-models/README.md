# Fast Decision Models

[ai-toolkit](../../README.md) / [Practices](../README.md)

A fast decision model answers a typed question about some input and does not
write text. It is a "System 1" beside Claude as the slower "System 2": the fast
model sorts, scores and screens, and Claude reasons where reasoning is needed.
This page looks at one such model, TypeSafe's Jev, and at where it could and
could not fit beside Claude Code.

The vendor's documentation is at
[docs.typesafe.ai](https://docs.typesafe.ai/introduction). Facts below were read
there, on [typesafe.ai](https://typesafe.ai/pricing) and in OpenRouter's public
model list on 21 December 2026. Prices and versions change, so check them again
before acting on them.

## What Jev Is

The [introduction](https://docs.typesafe.ai/introduction) calls Jev "the first
System One model". A request sends a _state_ (text, images, application data)
and one or more typed questions about it. Each answer comes back as data with
probabilities, never as prose:

| Question type | What it asks               | What it returns                            |
| ------------- | -------------------------- | ------------------------------------------ |
| Choice        | Pick an option from a list | The choice, a probability per option       |
| Score         | Score the state on levels  | The score, a probability per level         |
| Noul          | Is this statement true?    | A probability from 0 to 1                  |
| Box           | Where is it in this image? | A box (Jev 1.14 or later), with confidence |

Several questions about the same state go in one request and are answered in
parallel. The vendor's
[parallel questions cookbook](https://docs.typesafe.ai/cookbooks/parallel_questions)
reports 13 questions in one call in 0.24 s, against 2.81 s for 13 separate
calls.

The [models page](https://docs.typesafe.ai/models) lists `jev-1.16.0` (launched
16 December 2026, supported until at least 16 December 2028), `jev-1.14.0` and
`jev-1.13.0`. A request holds 64k tokens and a question 32k, or 262k for both
with an opt-in header.

## Price and Access

| Item                  | Value                                                                   | Source                                                                            |
| --------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Input tokens          | USD 0.042 per million                                                   | [models](https://docs.typesafe.ai/models), [pricing](https://typesafe.ai/pricing) |
| Output tokens         | Free                                                                    | Same                                                                              |
| Jev 1.16 launch price | USD 0.021 per million input tokens until 31 December 2026 UTC           | Same                                                                              |
| US-only endpoint      | 1.1 times the model's rate                                              | Same                                                                              |
| Rate limits           | Per organisation, in the vendor's console; no default numbers published | [models](https://docs.typesafe.ai/models)                                         |

The API is `POST https://api.typesafe.ai/v1/systemone` with a bearer key, and
there are SDKs for Python (`typesafe-sdk`) and TypeScript (`@typesafe-ai/sdk`).

OpenRouter's model list (`https://openrouter.ai/api/v1/models`) has
`typesafe/jev-1.13`, `jev-1.14` and `jev-1.16`, at the same input prices, output
USD 0, 262,144 tokens of context, and output type "decisions". It also lists
`typesafe/jev-router`, which "picks the best model and reasoning effort for each
request" and returns text, with no fixed price shown. The vendor's pages that we
read do not mention OpenRouter or Jev Router, so how Jev Router chooses is not
verified here.

The two sources disagree on one point. The vendor's models page points the
`jev-latest` alias at `jev-1.14.0`, while OpenRouter's `~typesafe/jev-latest`
carries the Jev 1.16 price. Name a version, not the alias.

## Claims Checked

The brief came from a summary of a video. The video itself was not watched for
this page, so its numbers are listed with where they stand.

| Claim                                                  | Status                                                                                                                                              |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Returns only a yes/no, a pick or a score               | True, with a fourth type: a box in an image                                                                                                         |
| Input USD 0.04 per million, output free                | True: 0.042, and 0.021 for Jev 1.16 until 31 December 2026                                                                                          |
| Through the vendor or OpenRouter                       | True, both                                                                                                                                          |
| Answers in under a second                              | The vendor's own cookbook shows 0.24 s for 13 questions; no latency target is published                                                             |
| 20 to 200 times faster, 40 to 400 times cheaper        | The ranges are only from the video. The vendor's home page says "193.6x Faster, 444.6x Cheaper" on its own workflows, against LLMs it does not name |
| 70% saving by routing 12 prompts to the cheapest model | Only from the video                                                                                                                                 |
| Picks a skill from 145 in 5 s instead of 30 s          | Only from the video                                                                                                                                 |
| A toggle skill such as `/jv on`                        | Not in the vendor's plugin. Its one skill (version 0.6.2) teaches how to build apps that call Jev; it has no hooks and no toggle                    |

The vendor also says what Jev is not. Its
[coding agents page](https://docs.typesafe.ai/introduction/coding-agents) says
Jev "is **not** a drop-in replacement for the LLM behind Claude Code", and that
it is meant for use inside the apps a coding agent builds.

## Beside Claude Code

### Model Routing

Claude Code runs one model per session and changes it only when asked. The
[model configuration docs](https://code.claude.com/docs/en/model-config) cover
`/model`, `--model`, `ANTHROPIC_MODEL`, the `opusplan` alias (Opus in plan mode,
Sonnet to carry the plan out), and a `model` field for subagents and skills. A
skill's `model` applies only when a person runs it with `/name`. The docs
describe no automatic routing of each prompt to a cheaper model, and no hook
that picks the model for a prompt.

So a fast model can route only at the points where a choice already exists:

- **Before a session starts.** A wrapper asks "which model can do this
  task?" and starts `claude --model <choice>`. This is the cleanest fit.
- **When work is handed to a subagent.** The main session asks for a
  classification and then picks a subagent defined with a cheaper model. Claude
  is already running at that point, so the saving is only on the subagent's
  work.

Jev cannot be the model Claude Code talks to. It writes no text, and Claude
Code's [gateway docs](https://code.claude.com/docs/en/llm-gateway) say Anthropic
does not support routing Claude Code to non-Claude models.

### Skill Lookup

Claude Code loads a listing of skill names and descriptions into context, and
Claude decides which skill to use as part of its turn
([skills docs](https://code.claude.com/docs/en/skills)). There is no separate
lookup step that a faster model could replace.

The listing has a budget of 1% of the model's context window, and each entry is
cut at 1,536 characters. With many skills, Claude Code keeps every name but drops
descriptions, starting with the skills used least, so a skill can lose the words
Claude needs to match it. A skill with `disable-model-invocation: true` has no
description in the listing at all. With a large set of skills, the cost to look
at is matching, not seconds or context.

A fast model could pick the skills that matter for a task before the session
starts. A wrapper could then pass a settings file with `--settings` whose
`skillOverrides` sets the others to `"name-only"` or `"off"` for that session.
This works for personal and project skills; a plugin's skills are turned off by
disabling the plugin. That makes the idea testable, but nothing shows it would
pick better than Claude does with the full listing. The 5 s against 30 s figure
cannot be checked against anything in Claude Code's docs.

### High-Volume Classification

This is where the model fits as designed. Work that sorts many items into known
groups today either runs through a Claude call per item or through keyword
rules: junk mail, an issue's type, whether a notification needs a person,
whether a log line is an incident. A typed question with a probability fits
that work, and the vendor's
[probability routing pattern](https://docs.typesafe.ai/patterns/probability-routing)
shows the shape: act on a confident answer, and pass an unsure one to a person
or a reasoning model. Claude then sees only the hard cases.

## What It Would and Would Not Add

| Use                              | Adds                                                                | Does not add                                                  |
| -------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------- |
| Model choice for a whole session | A cheap pre-check before `claude --model`                           | Any change inside a running session                           |
| Model choice per prompt          | Nothing documented                                                  | Claude Code has no hook for it                                |
| Skill lookup                     | Possibly fewer skills per session, if one could load a subset       | A faster pick: Claude picks as part of a turn it takes anyway |
| Bulk classification              | Far cheaper calls than one Claude call per item, with probabilities | Reasoning or text; unsure cases still need Claude or a person |

## Worth a Trial?

Yes for bulk classification, no for model or skill routing inside Claude Code.

A trial on one classification job that already runs on Claude, such as junk mail
triage, would cost very little. A thousand items of 500 input tokens each is
half a million tokens: about USD 0.02 at the list price, or USD 0.01 at the
Jev 1.16 launch price. It still needs a decision first, because Jev is a new
supplier and an API account or an OpenRouter key.

Measure on a set of items whose right answer is known:

- agreement with the right answer, against the Claude model that does the job
  today on the same set;
- how well the probabilities match: of the answers given at 0.9, about nine in
  ten should be right;
- the share of items sent on to Claude as unsure, at the chosen threshold;
- time per item and cost per thousand items, from the vendor's usage figures.

Stop the trial if agreement falls short of the current Claude model at the
threshold where most items are settled without Claude.
