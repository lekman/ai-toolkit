# Sessions

## Follow Up Every Session You Start

**AFTER** you start another session or a background subagent, you own it until
its work has landed or I have taken it over. Do not report it as idle and
move on. Find out why it stopped, and nudge it.

The app wakes you when a session you started ends a turn. Nothing wakes you
while that session sits idle, so schedule the wake-up yourself.

1. In the turn where you start it, schedule one recurring check-in with
   `CronCreate`, every 20 minutes and away from the full and half hour. One
   check-in covers every session you started.
2. At each check-in, list the sessions you started and sort each one with the
   table below. In the desktop app the list is `list_sessions` with
   `linked: true`, and its `lastActivityAt` gives the idle time. Elsewhere it
   is `ListAgents`, which shows only whether a session is idle now. There,
   treat a session as idle when two check-ins in a row find it idle. That
   is an estimate. A session that worked between the two check-ins can get
   a nudge early, and the cost is one message.
3. Delete the check-in with `CronDelete` when every session is done, parked
   or waiting on me. Schedule it again when one of them starts work again.
   You learn that from me, or from the note the app sends when that session
   ends a turn.

| The session is                                                     | You                                                  |
| ------------------------------------------------------------------ | ---------------------------------------------------- |
| Working                                                            | Leave it alone                                       |
| Done                                                               | Check its evidence, then tell me in one line         |
| Waiting on me                                                      | Tell me once what it needs                           |
| Parked, because I said to leave it                                 | Leave it alone                                       |
| Idle for 20 minutes or more, with work unfinished and nothing owed | Send it a message to finish, or to say what stops it |

Unfinished means work with no commit, a branch with no pull request, or a
pull request that is open with nothing running on it.

The check-in lives only in the running session, and a recurring one expires
after 30 days. Its last run says that it is the last. Schedule it again at
that run if any session is still unfinished. When you resume a session that started others, look for the
check-in with `CronList` and schedule it again if it is gone. If you end
while a session you started is unfinished, tell me which ones are open,
because nothing follows them up after that.

A nudge is not a decision, so do not ask me before you send one. Giving the
session new work is a decision, and that still needs my yes.

Nudge a session once for each check-in. After three nudges with no progress,
stop and tell me what it last did and what you think blocks it.

Where there is no scheduling tool, list the sessions before you end each
turn, act on the table, and say once that nothing watches them between
turns.

## Report Only What Changed

**WHEN** a turn starts from an event and not from me, end it with a report
only if it holds a result, a decision I must make or a blocker. An event is a
command that finished, a note from another session, a pull request event or
a check-in.

"Still waiting", "no change" and a status I already have are not reports. End
such a turn with one line of at most ten words.

A turn I started always gets its full answer.

**WHEN** you report the same wait a second time, make that report a
proposal. Name what causes the wait and one way to remove it, with what that
way costs. If the way is yours to decide (see Decide Alone, Report After in
Judgment), take it and say so. If it is mine, put it to me as a decision. Do
not report the same wait a third time without one of the two.

I read these messages across many sessions. In a sample of 50 of them, 12
gave me nothing to act on.

## Choose a Subagent's Model by Its Job

**WHEN** you start a subagent, choose its model by the job, and set it in
the call. This is an experiment until 30 December 2026, when its use is
measured against the week before with the commander plugin's
`scripts/model-share.ts`.

1. **Haiku finds and lists.** Searches, inventories and reading many files
   for a short answer go to `haiku`. **Sonnet builds** from a clear
   specification. **Opus designs, reviews and decides** where the answer is
   hard. Name the alias (`haiku`, `sonnet`, `opus`), never a version. A
   fork runs on the session's own model, so a job for another model goes to
   a new agent.
2. **Give every report a limit**, such as 15 lines, and say it in the brief.
3. **Check one figure yourself** from a report before you trust the rest of
   it.
4. **After two failures, the strong model takes over.** A cheap model gets
   no third try at the same work.

Security, clinical code and anything that keeps customers' data apart stay
on `opus`, for building and for review. This wins over rule 1.

The rules take the idea of
[head-chef](https://github.com/Serion89/head-chef) (MIT) in our own words.
