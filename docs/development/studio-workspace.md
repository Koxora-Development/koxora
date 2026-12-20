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

1. Open **Settings → AI**. Choose OpenAI, Anthropic or Ollama and supply the model ID. OpenAI and Anthropic require a provider API key and may charge for use. A subscription to a chat product may not include API access.
2. For Ollama, enter the server origin. The local default is `http://127.0.0.1:11434`. HTTP is restricted to loopback. A remote server needs HTTPS. A local address alone does not guarantee local processing. Check that the selected model and server work locally.
3. Choose **Save and enable**. Cloud keys are stored in the operating system credential store. If it is unavailable, activation fails. The application stores the chosen provider, model and server separately on this device. Turning AI off retains the profiles. Remove a profile to delete its saved key.
4. Open **AI chat** beside Properties and Editor. With no project open, use the chat icon in the toolbar. Enter a message, review the destination and choose **Send**.

## Review a proposal

Try “Create a project for a library. Put the loan process and book states on separate pages. Give the database schema its own document.” Check the proposed documents and pages in chat. Expand the reply to inspect the source. Choose **Create and open project** to continue in the ordinary workspace with the same chat. Use the project title, document selector and page tabs as usual. A new project receives fresh local IDs. Studio saves pending work first. No workbook is created by a reply alone.

For a change to existing work, select projects, documents or individual pages and inspect the outgoing snapshot before sending. The selection, diagram text and conversation history are separate choices for each message. A project may still contain private information in its name or labels. Review table values, labels and any comments in attached source. Replies may be inaccurate or contain instructions copied from a document.

The chat stays open when you switch pages, documents or projects or return to the library. Your unsent message and up to four exchanges stay in memory for this window. Switching pages clears sharing choices and prevents a command for the previous page from running on the new one. Review the destination and content before sending. **Clear chat**, switching profiles and closing Studio each clear the conversation and the unsent message.

- **Editor** opens a proposed diagram as a draft. Review the [supported syntax](diagram-text.md) and apply it explicitly.
- **Workspace** supports page and document creation, duplication of pages, renaming, native shapes, connectors, movement, stacking, fills, labels, simple table cells, tidy layout and diagram pages. Inspect each change before accepting it. Project and document renames require the complete respective selection. Formulas and mixed text formatting are protected.
- **Approval** is separate for each affected project. Apply changes to the unchanged active workbook as one undoable edit, or create a copy of the snapshot. Other projects and project renames use new local copies. If a project changes while you wait, inspect the latest contents and repeat the request before editing it. A copy includes the whole selected project, including pages that stayed local.
- **Studio commands** are buttons bound to approved menu actions. Examples include opening the data and chart tools, choosing drawing tools, fitting the view, opening the Marketplace and reviewing export options. File and export dialogs remain interactive. The model cannot access accounts, credentials, the clipboard, arbitrary files or browser and shell commands.

## Limits and checks

The request accepts up to 16 selected projects, 64 pages and 1,000 visible shapes per page within 256 KiB of workspace data. A message allows up to 8 KiB. Source and optional history each allow up to 256 KiB. Provider limits may be lower. A new workbook proposal can contain up to 12 documents, 32 pages and 1,000 generated nodes in total. Separate edits allow at most 32 actions. Invalid operations, unknown fields, missing targets and unsupported source prevent approval of the batch.

The native client uses fixed cloud endpoints or the configured Ollama origin, disables redirects, bounds response sizes and exposes plain text to Studio. It does not execute generated code. Workspace aliases are scoped to one request. The renderer sends neither the ID lookup nor project archives, hidden layers, raw datasets or attached files.

Run the assistant and diagram source unit tests with the browser tests in `ai-chat.spec.ts` and `live-workspace.spec.ts`. Browser tests use a deterministic desktop interface fixture. Test credentials only in an isolated system credential store. Before public activation, check native behavior on each supported desktop, provider compatibility and privacy disclosures.
