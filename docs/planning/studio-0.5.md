# Studio v0.5.0 plan

[Tracking issue #142](https://github.com/Koxora-Development/koxora/issues/142) · [Roadmap](../roadmap.md) · [Released baseline v0.4.1](https://github.com/Koxora-Development/koxora/releases/tag/v0.4.1)

The first user journey is to bring a multi-page diagram into Studio, edit it offline, recover from an interruption and reopen the saved project on another platform. Target v0.5.0 for that work. If testing confirms an urgent regression such as project loss or failure to open existing files, isolate the fix and assess a v0.4.2 patch first.

## Start with recovery and import

1. **Reproduce interrupted edits in [#135](https://github.com/Koxora-Development/koxora/issues/135).** Work on copies of v0.4.0 and v0.4.1 projects. Interrupt a session with invalid JSON in the [source editor](../development/diagram-text.md). Reopen the project and check the unfinished text separately from the last valid diagram. The user must be able to recover or discard the draft without overwriting newer work. Exercise [desktop transfers](../development/project-transfers.md) with an interrupted write, a read-only target and a concurrent edit in another window. Compare both projects and recovery copies before retrying.
2. **Prove editable draw.io conversion in [#20](https://github.com/Koxora-Development/koxora/issues/20).** Follow the [import plan](drawio-import.md). Start with a synthetic two-page XML fixture, then add compressed pages. Bound decoding, reject unsafe input and avoid external requests. Preserve page order, authored geometry, layers, labels, groups and connector attachments. Preview approximations before committing. Cancel must leave the original project untouched. Move a shape, check the attached connector, save as `.koxora` and reopen offline. Track embedded source in PNG and SVG separately within the issue. A plain image stays an image.
3. **Collect platform evidence in parallel under [#35](https://github.com/Koxora-Development/koxora/issues/35).** Test installed file associations, double-click, Open With, updates, uninstall and user defaults. Record host versions and gaps, especially Windows Explorer, macOS Finder and Flatpak portals. See [native opening](../development/native-opening.md).

## Choose further work by demonstrated value

The following tasks can ship independently. After the first two checks, prioritize the network example and safe multi-step editing. Record which increments passed in #142. Keep unfinished tasks open.

| Area | First demonstration | Acceptance evidence |
| --- | --- | --- |
| [#143 Named ports and cables](https://github.com/Koxora-Development/koxora/issues/143) | Model WAN, LAN and SFP+ on a switch and router. Add optional media, speed and addressing details. | Warn on a physical port conflict while allowing shared geometric anchors in both directions. Preserve metadata through copy, undo and save. See the [network plan](network-it-diagrams.md). |
| [#144 Network layout](https://github.com/Koxora-Development/koxora/issues/144) | Preview layout and orthogonal routes for a manually drawn campus with two buildings and three floors each. | Keep device names visible, reduce crossings on a known fixture and respect manual routes, locked layers and existing readable layouts. Compare cancel, undo and export. |
| [#145 Desktop AI](https://github.com/Koxora-Development/koxora/issues/145) | Extend a school and then a campus across several pages. Stop and resume a step without duplicating earlier changes. | Compare scoped context, token use, follow-up accuracy and recovery across projects. Test incomplete replies and revision conflicts with fixtures. Separate live provider observations from simulations. |
| [#146 Marketplace updates](https://github.com/Koxora-Development/koxora/issues/146) | Review changes and choose a revision of a template, language pack or theme. | Preserve installed content, independent projects, local changes and offline access after an interrupted or rejected update. |
| [#147 Large drawings](https://github.com/Koxora-Development/koxora/issues/147) | Find a device by layer, reveal its source and align several devices. | Preserve focus, mixed property values and unfinished drafts. Compare keyboard navigation and rendering costs on a large example. |
| [#148 ER and SQL](https://github.com/Koxora-Development/koxora/issues/148) | Import a small SQL schema, edit its relationships and export the supported definitions. | Compare keys and relationships after re-import. Report losses and never run SQL. |
| [#149 Gantt](https://github.com/Koxora-Development/koxora/issues/149) | Change a predecessor date and preview the effect on milestones. | Keep dependencies editable after saving. Reject cycles and test date-only calculations across time zones. |
| [#150 Offline HTML](https://github.com/Koxora-Development/koxora/issues/150) | Present an exported page, toggle included layers and filter chart values. | Open one local file in three browser engines. Verify that excluded data and hidden layers are absent from the file. |

### Marketplace compatibility before expansion

The [official catalog at 1436b57](https://github.com/Koxora-Development/koxora-marketplace/blob/1436b5771465df0f20e8f0926f883a528c01e11e/official/catalog.json) has 181 offers in 93,713 bytes. [Studio v0.4](../development/local-templates.md#marketplace) accepts up to 192 offers and 96 KiB. Adding a template in 13 languages would produce 194 offers. Test a bounded successor alongside the old reader and publisher before expanding the collection. Coordinate fixtures, licensing, item identity and version history in [Marketplace #2](https://github.com/Koxora-Development/koxora-marketplace/issues/2). Contributions continue through GitHub. Downloads remain account-free.

## Release evidence

- Use synthetic fixtures. Compare the original, converted and reopened project, including unknown data. Exercise migration, undo, recovery, offline use and keyboard access. Record failures and untested environments.
- Localize all new controls and errors in the 13 built-in languages. Test narrow layouts and 200% zoom. Evaluate additional locales only with reviewed translations and fallback checks.
- Keep [desktop AI](../development/studio-workspace.md) optional. Review is the default. Full access requires an explicit grant. Confirm deletions and repaired replies, stop on conflicts and reject invalid actions. Keep provider credentials out of exports and test material.
- Test PWA upgrades from the published v0.4.1 build with a pending edit, multiple tabs and an offline restart. Check the installed desktop packages separately. Update the changelog and bilingual website documentation with verified behavior and fresh screenshots.
- Use the [release process](../development/release-process.md). A planning PR sets no release date. Merge, signing, publication and deployment each need separate approval.

## Later candidates

Extend UML with sequence, activity, component and use-case behavior. Evaluate BPMN lanes, C4 views, Kanban cards, mind map layout, rack-unit placement and patch-panel port mapping. Further options include source completion, opt-in local chat histories, saved prompts, additional charts, remapping renamed columns during local data refresh and PDF selection across documents. Keep these in the [long-term catalog](../product/feature-catalog.md) until a concrete workflow is selected.

[Release channels #16](https://github.com/Koxora-Development/koxora/issues/16), [distribution #17](https://github.com/Koxora-Development/koxora/issues/17) and [mobile feasibility #18](https://github.com/Koxora-Development/koxora/issues/18) have their own acceptance criteria. [Office integrations #15](https://github.com/Koxora-Development/koxora/issues/15) follow a stable editing baseline. Executable plugins need an isolation design. Cloud accounts and collaboration remain independent of local editing.
