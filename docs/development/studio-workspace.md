# Customise the workspace and use optional chat

Step planning and multi-project recovery are in development for v0.5.0. Projects continue to work offline without an AI service or a Koxora account.

## Move or recover a panel

Choose **View → Navigation** or use **Navigation** on the quick access toolbar to show or hide the sidebar. It contains **Local projects**, **Marketplace** and the **Project navigator** tree. In expanded canvas mode, the **Navigation** button opens the tree in a dialog.

Use **View → Inspector** to toggle the panel and return to the selected tab. Properties and Editor share this control even if you dock them separately. The AI chat tab and its placement setting appear only when AI is enabled.

**View** lists panels enabled in **Workspace**. **View → Toolbars** temporarily toggles the window title, quick access, page title, diagram tools, zoom and grid controls and page bar in this window. Reopening a bar restores its configured position. A bar set to **Hidden** in Workspace is omitted from this menu. Zoom commands remain available independently of the zoom bar. Resetting the workspace clears temporary choices. Explicitly opening a hidden object list from Quick access restores it at the top.

Open **View → Workspace**, or press **Ctrl+,** (**Cmd+,** on macOS). If you hide the menu and quick access bar, use the settings button at the edge of the workspace. **Reset to default** restores positions, sizes, order and visibility on this device. It leaves projects and colour preferences unchanged.

- Drag a panel divider, or focus it and use the arrow keys. Double-click to restore its default size.
- Drag Properties, Editor and AI chat to a marked edge or reorder them in a group. Choose positions in Workspace to make the same changes with a keyboard. Narrow windows group panels to keep the canvas usable.
- In **Workspace → Navigation**, choose an edge for the sidebar or hide it. Move horizontal bars above or below the canvas or hide them. The page bar has individual controls for scrolling, documents, tabs, renaming and adding pages.
- In [Editor](diagram-text.md#edit-live), choose **JSON** to edit the active page from either the canvas or its JSON. Valid changes update both views and use the project's normal history and autosave. Mermaid, DOT and Markdown also synchronize compatible changes. Review imported files and chat suggestions before applying them. Correct or discard pending changes before switching pages.

## Connect a provider on desktop

AI-001 through AI-005 and AI-007 through AI-011 have an initial desktop implementation. Web Studio and the offline Flatpak do not offer provider configuration. AI is initially off. Loading a project never calls a model.

1. In **Settings → AI**, select a provider. Studio remembers one profile per connection type. Each profile can enable up to 256 models. One model is active at a time. OpenAI and Anthropic (Claude) require provider API keys. A chat subscription may not include API access.
2. Enter the server address for Ollama or the API base URL for an OpenAI-compatible service. For OpenRouter choose **OpenAI compatible**, enter `https://openrouter.ai/api/v1` and then enter your API key. Omit `/models` and `/chat/completions`. Studio adds the appropriate path to the base URL. A host without a path defaults to `/v1` for compatible servers and `/api/v1` for OpenRouter. Ollama expects only a host and optional port, such as `http://127.0.0.1:11434`. Use HTTPS for a remote server. HTTP is restricted to loopback. A local address alone does not guarantee local processing. Check where the server runs the model.
3. Choose **Load models** to query the server with the current credentials. This sends no project or conversation. The list includes up to 2,048 valid model IDs from the response. A public list can load even with an invalid key. Select a model and test the connection to check access. Some models may not support chat. Choose **Custom** to enter a model ID manually, including when a server does not list its models.
4. Open the **Models in chat** tab. Select individual models or filter the list and choose **Select all**. The selected model is always included. Choose another primary model before removing it. Add custom IDs one per line using **Add model IDs**. To select a family from a loaded list, open **Regular expressions** and enter patterns such as `^qwen` and `^llama` on separate lines. Choose **Add matches**. Studio runs up to 16 patterns of 256 UTF-8 bytes each locally using Rust regex. Only the matching IDs are added. Future model names require a new selection.
5. **Test connection** submits a single fixed message to the selected model with a limit of 128 output tokens. This can incur API charges. It excludes Studio instructions, conversations, project data and diagram text. A text response confirms access for that request. It does not activate or save a profile.
6. Choose **Save and enable**. Provider keys go to the operating system credential store. If this store is unavailable, activation with a key fails. Keys for custom servers are bound to the configured address, including the base path. Enter a fresh key after changing the address or remove the previous profile. Disabling AI retains the local profiles. Removing a profile also removes its saved key.
7. Use **AI chat** beside Properties and Editor. The speech bubble on the toolbar opens chat in the project library or reveals the chat tab in an open project. Enabling AI keeps a hidden tab hidden until you explicitly open it. Testing the connection alone leaves AI off. Choose **Settings → Workspace → AI chat** to move the tab. Hover over the send arrow to review its destination. Press Enter to send or Shift+Enter for another line. Use the sliders beside the paperclip to return to the AI settings.

Switch between **Replies and history**, **Models in chat** and **Privacy** without losing your edits. With the tab bar focused, use Left and Right to switch or Home and End to jump to the first and last tab. The selected provider, model and test controls stay visible.

**Reply timeout (min)** under **Replies and history** applies per provider. Existing profiles default to 10 minutes. Choose a whole number from 1 to 60. Studio allows 20 seconds to connect, 30 seconds in total for model discovery and two minutes for the test message. An Ollama test can take up to five additional seconds to look up model details. The provider may enforce a shorter deadline. Studio does not resubmit a timed-out request.

The send arrow becomes a square while Studio waits. Choose **Stop request** to close the connection and return to your draft. Studio discards late replies, excludes the stopped exchange from history and clears the attachments. Select one-time attachments again before retrying. A session grant stays active until revoked. In Settings, **Load models** and **Test connection** also become **Stop request** while active. Stopping cannot recall data already received by the provider or guarantee that processing and charges stop there. A system credential prompt may stay open, but Studio discards its result after cancellation.

When several models are enabled, use **Chat model** beside the send button. This saves the selection without contacting a provider. Models from the same provider share the conversation. Changing provider switches to a separate draft and conversation in this window. Select the previous provider to return. Attachments require fresh permission after a model change.

## Model features and live replies

Use **Load models**, select the models you want in chat, then **Save and enable** to refresh an existing connection. Studio remembers the supported features that the server reports for each selected model. It discards unrelated catalog fields. For Ollama, **Test connection** also asks the same server for the tested model’s capabilities via `/api/show` after a successful test. Older servers may omit this information. A chat message never triggers an extra model lookup.

- **Streaming** displays ordinary text as it arrives over server-sent events or Ollama’s newline-delimited JSON. A model that reports no streaming support uses a single reply. Studio also accepts a normal JSON response to a stream request.
- **Native tool calls** let a model propose edits through a single `koxora` function with an ordered `actions` list. Studio can request this from OpenAI, Claude and OpenRouter’s `openrouter/free` router by default. For other compatible models and Ollama, the server must advertise tool support. An explicit negative takes precedence. Text JSON and [XML-style calls](#text-tool-calls) remain available. Neither the provider nor a tool name grants additional permissions.
- **Image input** and **Reasoning** depend on the selected model. Studio blocks image attachments when the catalog explicitly rules them out and skips unsupported reasoning controls. Unknown capabilities are left to the provider.

A tool request switches the status to **Receiving reply**. Studio keeps arguments out of the preview and waits for a complete message before validating the entire batch. Partial data never runs a command. Stopping a reply discards the preview. If the connection breaks or the stream format is invalid, visible text may remain for reading. It stays outside project data and shared history.

OpenRouter can send token counts in a separate event after a reply finishes. Studio accepts an empty choice list or a placeholder with no new content and no conflicting finish reason. The token count cannot complete a tool call. Studio still requires the stream terminator before applying changes.

When the response reports a different model ID, Studio shows it below the answer. This helps identify the model used by a router. **First output** measures time from sending to the first streamed text or tool event received by Studio. **Total time** includes connection, queue and generation time. The provider may buffer data. A long wait before the first event does not identify the cause. The timer ignores keep-alive comments and internal reasoning fields. No automatic retry is sent.

## Send files with one message

Choose the paperclip in the composer to attach up to four files. The combined limit is 4 MiB including at most 256 KiB of text. Use **+** for project pages, diagram text and history. You can use both controls for one message.

- Select UTF-8 text files with the extensions `.txt`, `.md`, `.markdown`, `.csv`, `.tsv`, `.json`, `.jsonl`, `.mmd`, `.mermaid`, `.dot`, `.gv`, `.sql`, `.yaml`, `.yml`, `.xml` or `.log`. Select a filename to preview its text. A leading UTF-8 byte order mark is removed.
- Models that accept images can receive PNG, JPEG or WebP. PDF attachments require a supporting OpenAI or Anthropic model. The provider can reject an unsupported input. Studio checks the file extension, size and signature of a binary file. It does not render PDFs or execute attachment contents.
- Check the provider and destination on the send arrow. Remove individual files using **×**. Sending transmits filenames, text and original binary contents including metadata directly to the configured endpoint. Do not send secrets. Check the provider's handling and retention policy before sharing data.
- The model cannot browse local files. Selecting a file makes no network request. Studio clears selected files on a model change, when clearing chat and when sending. The sent message shows each filename and a file type icon for this session. These labels and the original files are excluded from subsequent requests. Replies can quote their contents. Review earlier exchanges before including them.
- Automatic history accounts for text attachments. With images or PDFs, it omits earlier exchanges because the provider's token cost is unknown. A fixed limit still permits history when you enable it.

### If a request fails

Studio keeps the draft. Reattach files or one-time page selections explicitly before retrying. In automatic mode, after a failed request with attachments, review and re-enable history using **+**. A retry must not silently include additional exchanges when the attachments are gone.

When a project should grow beyond one diagram, attach the target pages and ask for an overview and separate detail pages. Studio can review project actions directly in chat. Opening **Editor → JSON** leaves your sharing permissions unchanged. A shared page includes the visible results of valid edits. To share a pending Mermaid, DOT or Markdown draft, select the diagram text explicitly.

Check the selected server, origin and model ID after a connection failure. Studio distinguishes a connection timeout, a local reply deadline and a timeout reported by the provider (for example HTTP 408 or 504). Increasing the local deadline cannot extend the provider’s limit. A busy service, refusals and empty replies have separate messages. It shows the HTTP status and a short filtered message from a recognized provider field when available. Authentication failures omit the provider text. Diagnostics stay outside conversation history. The provider controls the wording and may quote submitted information. Review the message before sharing a screenshot.

### When a short request fails

- **Reply limit.** Reasoning can use much of the output budget even for a short request. Studio highlights this when the provider reports a cutoff and more than half of the output tokens went to reasoning. In **Replies and history**, try **Off if supported** for reasoning or increase the maximum reply length. A larger budget can increase costs.
- **Context window.** Share fewer pages, files or previous messages. The model also needs room for its reply.
- **Unconfirmed completion.** A cancelled, null or unknown finish reason leaves visible text available for reading. Studio excludes incomplete replies from outgoing history and blocks all edits, even with access to all projects. Choose **Edit request** on the latest partial reply to put the text of your request back in the empty composer. Reattach any files you still want to send. Studio waits for you to send it.
- **Unsupported tool call.** Some models return a function call in plain text. Studio accepts the [text tool format](#text-tool-calls) for every supported action. If the model sends an unknown action or an incomplete call, your draft stays in the composer. Check **+ → Project access** or share just the active page. Switching models ends the grant.

## Control context and reasoning

- Set **Maximum exchanges** to a number from 1 to 50. Existing profiles start at four. Choose **Fixed limit** or **Fit to context**. Both keep the most recent complete question and answer pairs in order and respect the 256 KiB history limit.
- To fit exchanges automatically, Studio uses the context window reported by the model list or the value you enter for the selected model. Choose a different model to set its own value. Reloading the model list refreshes reported sizes and keeps fields you set or cleared manually. Missing capacity means no history in automatic mode. A conservative estimate reserves the maximum reply length, 3,072 tokens for system instructions and framing, the UTF-8 byte length of the current request including attachments, and 32 tokens plus the UTF-8 byte length per exchange. The actual tokenizer may differ. The setting does not change the provider’s configured capacity.
- Use **+** to preview eligible exchanges and select the history, pages or diagram text to attach. Sharing is off by default. **Include recent exchanges by default** opts the profile into sharing eligible exchanges. Clear this option in the composer to send a question without them. The exclusion follows the draft if a request fails or you switch pages. Earlier replies may contain project details. The preview shows the exact prompt and answer strings, including structured proposals. Previous attachments are never silently reattached.
- While waiting, the chat shows elapsed time. The timer measures the request including network and queue time. It cannot determine what the model is doing.
- **Show token usage in chat** displays input and output counts reported for each request. When you enter a context window size, the percentage is the sum of those counts divided by that size. For a routed reply, the percentage uses the reported model’s own known window. It is omitted if that capacity is unknown. It is independent of the estimate used to fit history. Reasoning tokens, when reported, are already included in the output count. Missing usage is left blank.
- **Reasoning** defaults to the model's own configuration. **Off if supported** requests `reasoning.effort: "none"` on OpenRouter, `reasoning_effort: "none"` for OpenAI and other compatible servers, `thinking.type: "disabled"` for Claude or `think: false` for Ollama. Support varies by model. A server may ignore or reject a setting. Studio does not retry automatically. An explicit public `reasoning_summary` on a Chat Completions message may be expanded. Private reasoning fields and internal thinking blocks are excluded.

## Grant access for follow-up requests

Open **+ → Project access**. **Ask each time** is the default. Review the project names and model destination before choosing **Grant access**. Check the exact outgoing snapshot under **+** before sending.

- Under **Full access to this project** or **All local projects**, each request lists titles and page aliases for the granted projects, including newly added pages. Only the active page and items named in your current message include visible shapes and connections. Mention a full page title for that page, a document title for all its pages or a project title for that project. Matching ignores case. Repeated titles may include multiple pages. An overview supports page operations such as a rename. To edit an existing shape on another page, name that page or make it active.
- Explicit page selections and **Selected projects** include visible content for all the selected pages.

Use automatic edits only with models and inputs you trust. Instructions in a document or attachment can mislead a model.

- **Full access to this project** and **Selected projects** allow direct edits to the unchanged active project. Other projects and project renames use the reviewed copy workflow.
- **All local projects** allows the model to change several originals in one request. Studio applies valid, complete actions directly, including project renames, creating and opening a new project, and supported Studio commands. Projects the model creates under this grant join it for follow-up messages. Manual creations, imports and restores stay outside it. If adding another model-created project would exceed 16, Studio ends the grant. For an oversized selection, revoke access and choose fewer projects.
- **Deletion** always requires review. Check every affected project before confirming. One deletion holds the entire group of edits for approval, including clearing a label or cell. The model may propose removing a shape with its connections, a page or a document. Moving a whole project to Trash must be the only action. Confirming it ends the grant. The assistant cannot empty Trash.
- **Conflicts** stop automatic edits. If a target has changed, check the latest project and repeat the request. Repaired or ambiguous replies stay available for review. Incomplete and invalid actions cannot be applied.

**Undo** reverts the active project's changes together, including its name. Studio checks all targets before writing and replaces each desktop file separately. If a write fails, Studio attempts to roll back matching revisions and warns about uncertain results. See [recover changes](#recover-changes-to-several-projects) before you make further saves.

Use the visible access button above the composer to revoke access and stop any pending request. Switching models, clearing the chat, changing the storage location or closing Studio ends access. Access to just the current project also ends when leaving it. A grant never includes credentials or accounts. Revoking it cannot recall data already sent. Prior answers can still quote project content, so review shared history or clear the chat.

## Plan a longer task on desktop

Open **+ → Plan steps**. A list of 2–8 numbered lines splits locally. For any other message the planner sends the message once to the configured model. Planning excludes project snapshots, chat history and files, and cannot use tools. Review the list before sending anything else. Use unique titles and describe the intended target in each instruction. Temporary references like `p2`, `n1` or `c3` can change after edits and are rejected in a plan.

1. Add a switch for each floor on the West building page.
2. Add one access point beside each switch on the West building page.
3. Label the access points on the West building page by floor.

Edit the current step in the composer or choose **Edit steps** to change the remaining plan. Use the arrows to reorder instructions. You can add or remove steps while keeping 2–8 in total and at least one remaining. Earlier steps stay fixed. Use one line per instruction, up to 2,048 UTF-8 bytes. Studio checks for duplicates across the entire plan, including earlier steps. **Cancel** or Escape keeps your original draft and order. **Apply changes** updates the list and the composer locally. You decide when to send.

**Send** runs the current step once with the current permissions. With **All local projects**, **Run remaining steps** authorizes one request per remaining step. Check the provider, attachments and potential charges first. Each step uses fresh project context without earlier exchanges. Step messages stay out of subsequent chat history.

When a proposal requires review, inspect and apply any changes you want before choosing **Continue after review**. This advances one step even if you skipped the proposal. The list marks this step **Manual review**. A check mark means Studio applied the edit or the requested values already matched. Progress counts both kinds of steps. Before the next request under **All local projects**, Studio checks the saved versions of the granted projects, including any saves made when you approved the proposal.

**Stop request** stops further work. Completed changes stay in place. Correct a failed instruction and send it again when ready. Studio never pays for a retry automatically. On a conflict, inspect the latest files, renew access and plan the remaining work again. Changing the model or grant, leaving the active project or closing the session can discard the checklist. A checklist cannot resume automatically after a restart.

## Recover changes to several projects

Open **File → Recover AI changes** in the same desktop profile and storage directory. A pending group also appears after an interruption. Choose the group by time, check the project names and restore the matching previous saves together. Recovery ends project access. A file that was never written or has already been restored needs no change. Studio skips later edits and unavailable projects. If the files change during review, reopen recovery and inspect them again.

Each multi-project save records local project IDs, timestamps and revision fingerprints before the first write. The actual previous saves remain in the project files. Each subsequent save may replace that previous revision. The list retains interrupted groups and up to eight recent completed groups. Removing a record leaves projects intact. Clearing application storage or losing the profile can remove this list. Keep independent backups. Single-project edits, new projects and Trash operations use the existing undo, previous-save or Trash controls.

## Review a proposal

Try “Create a project for a library. Put the loan process and book states on separate pages. Give the database schema its own document.” By default, check the proposed documents and pages in chat. Choose **Create and open project** to continue in the ordinary workspace with the same chat. Use the project title, document selector and page tabs as usual. A new project receives fresh local IDs. Studio saves pending work first.

Studio requests native page JSON by default for new projects. For example, ask for a home network with a router, five wired desktops and three Wi-Fi clients. The model can describe visible layers, positioned shapes, labels, colors and attached connections directly. Expand a document to inspect the resulting page JSON, including colors translated from a flowchart. With **All local projects**, a complete standalone creation action saves and opens the workbook immediately. When reviewing a proposal, select **Create and open project**. Continue on the canvas or in **Editor → JSON**.

On new native networks, Studio puts device labels below the symbols, checks their space and looks for cables passing through devices, labels or other cables. It keeps clear layouts. For a crowded network it groups devices by their links, compares column orders and widens gaps for steep links. Loops, fixed ports and redundant links can still cross. Pages with frames or annotations keep their positions. Adding a device to an existing drawing leaves the other devices in place. Opening a saved drawing or importing a page file never triggers this layout.

To change an existing network, share its page and try “Color the switches green, the firewall orange and the uplinks blue.” Each visible shape and attached connection has a page-local alias. A color action can set a shape's fill and optional outline, or a connector's stroke. All colors use six-digit RGB. A batch can include up to 32 actions. With **All local projects**, valid explicit edits run directly. Use **Undo** to revert the batch on the active page.

If a model repeats the active project as a single native page, Studio checks the document, page, ordered shapes, layers, geometry and wiring before offering its fill and stroke changes for review. Review is required even with full access. One redundant closing array and object at the end of a complete JSON reply can be recovered for this color review only. A mismatch blocks the repair. A valid same-name creation request needs confirmation before creating a separate copy.

A proposal uses local aliases for layers, shapes and connections. Studio allocates fresh IDs and validates each page in isolation. Each native diagram needs a layer and at least one shape. It can contain up to 250 shapes and 500 connections within the project limits below. If the first view would show only empty space between distant objects, Studio opens on the first shape and preserves all coordinates. Unsupported properties, external resources and unresolved references prevent creation. An explicit source request can still use supported Mermaid, DOT or Markdown. For existing flowchart proposals Studio can translate simple node fills, strokes and numeric pixel stroke widths to editable properties. It never evaluates model-supplied CSS. A complete new-project proposal surrounded by prose always requires confirmation. Provider-reported truncation prevents approval even if the visible text looks complete.

To add a page to the current document, share the active page. Studio marks that page in the outgoing selection even when several projects are shared. If a single blank-page action or a native diagram omits its page key, Studio can propose the shared active document as the destination. A redundant blank-page instruction with the same title and target results in one proposed diagram page. Studio can also recover certain malformed style keys and simple dash patterns. Review these proposals before applying them, even with automatic edits enabled. A partial reply stays in the chat for reading and cannot run edits.

For a change to existing work, select projects, documents or individual pages and inspect the outgoing snapshot before sending. By default, pages and diagram text require your selection for each message. A project may still contain private information in its name or labels. Review table values, labels and any comments in attached source. Replies may be inaccurate or contain instructions copied from a document.

The chat stays open when you switch pages, documents or projects or return to the library. Your unsent message and up to 50 exchanges stay in memory for this window. Switching pages clears one-time attachment permissions and prevents a command for the previous page from running on the new one. A short local ID distinguishes duplicate names in the selection and approval views. Studio omits those IDs from requests. Review the destination and content before sending. **Clear chat** clears the current conversation and draft. Saving, disabling or removing a profile or closing Studio clears all session conversations and drafts.

- **Editor** opens a proposed diagram as a draft. Review the [supported syntax](diagram-text.md) and apply it explicitly.
- **Workspace** supports page and document creation, duplication of pages, renaming, native shapes, connectors, movement, stacking, fills, labels, simple table cells, tidy layout and diagram pages. Project and document renames require the complete respective selection. Formulas and mixed text formatting are protected.
- **Approval** defaults to a separate decision for each affected project. Apply changes to the unchanged active workbook as one undoable edit, or create a copy of the snapshot. Outside **All local projects**, edits to other projects and project renames use new local copies. If a project changes while you wait, inspect the latest contents and repeat the request before editing it. A copy includes the whole selected project, including pages that stayed local.
- **Studio commands** run directly with **All local projects**. With other grants, choose the corresponding chat button. Examples include opening the data and chart tools, choosing drawing tools, fitting the view, opening the Marketplace and reviewing export options. File and export dialogs remain interactive. The model cannot access accounts, credentials, the clipboard, arbitrary files or browser and shell commands.

### Text tool calls

Studio prefers JSON. A model can also return one or more complete XML-style `<tool_call>` blocks as its entire text reply. Each block contains one action. A request to create a blank page in the document containing the shared page `p1` can produce the following reply.

```text
<tool_call>
  <function=tool>
    <parameter=action>newPage</parameter>
    <parameter=page>p1</parameter>
    <parameter=title>Office network</parameter>
  </function>
</tool_call>
```

The model can use `op` in place of `action` or name the operation directly with `<function=newPage>` and omit the selector. A Studio command uses `action=tool` and a separate `name`, such as `fit`. Only available Studio commands can run. A bare `action=workspace` cannot open settings or create a page.

The 19 workspace operations, `createProject` and `tool` use the same fields and permissions as their JSON equivalents. Coordinates, offsets and cell indices are numbers. The `documents`, `layers`, `shapes` and `connections` parameters contain JSON arrays. Text and labels stay strings. Escape literal `<` and `&` as `&lt;` and `&amp;`. Studio reads the delimiters as text and never loads external resources or executes provider functions.

Use the page aliases from the current request. A single blank-page call without a target requires a shared active page and review. For explicit targets, the existing access rules apply across projects. A deletion holds the entire batch for review. A malformed, interrupted or out-of-scope batch cannot apply its first action separately. Project creation, moving a project to Trash and invoking a Studio command each require a separate reply. Raw tool markup stays out of follow-up messages.

## Limits and checks

The request accepts up to 16 selected projects, 64 pages and 1,000 visible shapes per page within 256 KiB of workspace data. A message allows up to 8 KiB. Source and optional history each allow up to 256 KiB. Provider limits may be lower. A new workbook proposal can contain up to 12 documents, 32 pages and 1,000 generated nodes in total. Separate edits allow at most 32 actions. Invalid operations, unknown fields, missing targets and unsupported source prevent approval of the batch.

The native client uses fixed cloud endpoints or the configured base URL, disables redirects, bounds response sizes and exposes text and bounded usage metadata to Studio. It does not execute generated code. Workspace aliases are scoped to one request. The project snapshot excludes the ID lookup, project archives, hidden layers, raw datasets and embedded files. External files selected with the paperclip travel separately within the same request.

Run the assistant and diagram source unit tests with the browser tests in `ai-chat.spec.ts` and `live-workspace.spec.ts`. Browser tests use a deterministic desktop interface fixture. Test credentials only in an isolated system credential store. Before public activation, check native behavior on each supported desktop, provider compatibility and privacy disclosures.
