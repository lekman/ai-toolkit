# Record and edit a demo video

Use this when the audience needs to see how a workflow unfolds. A still or a short sequence of slides may be enough for a single state or result. Choose whether the clip will play once with the narration or loop while the presenter explains.

## Plan and capture

- Write the single idea the viewer should take away. List the essential actions and the state each should produce. Start with enough of the interface to orient the audience. Give the payoff a clear place in the sequence and leave out steps that add no information.
- Record the approved workflow or edit it from approved captures. Prepare a clean demo environment with approved sample data. Inspect the frames for personal details, credentials, or notifications before embedding. Make the status of a prototype or reconstructed interaction clear when it affects what the audience can infer. Support claims about real behavior with evidence of that behavior.
- Decide where the clip will sit on the slide before capture. Size the viewport and text for that space. Leave enough surrounding interface to locate each action. Keep the video large enough for its role and use a static crop or caption alongside it when the audience needs to inspect a result while playback continues.

## Choreograph the action and camera

- Lead attention with a visible cursor. Have it take a purposeful path to the relevant control. Settle on the target briefly, make the click readable through the control response or a restrained cue, and show the state change in the correct order. If the pointer or cue is added in editing, align its hotspot and timing with the control and the response. Treat taps, drags, and keyboard actions according to their real behavior.
- Keep the frame steady during reading. Pan or zoom toward a detail when it would be hard to see at projection size. Ease into the new framing, keep the action and result in view, and pull back when the audience needs context for the next step. Use pointer and camera movement together to guide attention without making the viewer chase the target.
- Trim dead time and hold each important result long enough to understand it at normal speed. For a loop, return to a recognizable starting state with an unobtrusive seam. Test at least two passes. Let the workflow and narration determine the duration and whether looping helps.

## Embed and rehearse

- For GIF-like playback, prefer an embedded video when it gives better control over clarity, size, and playback. Choose a codec the target browser can decode, such as MP4 with AVC where supported. Embed the video and a useful poster in the standalone deck. Preserve their framing at presentation size.
- For a silent ambient demo, use muted inline playback. Start playback only when the slide is active and the current build reveals the demo. Pause playback when the demo leaves the current build or when the slide or tab is no longer visible. Choose a predictable restart or resume behavior. When reduced motion is enabled, playback is blocked, or decoding fails, show the still fallback in the same build as the demo. Supply captions when audio carries essential information.
- For presenter-operated playback, a documented keyboard shortcut can toggle pause and resume without any on-slide button. A deck may use `M` when it is free, while honoring browser shortcuts, editable fields, and local controls. Apply the action only to sustained playback or motion on the active slide and leave the manual build index unchanged. If viewers need to discover and operate playback themselves, put a discreet control by the media with an accessible name and a visible focus indicator.
- In the target browser, open the delivered file offline and verify the pointer, zoom, text size, loop seam, pause and resume, entering and leaving the demo's build in both directions, and static fallback.
