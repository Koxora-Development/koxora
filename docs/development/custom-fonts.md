# Studio fonts

Open the font picker while editing a label, a container or a table. Search by name and select a family to format the current text or cell range. The selection properties panel offers the same families. Existing projects keep their font IDs.

Studio includes 20 system font stacks and 17 additional families with Latin and extended Latin characters. The browser build caches the supplied fonts for offline use after installation. Desktop builds include them in the application. The new families use regular faces. The browser may synthesize bold and italic, and missing glyphs use platform fallbacks.

## Import a local font

1. In the searchable font picker, choose **Import font…**. Select a trusted TTF, OTF, WOFF or WOFF2 file you have permission to use.
2. Select the local entry at the top of the list. Its label comes from the file name. Importing alone leaves the project unchanged.
3. To remove an imported face, choose the × beside it and confirm **Remove font**. Affected projects keep the reference and use a fallback. Import the same file again to restore the appearance.

The current Studio profile can store up to eight files of 4 MiB each in IndexedDB (`koxora.fonts.v1`). Clearing profile data removes local fonts. Restart other open Studio windows to pick up changes. Studio checks the container, caps declared expanded sizes at 16 MiB and uses the platform font decoder before storage. Collections are unsupported. At startup, Studio checks stored bytes against their SHA-256 identifiers and loads valid faces into the document font set.

Projects store a fixed family ID or a validated `koxora-font-` token with a SHA-256 digest. The local name and font bytes stay in the profile. Studio never downloads fonts named in imported projects. To reproduce a project on another device, import the same font file there.

PNG and JPEG exports paint the affected lines with the available fonts before composing the page. PDF pages using these faces become raster images, so their text cannot be selected. Temporary text bitmaps are limited to 4,096 fragments and 16,777,216 pixels per page. SVG, HTML and print previews use a fallback for imported faces. No export embeds font files or local font identifiers.

## Bundled sources

Studio distributes unmodified Fontsource WOFF2 subsets under the SIL Open Font License 1.1. The files in `apps/studio-web/public/fonts` use the upstream names `<family>-latin-400-normal.woff2` and `<family>-latin-ext-400-normal.woff2`. Each family includes its corresponding copyright and license in `apps/studio-web/public/licenses/font-<family>.txt`. The Unicode ranges in `packages/studio/src/bundled-fonts.css` follow the packages’ `400.css`.

- `@fontsource/fraunces` version 5.3.2 supplies Fraunces.
- Version 5.3.1 of each corresponding `@fontsource/<family>` package supplies Abril Fatface, Barlow Condensed, Bebas Neue, Bungee, Caveat, DM Serif Display, JetBrains Mono, Kalam, Nunito, Outfit, Pacifico, Playfair Display, Raleway, Righteous, Space Grotesk and Space Mono.

To verify a source, run `npm pack --ignore-scripts @fontsource/<family>@<version>` in a temporary directory. Compare the package’s `files` entries and `LICENSE` byte for byte with the distributed files. The package names use lowercase family names with hyphens between words.
