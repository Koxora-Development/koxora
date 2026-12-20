# Customise the workspace and use optional chat

These controls are part of the v0.4.0 development build. Projects continue to work offline without an AI service or a Koxora account.

## Move or recover a panel

Open **View → Workspace**, or press **Ctrl+,** (**Cmd+,** on macOS). If you hide the menu and quick access bar, use the settings button at the edge of the workspace. **Reset to default** restores positions, sizes, order and visibility on this device. It leaves projects and colour preferences unchanged.

- Drag a panel divider, or focus it and use the arrow keys. Double-click to restore its default size.
- Drag Properties, Editor and AI chat to a marked edge or reorder them in a group. Choose positions in Workspace to make the same changes with a keyboard. Narrow windows group panels to keep the canvas usable.
- Place the navigator along any edge. Move horizontal bars above or below the canvas or hide them. The page bar has individual controls for scrolling, documents, tabs, renaming and adding pages.
- Open [Editor](diagram-text.md) for a live preview. The editor keeps a draft while you change tabs. Apply or discard it before switching pages.

## Connect a provider on desktop

AI-001 through AI-005 and AI-007 through AI-011 have an initial desktop implementation. Web Studio and the offline Flatpak do not offer provider configuration. AI is initially off. Loading a project never calls a model.

1. In **Settings → AI**, select a provider. Studio remembers one profile per connection type. Only one profile is active. OpenAI and Anthropic (Claude) require provider API keys. A chat subscription may not include API access.
2. Enter the server origin for Ollama or an OpenAI-compatible service. The defaults are `http://127.0.0.1:11434` and `http://127.0.0.1:1234` respectively. Use HTTPS for a remote server. HTTP is restricted to loopback. A local address alone does not guarantee local processing. Check where the server runs the model.
3. Choose **Load models** to query the server with the current credentials. This sends no project or conversation. The list includes up to 256 valid model IDs from the response. Some models may not support chat. Choose **Custom** to enter a model ID manually, including when a server does not list its models.
4. **Test connection** submits a single fixed message to the selected model with a limit of 128 output tokens. This can incur API charges. It excludes Studio instructions, conversations, project data and diagram text. A text response confirms access for that request. It does not activate or save a profile.
5. Choose **Save and enable**. Provider keys go to the operating system credential store. If this store is unavailable, activation with a key fails. Keys for custom origins are bound to that server. Enter a fresh key after changing servers or remove the previous profile. Disabling AI retains the local profiles. Removing a profile also removes its saved key.
6. Use **AI chat** beside Properties and Editor. In the project library, use the speech bubble on the toolbar. Hover over the send arrow to review its destination. Press Enter to send or Shift+Enter for another line. Use the sliders beside the plus button to return to the AI settings.

## Control context and reasoning

- Use **+** to review recent messages, attach up to four previous exchanges or select pages and diagram text. By default, each message goes without these attachments. Profiles can include the last four exchanges automatically. Clear this option in the composer to send a question without them. The exclusion follows the draft if a request fails or you switch pages. Earlier replies may contain project details. The preview shows the exact prompt and answer strings, including structured proposals. Previous attachments are never silently reattached.
- While waiting, the chat shows elapsed time. The timer measures the request including network and queue time. It cannot determine what the model is doing.
- **Show token usage in chat** displays input and output counts reported for each request. When you enter a context window size, the percentage is the sum of those counts divided by that size. The window size is for display, independent of the maximum reply length. Reasoning tokens, when reported, are already included in the output count. Missing usage is left blank.
- **Reasoning** defaults to the model's own configuration. **Off if supported** requests `reasoning_effort: "none"` for OpenAI and compatible servers, `thinking.type: "disabled"` for Claude or `think: false` for Ollama. Support varies by model. A server may ignore or reject a setting. Studio does not retry automatically. An explicit public `reasoning_summary` on a Chat Completions message may be expanded. Private reasoning fields and internal thinking blocks are excluded.

## Review a proposal

Try “Create a project for a library. Put the loan process and book states on separate pages. Give the database schema its own document.” Check the proposed documents and pages in chat. Choose **Create and open project** to continue in the ordinary workspace with the same chat. Use the project title, document selector and page tabs as usual. A new project receives fresh local IDs. Studio saves pending work first. No workbook is created by a reply alone.

For a change to existing work, select projects, documents or individual pages and inspect the outgoing snapshot before sending. Pages and diagram text require your selection for each message. A project may still contain private information in its name or labels. Review table values, labels and any comments in attached source. Replies may be inaccurate or contain instructions copied from a document.

The chat stays open when you switch pages, documents or projects or return to the library. Your unsent message and up to 50 exchanges stay in memory for this window. Switching pages clears one-time attachment permissions and prevents a command for the previous page from running on the new one. Review the destination and content before sending. **Clear chat**, switching profiles and closing Studio each clear the conversation and the unsent message.

- **Editor** opens a proposed diagram as a draft. Review the [supported syntax](diagram-text.md) and apply it explicitly.
- **Workspace** supports page and document creation, duplication of pages, renaming, native shapes, connectors, movement, stacking, fills, labels, simple table cells, tidy layout and diagram pages. Inspect each change before accepting it. Project and document renames require the complete respective selection. Formulas and mixed text formatting are protected.
- **Approval** is separate for each affected project. Apply changes to the unchanged active workbook as one undoable edit, or create a copy of the snapshot. Other projects and project renames use new local copies. If a project changes while you wait, inspect the latest contents and repeat the request before editing it. A copy includes the whole selected project, including pages that stayed local.
- **Studio commands** are buttons bound to approved menu actions. Examples include opening the data and chart tools, choosing drawing tools, fitting the view, opening the Marketplace and reviewing export options. File and export dialogs remain interactive. The model cannot access accounts, credentials, the clipboard, arbitrary files or browser and shell commands.

## Limits and checks

The request accepts up to 16 selected projects, 64 pages and 1,000 visible shapes per page within 256 KiB of workspace data. A message allows up to 8 KiB. Source and optional history each allow up to 256 KiB. Provider limits may be lower. A new workbook proposal can contain up to 12 documents, 32 pages and 1,000 generated nodes in total. Separate edits allow at most 32 actions. Invalid operations, unknown fields, missing targets and unsupported source prevent approval of the batch.

The native client uses fixed cloud endpoints or the configured server origin, disables redirects, bounds response sizes and exposes text and bounded usage metadata to Studio. It does not execute generated code. Workspace aliases are scoped to one request. The renderer sends neither the ID lookup nor project archives, hidden layers, raw datasets or attached files.

Run the assistant and diagram source unit tests with the browser tests in `ai-chat.spec.ts` and `live-workspace.spec.ts`. Browser tests use a deterministic desktop interface fixture. Test credentials only in an isolated system credential store. Before public activation, check native behavior on each supported desktop, provider compatibility and privacy disclosures.
