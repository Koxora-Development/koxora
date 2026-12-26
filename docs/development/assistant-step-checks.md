# Desktop assistant step checks

See [step planning and recovery](studio-workspace.md#plan-a-longer-task-on-desktop) for the controls. These checks cover #145. The provider fixtures in `tests/browser/ai-chat.spec.ts` run against the Studio UI in Chromium with local desktop command doubles. They use synthetic content. No account or real provider is involved.

## Reproduce the comparison

Run `KOXORA_CAPTURE=1 pnpm exec playwright test ai-chat.spec.ts --project chromium --workers 2 --retries 0` on Linux. Filter with `-g 'vocational school|two-building follow-up'` for the two scenarios. The fixture prints only aggregate token counts and first-delta times. It schedules a first event after 12 ms and a final reply after another 4 ms. Timing starts at fixture dispatch and ends after delivery of that first event. A planner receives its complete checklist only at the end. Wall time varies with browser scheduling.

| Scenario                         | Provider calls | First event per call (ms), one run | Reported input / output tokens | Verified outcome                                                                                                                                                                                                |
| -------------------------------- | -------------: | ---------------------------------- | -----------------------------: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Vocational school                |              5 | 16.1, 17.5, 20.8, 17.4, 13.0       |                    2,000 / 560 | Planning sent no project data. One router persisted across a malformed XML reply. A duplicate correction was blocked locally. A corrected label and a switch completed the three steps without a second router. |
| Two buildings, three floors each |              3 | 12.5, 12.1, 12.2                   |                    1,200 / 336 | The explicit list needed no planning call. Six switches remained in scope. Each floor received one access point. A quoted example of an unchanged label paused the run before the last instruction.             |

Each simulated response reports 400 input and 112 output tokens, including 20 reasoning tokens. These totals count requests, including the failed one. They cannot establish real costs, model accuracy or provider speed. Both specific follow-ups reached the intended targets. The scenes use one active page each. Separate grant tests exercise named pages, two projects, repair and deletion review. A longer multi-page run and authorized live OpenRouter and Ollama comparisons remain open.

## Failure and privacy checks

- Interrupt a four-file save after three replacements. Reopen the repository and recover all matching files. Then repeat with a manual intervening revision and verify that it survives. The receipt contains fingerprints and local identifiers. It cannot reconstruct an overwritten version.
- Stop before an eligibility check finishes, during an outstanding provider request and during the first native write. Verify request counts, late-event isolation, rollback and the absence of implicit retries. Check conflicting revisions before a resumed step.
- Exercise empty events, usage-only frames, native tool progress, malformed and truncated replies, timeouts and context exhaustion through the desktop Rust tests. A provider heartbeat is ignored. The internal empty progress signal for a tool call still starts the first-output timer.

## Local retention options

Chat drafts and steps stay in memory. Persisting them by default could save pasted secrets, project details or instructions supplied by an untrusted file. The recovery mechanism has no need for this text.

| Option evaluated           | Safeguards needed before enabling it                                                                                                                                                                     |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Opt-in saved conversations | Partition by provider and origin, cap size and age, support per-thread deletion and clearing all history. Keep file bytes and secrets out. Separate local retention from permission to send an exchange. |
| Named prompts              | Save only deliberately selected text after a preview. Support edit, removal and a local-only collection. Insert into the composer without sending or granting access.                                    |
| Custom instructions        | Scope to provider and origin. Show the effective text and token budget before a request. Allow disabling or erasing it. Never let text change permissions, repair policy or tool validation.             |

None of these persistent text stores is enabled by this change. Keys remain in the operating system credential store. Recovery is local and can be used after disabling the assistant.
