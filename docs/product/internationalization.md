# Internationalization and mandatory language rules

**Status: confirmed by the user's explicit language instructions.** These rules refine CORE-015, CORE-016, CORE-017, and K-007; implementation and library choice remain separate work.

## Language policy

- English (`en`) is the base resource and fallback for the entire platform: editor, desktop shell, website, cloud, marketplace, administrative interfaces, and system-generated interface text.
- German (`de`) must be supported from the beginning, including the first interface implementation.
- Users must be able to select German explicitly even when the operating system uses English or another language. Operating system detection must not override a saved explicit preference. With no preference, Studio follows the browser or desktop WebView language list in order and falls back to English. Both language and appearance initially use System default.
- Interface language is independent of document content and its language metadata. Changing the interface language must not translate or mutate a user's document.
- All source code, identifiers, variables, functions, classes, comments, technical documentation, GitHub issues, commit messages, and PR descriptions must be in English.

## Studio language selection

Studio includes English, German, Spanish, French, Italian, Brazilian Portuguese, Dutch, Polish, Turkish, Swedish, Czech, Romanian and Ukrainian. Use **File → Settings → General** to choose a language independently of the system, the current project and the public website. All built-in messages ship with Studio for offline use. The browser and desktop share the same catalog.

Keyboard layout is independent of the interface. For a Cyrillic letter, Studio uses the physical key reported by the browser for editing, saving, printing and opening Workspace settings. A Ukrainian keyboard can therefore undo with Ctrl+Я at the Z position. Latin layouts such as QWERTZ retain the printed letters.

System preferences try the exact tag and its parents in order. For example, `es-MX` selects `es`, `ro-MD` selects `ro` and `uk-UA` selects `uk`. Brazilian Portuguese (`pt-BR`) is region-specific. Users of other Portuguese variants can explicitly select **Português (Brasil)**. If a custom pack from an older profile has the same tag as a newly built-in language, the built-in resource takes precedence. Give a regional customization its own available tag before importing it again.

## Architecture contract

Every interface string must be retrieved through a stable semantic localization key. Never hardcode user-facing strings, including button text, navigation, dialogs, validation errors, empty states, notifications, accessible names, tooltips, and export-interface messages. Documentation prose and user-authored document content are not application string literals.

Locale resources are separate from application logic. A shared locale registry, resource loader, and fallback mechanism allow further languages by adding resources and locale metadata, without changing feature logic. The exact library, resource format, storage mechanism, and repository layout require a technical decision. Do not install them during Phase 0.

Resolve missing translations through English. Missing English keys must be detected during validation; displaying raw keys is not an acceptable production fallback. Use locale-aware plural rules, interpolation, dates, numbers, currencies, Unicode, and text direction. Avoid concatenating translated sentence fragments. Keep markup and untrusted interpolated content safe. Prepare layout for text expansion and RTL locales without prematurely promising completed translations.

Persist explicit user choice locally for guest/offline use; optional account synchronization must not become a prerequisite. Website locale routes and SEO metadata follow the same English default and fallback. An explicit German route may select German, and the language picker must remain available. Document/export locale metadata must be separate from interface preference.

Studio loads translations in its webview. The macOS bundle declares these languages in `CFBundleLocalizations` because the resources live outside native `.lproj` folders. Keep this list aligned with the Studio locale registry. On a Mac, check the supported languages with a fresh profile, then verify that an explicit Studio choice survives a restart. The language of system file dialogs is controlled by macOS.

## Adding a Studio language

1. Copy the keys of `packages/i18n/src/locales/en.json` into a UTF-8 resource named after the canonical BCP 47 tag. Translate accessible names as well as visible text. Keep interpolation names and counts intact. Their order may change. Local plural categories beyond English can use the corresponding CLDR suffix.
2. Add the language’s own name and direction in `packages/i18n/src/catalog.ts` and register the imported resource in `packages/i18n/src/index.ts`. Studio matches a specific region or script before trying its parent tags, in system preference order. The first-run and general settings selectors read the same registry.
3. Include the tag in `CFBundleLocalizations` in the macOS integration plist. Localize launcher and AppStream descriptions as appropriate. The MSI wizard language is independent of Studio’s settings.
4. Run `pnpm check`, `pnpm build` and `python3 -m unittest discover -s tests/native -p test_macos_associations.py`. Check first launch, explicit selection on a differently configured device and offline restart. Check long labels, keyboard navigation, the 200% interface scale and right-to-left layouts with a fluent reviewer before enabling a language.

## Acceptance scenarios for implementation

1. With no preference and a German operating system, Studio starts in German. An unsupported language list falls back to English.
2. With an English or other operating system, select German, restart offline, and retain German without changing document text.
3. Switch back to English; editor, website, dialogs, errors, and accessible labels use the selected locale.
4. A missing German translation falls back to English; missing English resources fail the relevant checks.
5. Add a test locale using resources and registry metadata alone; existing application logic remains unchanged.
6. Test plurals, interpolation, Unicode, text expansion, RTL preparation, dates/numbers, and localized errors.

These are acceptance requirements, not claims of implemented or passing application tests. See [testing strategy](../development/testing-strategy.md).

## Local translations and future add-on catalogs

In Studio for desktop or browser, open **File → Marketplace → Languages**. Choose **Import and use language…**, select a trusted UTF-8 JSON dictionary, check the language name and tag, then choose **Install**. Cancel to leave the current language unchanged. Under **Custom languages**, activate or remove a local dictionary even when the catalog is unavailable. These actions also work offline and in the Flatpak. **File → Settings → General → Language** still lists the built-in and installed languages and lets you switch without removing any dictionary.

The [small Canadian French example](../examples/language-pack.fr-CA.json) demonstrates the file format and provides a partial translation. The English message contract is in [en.json](../../packages/i18n/src/locales/en.json). Translate the values and preserve keys and all interpolation tokens, including repetitions. The order of tokens can change.

- Use version 1 and namespace `studio`. Use a canonical BCP 47 tag with a two- or three-letter primary language, for example `da`, `fr-CA` or `zh-Hant`. Supply a short native label and the writing direction `ltr` or `rtl`.
- Dictionaries contain plain text. Unknown keys, incompatible placeholders, markup, bidi control characters, invalid UTF-8 and overrides of installed languages are rejected. Studio reserves its identity, settings entry, language manager, update, legal links, access, eraser, recovery and other sensitive prompts. Protected keys stay in English for imported languages. Partial translations also fall back to English. Install only dictionaries whose authors you trust.
- Files are limited to 192 KiB each, 2,048 messages, 2,048 characters per message, eight local languages and 1 MiB of serialized storage. Packs are revalidated on startup before reading preferences. They live in the current profile under `koxora.languages.v1`, separately from project files. Removing an active pack restores System default. System language detection uses the built-in languages. Updating a custom dictionary requires removing the old one and importing the replacement. Keep your original JSON files.
- A future add-on host can create a private catalog with `createAddonCatalog('org.example.flow', englishMessages, dictionaryFiles)`. Each file must declare `addon.org.example.flow` as its namespace and use keys from that add-on’s English contract. The host supplies the add-on ID and baseline independently. A catalog cannot register Studio messages or change another add-on's dictionary. This API does not fetch files, install executable code or implement a marketplace.

Official languages continue through reviewed source resources. A user-supplied language does not publish website content or replace its legal notices.
