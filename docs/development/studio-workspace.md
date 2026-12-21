# Customise the workspace and use optional chat

These controls are part of the v0.4.0 development build. Projects continue to work offline without an AI service or a Koxora account.

## Move or recover a panel

Use **View → Inspector** to toggle the panel and return to the selected tab. Properties and Editor share this control even if you dock them separately. The AI chat tab and its placement setting appear only when AI is enabled.

Open **View → Workspace**, or press **Ctrl+,** (**Cmd+,** on macOS). If you hide the menu and quick access bar, use the settings button at the edge of the workspace. **Reset to default** restores positions, sizes, order and visibility on this device. It leaves projects and colour preferences unchanged.

- Drag a panel divider, or focus it and use the arrow keys. Double-click to restore its default size.
- Drag Properties, Editor and AI chat to a marked edge or reorder them in a group. Choose positions in Workspace to make the same changes with a keyboard. Narrow windows group panels to keep the canvas usable.
- Place the navigator along any edge. Move horizontal bars above or below the canvas or hide them. The page bar has individual controls for scrolling, documents, tabs, renaming and adding pages.
- In [Editor](diagram-text.md#edit-live), choose **Koxora · Live** to edit the active page from either the canvas or its JSON. Valid changes update both views and use the project's normal history and autosave. For Mermaid, DOT or Markdown, review the preview and apply or discard the draft before switching pages.

## Connect a provider on desktop

AI-001 through AI-005 and AI-007 through AI-011 have an initial desktop implementation. Web Studio and the offline Flatpak do not offer provider configuration. AI is initially off. Loading a project never calls a model.

1. In **Settings → AI**, select a provider. Studio remembers one profile per connection type. Each profile can enable up to 256 models. One model is active at a time. OpenAI and Anthropic (Claude) require provider API keys. A chat subscription may not include API access.
2. Enter the server address for Ollama or the API base URL for an OpenAI-compatible service. For OpenRouter choose **OpenAI compatible**, enter `https://openrouter.ai/api/v1` and then enter your API key. Omit `/models` and `/chat/completions`. Studio adds the appropriate path to the base URL. A host without a path defaults to `/v1` for compatible servers and `/api/v1` for OpenRouter. Ollama expects only a host and optional port, such as `http://127.0.0.1:11434`. Use HTTPS for a remote server. HTTP is restricted to loopback. A local address alone does not guarantee local processing. Check where the server runs the model.
3. Choose **Load models** to query the server with the current credentials. This sends no project or conversation. The list includes up to 2,048 valid model IDs from the response. A public list can load even with an invalid key. Select a model and test the connection to check access. Some models may not support chat. Choose **Custom** to enter a model ID manually, including when a server does not list its models.
4. Expand **Models in chat**. Select individual models or filter the list and choose **Select all**. The selected model is always included. Choose another primary model before removing it. Add custom IDs one per line using **Add model IDs**. To select a family from a loaded list, open **Regular expressions** and enter patterns such as `^qwen` and `^llama` on separate lines. Choose **Add matches**. Studio runs up to 16 patterns of 256 UTF-8 bytes each locally using Rust regex. Only the matching IDs are added. Future model names require a new selection.
5. **Test connection** submits a single fixed message to the selected model with a limit of 128 output tokens. This can incur API charges. It excludes Studio instructions, conversations, project data and diagram text. A text response confirms access for that request. It does not activate or save a profile.
6. Choose **Save and enable**. Provider keys go to the operating system credential store. If this store is unavailable, activation with a key fails. Keys for custom servers are bound to the configured address, including the base path. Enter a fresh key after changing the address or remove the previous profile. Disabling AI retains the local profiles. Removing a profile also removes its saved key.
7. Use **AI chat** beside Properties and Editor. In the project library, use the speech bubble on the toolbar. Hover over the send arrow to review its destination. Press Enter to send or Shift+Enter for another line. Use the sliders beside the paperclip to return to the AI settings.

**Reply timeout in minutes** applies per provider. Existing profiles default to 10 minutes. Choose a whole number from 1 to 60. Studio allows 20 seconds to connect, 30 seconds in total for model discovery and two minutes in total for a connection test. The provider may enforce a shorter deadline. Studio does not resubmit a timed-out request.

The send arrow becomes a square while Studio waits. Choose **Stop request** to close the connection and return to your draft. Studio discards late replies, excludes the stopped exchange from history and clears the attachments. Select one-time attachments again before retrying. A session grant stays active until revoked. In Settings, **Load models** and **Test connection** also become **Stop request** while active. Stopping cannot recall data already received by the provider or guarantee that processing and charges stop there. A system credential prompt may stay open, but Studio discards its result after cancellation.

When several models are enabled, use **Chat model** beside the send button. This saves the selection without contacting a provider. Models from the same provider share the conversation. Changing provider switches to a separate draft and conversation in this window. Select the previous provider to return. Attachments require fresh permission after a model change.

## Send files with one message

Choose the paperclip in the composer to attach up to four files. The combined limit is 4 MiB including at most 256 KiB of text. Use **+** for project pages, diagram text and history. You can use both controls for one message.

- Select UTF-8 text files with the extensions `.txt`, `.md`, `.markdown`, `.csv`, `.tsv`, `.json`, `.jsonl`, `.mmd`, `.mermaid`, `.dot`, `.gv`, `.sql`, `.yaml`, `.yml`, `.xml` or `.log`. Select a filename to preview its text. A leading UTF-8 byte order mark is removed.
- Models that accept images can receive PNG, JPEG or WebP. PDF attachments require a supporting OpenAI or Anthropic model. The provider can reject an unsupported input. Studio checks the file extension, size and signature of a binary file. It does not render PDFs or execute attachment contents.
- Check the provider and destination on the send arrow. Remove individual files using **×**. Sending transmits filenames, text and original binary contents including metadata directly to the configured endpoint. Do not send secrets. Check the provider's handling and retention policy before sharing data.
- The model cannot browse local files. Selecting a file makes no network request. Studio clears selected files on a model change, when clearing chat and when sending. The sent message shows each filename and a file type icon for this session. These labels and the original files are excluded from subsequent requests. Replies can quote their contents. Review earlier exchanges before including them.
- Automatic history accounts for text attachments. With images or PDFs, it omits earlier exchanges because the provider's token cost is unknown. A fixed limit still permits history when you enable it.

### If a request fails

Studio keeps the draft. Reattach files or one-time page selections explicitly before retrying. In automatic mode, after a failed request with attachments, review and re-enable history using **+**. A retry must not silently include additional exchanges when the attachments are gone.

When a project should grow beyond one diagram, attach the target pages and ask for an overview and separate detail pages. Studio can review project actions directly in chat. Opening **Koxora · Live** leaves your sharing permissions unchanged. A shared page includes the visible results of valid edits. To share a pending Mermaid, DOT or Markdown draft, select the diagram text explicitly.

Studio distinguishes connection failures, timeouts, refusals, empty replies and an explicit token cutoff. Visible text in an invalid or shortened reply stays in the chat. A truncated reply is excluded from outgoing history and cannot be applied. For large changes, try one document at a time or adjust the reply budget. Only visible text blocks are joined into the answer. Check that the selected server is running and confirm its origin and model ID. Studio shows the HTTP error status and a short filtered message from a recognized provider field when available. Authentication failures omit the provider text. Diagnostics stay outside conversation history. The provider controls the wording and may quote submitted information. Review the message before sharing a screenshot.

## Control context and reasoning

- Set **Maximum exchanges** to a number from 1 to 50. Existing profiles start at four. Choose **Fixed limit** or **Fit to context**. Both keep the most recent complete question and answer pairs in order and respect the 256 KiB history limit.
- To fit exchanges automatically, Studio uses the context window reported by the model list or the value you enter for the selected model. Choose a different model to set its own value. Reloading the model list refreshes reported sizes and keeps fields you set or cleared manually. Missing capacity means no history in automatic mode. A conservative estimate reserves the maximum reply length, 3,072 tokens for system instructions and framing, the UTF-8 byte length of the current request including attachments, and 32 tokens plus the UTF-8 byte length per exchange. The actual tokenizer may differ. The setting does not change the provider’s configured capacity.
- Use **+** to preview eligible exchanges and select the history, pages or diagram text to attach. Sharing is off by default. **Include recent exchanges by default** opts the profile into sharing eligible exchanges. Clear this option in the composer to send a question without them. The exclusion follows the draft if a request fails or you switch pages. Earlier replies may contain project details. The preview shows the exact prompt and answer strings, including structured proposals. Previous attachments are never silently reattached.
- While waiting, the chat shows elapsed time. The timer measures the request including network and queue time. It cannot determine what the model is doing.
- **Show token usage in chat** displays input and output counts reported for each request. When you enter a context window size, the percentage is the sum of those counts divided by that size. This percentage describes the completed request using its original model window. It is independent of the estimate used to fit history. Reasoning tokens, when reported, are already included in the output count. Missing usage is left blank.
- **Reasoning** defaults to the model's own configuration. **Off if supported** requests `reasoning_effort: "none"` for OpenAI and compatible servers, `thinking.type: "disabled"` for Claude or `think: false` for Ollama. Support varies by model. A server may ignore or reject a setting. Studio does not retry automatically. An explicit public `reasoning_summary` on a Chat Completions message may be expanded. Private reasoning fields and internal thinking blocks are excluded.

## Grant access for follow-up requests

Open **+ → Project access**. **Ask each time** is the default. To reuse a selection, choose the current project, selected projects or all local projects. Review the names and destination before choosing **Grant access**. Each new message, including a retry, sends the visible content of all pages in the approved projects, including pages added later. Check the snapshot under **+**. The project list is fixed when you grant access. Newly imported projects are excluded. If the selection exceeds the limits below, revoke access and choose fewer projects.

For a trusted model and trusted inputs, this lets Studio apply a complete, validated edit directly to the unchanged active project as one undoable step. Model output can still be wrong. Check the result and use **Undo** to revert it. Keep the default for untrusted files or projects. Other projects and project renames require confirmation to save separate copies. New projects, files, Studio commands and proposed Mermaid, DOT or Markdown drafts still require explicit actions.

Use the visible access button above the composer to revoke access and stop any pending request. Switching models, clearing the chat, changing the storage location or closing Studio ends access. Access to just the current project also ends when leaving it. A grant never includes credentials or accounts. Revoking it cannot recall data already sent. Prior answers can still quote project content, so review shared history or clear the chat.

## Review a proposal

Try “Create a project for a library. Put the loan process and book states on separate pages. Give the database schema its own document.” Check the proposed documents and pages in chat. Choose **Create and open project** to continue in the ordinary workspace with the same chat. Use the project title, document selector and page tabs as usual. A new project receives fresh local IDs. Studio saves pending work first. No workbook is created by a reply alone.

For a change to existing work, select projects, documents or individual pages and inspect the outgoing snapshot before sending. By default, pages and diagram text require your selection for each message. A project may still contain private information in its name or labels. Review table values, labels and any comments in attached source. Replies may be inaccurate or contain instructions copied from a document.

The chat stays open when you switch pages, documents or projects or return to the library. Your unsent message and up to 50 exchanges stay in memory for this window. Switching pages clears one-time attachment permissions and prevents a command for the previous page from running on the new one. A short local ID distinguishes duplicate names in the selection and approval views. Studio omits those IDs from requests. Review the destination and content before sending. **Clear chat** clears the current conversation and draft. Saving, disabling or removing a profile or closing Studio clears all session conversations and drafts.

- **Editor** opens a proposed diagram as a draft. Review the [supported syntax](diagram-text.md) and apply it explicitly.
- **Workspace** supports page and document creation, duplication of pages, renaming, native shapes, connectors, movement, stacking, fills, labels, simple table cells, tidy layout and diagram pages. Inspect each change before accepting it. Project and document renames require the complete respective selection. Formulas and mixed text formatting are protected.
- **Approval** defaults to a separate decision for each affected project. Apply changes to the unchanged active workbook as one undoable edit, or create a copy of the snapshot. Other projects and project renames use new local copies. If a project changes while you wait, inspect the latest contents and repeat the request before editing it. A copy includes the whole selected project, including pages that stayed local.
- **Studio commands** are buttons bound to approved menu actions. Examples include opening the data and chart tools, choosing drawing tools, fitting the view, opening the Marketplace and reviewing export options. File and export dialogs remain interactive. The model cannot access accounts, credentials, the clipboard, arbitrary files or browser and shell commands.

## Limits and checks

The request accepts up to 16 selected projects, 64 pages and 1,000 visible shapes per page within 256 KiB of workspace data. A message allows up to 8 KiB. Source and optional history each allow up to 256 KiB. Provider limits may be lower. A new workbook proposal can contain up to 12 documents, 32 pages and 1,000 generated nodes in total. Separate edits allow at most 32 actions. Invalid operations, unknown fields, missing targets and unsupported source prevent approval of the batch.

The native client uses fixed cloud endpoints or the configured base URL, disables redirects, bounds response sizes and exposes text and bounded usage metadata to Studio. It does not execute generated code. Workspace aliases are scoped to one request. The project snapshot excludes the ID lookup, project archives, hidden layers, raw datasets and embedded files. External files selected with the paperclip travel separately within the same request.

Run the assistant and diagram source unit tests with the browser tests in `ai-chat.spec.ts` and `live-workspace.spec.ts`. Browser tests use a deterministic desktop interface fixture. Test credentials only in an isolated system credential store. Before public activation, check native behavior on each supported desktop, provider compatibility and privacy disclosures.
