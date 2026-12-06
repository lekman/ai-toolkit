# HTML engineering and delivery

Use this when implementing or debugging the deck engine, preparing an offline handoff, or choosing an exception to the defaults. The conventions below are design choices built on standard browser behavior.

## Keep the navigation model separate from the URL

Maintain the current physical slide and the count of applied manual builds. Make rendering a function of both, including on reverse and on direct entry. The [W3C key values](https://www.w3.org/TR/uievents-key/#keys-navigation) define what the browser reports. Presentation hardware can emit different keys. For example, [a Targus remote](https://cdn.targus.com/web/us/downloads/paum30_ug.pdf#page=3) maps to Page Up and Page Down in presentation mode. [PowerPoint](https://support.microsoft.com/en-us/accessibility/powerpoint/use-keyboard-shortcuts-to-deliver-powerpoint-presentations) treats these keys as animation-aware navigation, alongside arrows and Space. [Reveal.js fragments](https://revealjs.com/fragments/) illustrate the distinction between a content reveal and changing slides.

For a two-build slide with slides on either side, test the same forward sequence for mouse, keyboard, and clicker inputs. Exercise the reverse sequence with the back keys or clicker:

```text
Forward:  #2 → #2.1 → #2.2 → #3
Backward: #3 → #2.2 → #2.1 → #2
```

Slide 2 remains the same slide throughout its builds. Render the content assigned to the current slide and build. Keep future content hidden from view, keyboard interaction, and assistive technology. An animation may sequence elements released by the same advance. Keep the build index under presenter control. Restore the requested content immediately when reversing, reloading, or opening a direct link. Returning from the next slide restores the previous slide's final build.

| Address scheme | Useful when | Trade-off |
| --- | --- | --- |
| No hash | A host embeds the deck or every fresh load should start at the cover | The URL cannot resume or identify a slide |
| `#12` only | People need slide references and intermediate state is unimportant | A link returns to entry, so the reviewer must describe the build separately |
| `#12` and `#12.2` | Reviewers and presenters need to reopen an exact build | The engine must restore deterministic state, and ordinals are sensitive to reordering |

Use `#12` and `#12.2` for new decks by default. Store and parse the two integers separately so `#12.10` stays distinct from `#12.1`. Fall back to the cover for a missing or invalid address in a new deck. Preserve any different fallback already in use when making an unrelated edit. Use a descriptive stable ID as an alternate address only if long-lived links across reordering are important. Keep a single navigation operation whichever scheme is used.

The [HTML History API](https://html.spec.whatwg.org/multipage/nav-history-apis.html#the-history-interface) distinguishes replacing the current history entry from pushing a new one. Replace only the fragment and render the requested state independently of whether the update succeeds. Read the fragment before first meaningful paint and handle intentional hash changes. Updating history with `replaceState` does not dispatch a new `hashchange`. Browser Back should behave normally and is not the way to undo a reveal. Test the final behavior under `file://`. The [URL rewrite rules](https://html.spec.whatwg.org/multipage/nav-history-apis.html#can-have-its-url-rewritten) allow updating a fragment on the same file URL. A sandboxed attachment viewer may still restrict history or keyboard focus.

## Advance with a mouse

Enable left-click advance by default for new decks. Handle a completed primary mouse click on the presentation surface and call the shared advance operation once. Preserve any explicit preference or existing input contract when making an unrelated edit.

- Give links, controls, editable fields, image inspection, open overlays, and text selection priority. A click on any of these belongs to the interaction already in progress. Preserve modified clicks, secondary and middle buttons, and native context menus.
- Route the mouse action through `click` so a held press does not auto-repeat. Use one path per physical input. Exclude keyboard-generated click events from mouse handling, and keep touch gestures or remote aliases scoped to the input they handle.
- Test clicks on the deck. Verify a single click consumes one build, the next click advances from the last build to the next slide, and clicking at the end of the deck leaves the last state in place. Verify links, selection, and overlays with their actual click targets.

## Qualify the actual clicker

- **Keyboard output differs by mode.** The [Targus PAUM30 manual](https://cdn.targus.com/web/us/downloads/paum30_ug.pdf#page=6) documents Page Up and Page Down in PowerPoint mode and mouse buttons in mouse mode. [The Satechi R2 manual](https://support.satechi.com/hc/en-us/articles/53357895713179-User-Manual-R2-Bluetooth-Multimedia-Remote-Control-ST-BTMR2M) lists arrows and Enter in presentation mode and playback or volume actions on those buttons in multimedia mode. The [Logitech Spotlight 2 Action button](https://support.logi.com/hc/en-nz/articles/39294403271831-How-to-customize-and-control-the-Spotlight-2-Action-button) supports custom shortcuts or action sequences. Enter and Backspace are useful compatibility aliases from [PowerPoint’s published shortcuts](https://support.microsoft.com/en-us/accessibility/powerpoint/use-keyboard-shortcuts-to-deliver-powerpoint-presentations). These software shortcuts do not establish a specific device’s mapping.
- **Handle what the page receives.** Use an explicit forward/back whitelist based on `KeyboardEvent.key`. Give local controls first use of their own keys, including Enter and Space on a focused button. Preserve composing input, modifiers, focus traversal, escape behavior, and the browser's handling of media keys and scrolling. Left-click advance follows [the presentation-surface rules](#advance-with-a-mouse). Some remote inputs are consumed before the page receives them. [W3C UI Events](https://www.w3.org/TR/uievents/#events-keyboardevents) · [Chrome keyboard capture limits](https://developer.chrome.com/docs/capabilities/web-apis/keyboard-lock)
- **Rehearse, then diagnose only if needed.** Open the final file directly in the event browser, focus the deck, and test the actual remote in the intended USB or Bluetooth mode and app profile. Tap next and back through consecutive builds and a slide boundary. Hold a button to test repeat handling, and retest after closing an interactive overlay. For an unexpected mapping, temporarily observe `keydown` and `keyup` (`key`, `code`, modifiers, and `repeat`) and pointer events in a local browser test. Keep diagnostics out of the deliverable. If there is no usable navigation event or a press emits a sequence, switch to presentation mode or remap the device to one supported key per direction where possible. Add a scoped alias only for a confirmed output. Hardware validation is specific to that device, mode, browser, and operating system.

## Fit the stage to the display

Start with a reference size such as 1440 × 810. An adaptive stage can keep the reference height in logical pixels, apply one uniform scale, and allocate more logical width when the viewport permits it.

```js
const scale = Math.min(viewportWidth / designWidth, viewportHeight / designHeight);
const logicalWidth = Math.max(designWidth, viewportWidth / scale);
```

Center the scaled scene vertically. For the 1440 × 810 reference, a 1024 × 768 projector gets a 1024 × 576 scene and 96-pixel top and bottom margins. A 1908 × 910 viewport gets a 1908 × 910 scene by adding about 258 logical pixels of width. Let grids or bespoke wide layouts put this width to work. Use a single content gutter on each side and avoid stacking a global max-width with inner gutters. Keep prose at a readable measure, and bound charts and media by the available height as well as width. Preserve their aspect ratio. [CSS `object-fit: contain`](https://www.w3.org/TR/css-images-3/#the-object-fit)

Compare windowed and fullscreen browser layouts on the same display. A reduction in viewport height can increase the logical width in a height-scaled deck. A headline may lose a line, causing the main evidence to rise and leaving more room underneath. Compare the actual content bounds and wrapping in both states. Bound individual text measures, and give key regions vertical alignment or anchoring where relevant. Keep intentional outer margins and reserved build space while correcting gaps introduced by incidental reflow.

Keep the ordinal and any enabled 2 CSS px progress line in an unscaled layer anchored to the viewport. In wide layouts, check that the content reaches its intended outer margins and that any remaining space serves the composition. For artwork designed for a fixed frame, use uniform scaling and a matching surround. Verify the intended projector aspect mode when the equipment is available. [Reveal.js presentation sizing](https://revealjs.com/presentation-size/) · [Epson aspect modes](https://files.support.epson.com/docid/cpd6/cpd65465/EN2/Basic_Use/Reference/aspect_ratios_available_screen_type.html)

## Choose a delivery mode

| Delivery | Benefit | Cost |
| --- | --- | --- |
| Self-contained HTML | One handoff, reliable version pairing, no network at the event | Larger file, slower editing and startup if heavy, media cannot be cached or replaced separately |
| HTML plus relative assets in a ZIP | Easier media maintenance and separate files | Recipient must extract the archive and retain the structure. Features built with local fetch or module imports may need a server |
| Hosted deck | Shareable URL, separated assets and caching, easier live updates | Depends on network, access permissions, hosting, and keeping the shown version consistent |

Prefer the standalone file for event handoff. [RFC 4648 §4](https://www.rfc-editor.org/rfc/rfc4648#section-4) encodes three input bytes as four Base64 characters; the raw inline payload is about one third larger before any transfer compression. Use [data URLs](https://developer.mozilla.org/en-US/docs/Web/URI/Reference/Schemes/data) for binary media and raw inline SVG where it stays compact. Reuse shared assets without duplicating their encoded payloads. Constrain footage to the part that makes the point. Include offline fonts only if licensing and the intended handoff allow it.

Check CSS backgrounds, media posters and sources, icons and fonts as well as obvious images. Do not rely on local-file `fetch()` or runtime imports to retrieve the rest of the deck. Browser local-file origin behavior can vary and may treat neighboring files as separate origins. See [the HTML origin model](https://html.spec.whatwg.org/multipage/browsers.html#concept-origin) and [browser guidance on file origins](https://developer.mozilla.org/en-US/docs/Web/Security/Same-origin_policy#file_origins). Test with the actual delivered file under its own name and a clean browser session with external requests blocked.

## Keep an existing HTML deck editable

For an exact local edit, use the helper only after reading the real deck and identifying the requested change. Capture its digest before planning substitutions:

```sh
python3 scripts/patch_html.py path/to/deck.html
python3 scripts/patch_html.py path/to/deck.html --expect-sha256 DIGEST --from-json path/to/changes.json --dry-run
python3 scripts/patch_html.py path/to/deck.html --expect-sha256 DIGEST --from-json path/to/changes.json
```

Use the script path from the skill directory if working elsewhere. The JSON array contains objects with `old` and `new` strings. Anchor each substitution with enough local markup to match once in the baseline. Use an empty `new` for a deletion. Exclude unrelated content and embedded media from the matching range. Review the resulting diff. For more structural changes, use a current-context patch and independently verify untouched regions.

## Check the scene behavior on the final artifact

Run the full checks for a new deck or a deck-wide change. For a localized edit, use the checks relevant to the affected slide and behavior alongside the required diff review.

- Open a copy of the deliverable from disk in an otherwise empty folder with networking disabled. Review each slide at presentation size and check essential text at the smallest expected projected size. Compare browser chrome and fullscreen on the same display. Check the intended viewport, 16:9, a wide viewport, 4:3, and 5:4 for clipping, hierarchy, bottom spacing, viewport-anchored numbering, and correct progress bar behavior if enabled. Report when viewport emulation substitutes for an actual display.
- Check the entry state, every intermediate build, and the final state. Confirm what is visible and what is still hidden. Test direct entry at an intermediate build. With [reduced motion](https://www.w3.org/TR/mediaqueries-5/#prefers-reduced-motion) enabled, show the same content for each build in a settled state.
- Compare left click and the forward keys through manual builds and a slide boundary. Test reverse navigation, exclusions for local interactions, held-key repeats, direct links, malformed addresses, reload, and resize. Try the event remote when available. For shared elements or temporary visual bridges, test rapid advance and reverse before the transition settles. Check that outgoing layers leave interaction, focus, and playback when they exit.
- Check media, overlays, and readable still states with reduced motion enabled. If an image enlarges in a dialog, follow [WAI-ARIA dialog focus guidance](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/). Verify that the pause action for sustained movement is unobtrusive, works with the keyboard, and leaves the current build intact. See [WCAG pause, stop, hide guidance](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html).
