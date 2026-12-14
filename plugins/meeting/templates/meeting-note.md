---
type: meeting
client: "{Client}"
status: active
stage: post-meeting
tags: [meeting]
created: "{YYYY-MM-DD, the day the note is written}"
date: "{YYYY-MM-DD, the day of the meeting}"
series: "{recurring meeting name, or leave out}"
source: "{yogurt or meetily}"
yogurt_id: "{meeting id}"
---

# {Title}, {D Month YYYY}

Transcript: [[Transcripts/{transcript file name without .md}|full transcript]] · Audio: [me]({file URL of the microphone track}), [them]({file URL of the other side's track}) (kept by Yogurt)

For Yogurt, keep `yogurt_id` and link the audio tracks that `get_audio` reported, as `file://` URLs with the path URL-encoded. Write "No audio kept" when there are none. For Meetily, replace `yogurt_id` with `meetily_id: "{id}"` and `audio_delete_by: "{YYYY-MM-DD}"`, and link its audio as `[audio.mp4](file://{URL-encoded path}) (on this Mac only, delete by {D Mon YYYY})`. Delete this paragraph.

{Start to end time with time zone, meeting tool, who hosted, who was expected but absent.}

## Shareable

Ready to paste into Teams or email. No patient or personal data, no internal observations, no speaker the transcript does not make clear.

Summary of {meeting}, {D Mon}.

### Attendees

**{Company}:** {Name}, {Name}.
**{Company}:** {Name}, {Name}.

### Summary

#### {Topic}

{Two to four sentences: what was discussed and where it landed.}

### Mood and Momentum

- **Mood:** {how the participants came across, from their own words}.
- **Where we are:** {status against the plan or milestone, and how urgent the next step is}.
- **Worries raised:** {concerns the other side raised themselves, worded neutrally; "None raised" if none}.
- **Follow-up:** {whether a follow-up is needed, what and when; "None needed" if none}.

### Decisions

- {one line per decision}

### Actions

- [ ] {Owner}: {action} ({due, if one was given})

## Record

Internal. Times in brackets are minutes into the recording.

### Decisions with Evidence

- **{Decision}.** {What settled it, with a short quote} ({mm:ss}).

### Actions with Evidence

- {Owner}: {action} ({mm:ss}). {Task id, if one was created.}

### Mood Evidence

- "{Quote behind each Mood and Momentum line}" ({mm:ss})

### Reading the Room

Internal only. {Tensions, risks to the relationship, absences that mattered, anything that should shape the next conversation but not be shared.}

### Open Questions

- {Question nobody answered} ({mm:ss})

### Observations

{What was seen on shared screens or noticed outside the discussion, for the team to triage. Not decisions from the meeting.}
