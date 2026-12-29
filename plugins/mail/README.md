# Mail

[ai-toolkit](../../README.md) / [Plugins](../README.md)

[Junk Triage](skills/junk/SKILL.md) is available as
`/mail:junk`. It reviews Microsoft 365 Junk Email, moves wanted messages to
the Inbox and moves rejected messages to Deleted Items after marking them
as read. It also marks **all unread messages in Archive and Deleted Items**
as read, including messages unrelated to this run.

## Approval

- **Interactive runs:** Review the proposed table before any mailbox change.
  Approval includes the read sweep. There is no second prompt for it.
  The skill can attempt to unsubscribe from legitimate brands before deletion.
  Changes to personal rules need separate approval.
- **Unattended runs:** Scheduled runs and Commander admin handoffs use the
  unattended rules. They perform the moves and read sweep without a prompt.
  They skip unsubscribe requests and suggest rules instead of applying them.

The helper needs Python 3.8 or later and Microsoft Graph `Mail.ReadWrite`.
See [Junk Triage](skills/junk/SKILL.md) for setup and optional personal rules.
