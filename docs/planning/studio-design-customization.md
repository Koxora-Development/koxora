# Studio design presets and customization

**Step 1 shipped in v0.2.0 with [PR #124](https://github.com/Koxora-Development/koxora/pull/124).** PR #127 added a local personal palette and three more presets. Studio v0.4.0 introduced Marketplace installation and adjustable panel layouts. The v0.4.1 work adds per-mode color overrides and corner radii for both personal and installed palettes. Additional local slots and direct personal design export remain future work. This plan complements [element transforms and current interface changes](../development/element-transforms.md).

Relevant [catalog](../product/feature-catalog.md) requirements are CORE-001/002/003/004/013/014/015/016 for local, accessible, multilingual UI preferences, and EDIT-008/012 for reusable document styles and local templates. The catalog remains unchanged. Public template browsing and Marketplace distribution cover part of PLAT-007/010.

## Schedule

- **Late Phase 3.** The chart creation preview landed in PR #119. The [curated palette controls](../development/office-studio.md#interface-palettes) are now in Settings → Appearance. Continue other data and export improvements on their own tracks.
- **Early Phase 4.** The first personal design in #127 supports accent and surface colors, brightness, contrast, a local name and offline reuse after restart. Validate contrast, keyboard focus and the existing accessibility settings. The editor must remain usable in a small window at 200% interface scale.
- **Later follow-up.** Review panel placement, toolbar density and portable palette files after the first personal designs are in use. The roadmap places the first two steps before Phase 5 AI and plugins. Each step has its own acceptance and no calendar date yet.

## Proposed delivery sequence

| Step | Scope | Acceptance before advancing |
| --- | --- | --- |
| 1. Curated interface presets | Additional coordinated light/dark design presets and accent palettes, alongside the existing light, dark and system choices. Candidate presets include neutral, warm and higher-contrast palettes. Define shared color, focus, border and spacing tokens first. | Preview and apply a preset locally; Cancel and Reset restore a known usable appearance. Text, focus and selected/disabled states have sufficient contrast in every preset. EN/DE and all supported interface scales remain usable. |
| 2. Personal interface customization | Customize accent and surface colors within validated token controls; save named personal presets. Extend panel visibility/order, panel widths and toolbar density only where there is a clear keyboard-accessible reset path. | Preferences survive offline restart on browser and desktop without changing document content, canvas geometry or exports. Invalid settings fall back safely. Small-window reflow keeps settings and reset reachable; manual layouts never strand essential controls offscreen. |
| 3. More local design templates | Extend the existing overview with flowcharts, mind maps and planning boards that use supported editor capabilities. Add network and IT starters as their shape families become available and retain local template saving. | Creating from a template makes a separate project with fresh identities and valid internal references. It never overwrites the template or an open project. Templates work offline, retain editable content and round-trip through the native format. Unsupported capabilities are disclosed instead of implied. |
| 4. Portable personal presets | After the local model is stable, consider versioned import/export of UI presets and local templates. Keep UI preference files separate from project content. | Validate untrusted input, retain compatible unknown data and reject unsupported required features without executing CSS, scripts or remote resources. Preview imported changes and retain Reset. No account or cloud dependency is introduced. |

## Product boundaries

UI themes style Studio controls; document templates style or populate diagram content. Applying a UI theme must not recolor a diagram or change its exported appearance. Choosing System default remains an explicit preference and must not override an explicit language or theme. Any system-derived palette behavior needs a documented fallback and user-visible preview.

The project library uses its available width consistently whether Help and shortcuts is open or closed. Marketplace uses the same category filters in Discover and Installed. Saved templates, language packs and appearances are available offline in Installed. Returning to the library retains its navigation state.

An enhanced-accessibility preference can provide larger targets, stronger focus and reduced motion independently of a visual preset. Customization must preserve those choices and must not make keyboard access, readable contrast or reachable controls depend on enabling that preference. Include a higher-contrast preset in the design exploration, and validate it in both system color schemes and forced-colors environments before offering it as accessible.

Start with maintained presets and declarative controls. Arbitrary user CSS, executable theme plugins, remote fonts, shared accounts, paid templates and marketplace publication are outside the initial plan. Asset provenance and font/icon licensing must be established before bundling templates. Exact preset artwork, token limits and the first template set remain design decisions for their implementation assignment.

The [network and IT diagram plan](network-it-diagrams.md) defines proposed device families, connection details and domain-specific template candidates. It does not require a separate editor or an online asset service.

## Cross-cutting acceptance

All stages require English/German resources, keyboard operation, visible focus, readable contrast, and testing at 100–200% interface scale in small and large windows. Expanding help or preview details must not change the width of the containing page or hide controls beneath the navigator. Respect reduced-motion preferences if animated previews are introduced. Preserve local-first operation and existing preferences through versioned migration. Test preview/cancel/reset, corrupt preferences, unsupported imported presets and offline restart without altering user documents. Browser checks and target-native visual review are both required; cloud synchronization is optional future work.
