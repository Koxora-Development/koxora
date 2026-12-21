# Community, templates, and marketplace

**Status: confirmed long-term target; moderation, legal, and payment operation are not authorized.**

## Content

The v0.4.0 catalog offers project templates, language packs and themes. Browsing, downloads and imports require no account. Studio stores favorites locally. The public website serves the catalog and files.

Future possibilities include shapes, assets, optional plugins, profiles, ratings, version history and reporting. Optional cloud identity remains separate from the Marketplace.

## Publishing

Authors submit new items and updates only by pull request to [Koxora-Development/koxora-marketplace](https://github.com/Koxora-Development/koxora-marketplace). GitHub supplies the author sign-in required by PLAT-008. Studio and koxora.app have no Marketplace upload flow.

Review the proposed revision in isolation. Check format, compatibility, security, rights and attribution before merging. Enabling the automatic sync requires deployment approval. Once enabled, merging a reviewed contribution to the Marketplace main branch schedules it for publication on the next successful sync. Keep the prior catalog available if validation fails. Studio retrieves reviewed files from koxora.app only.

Treat all proposed files as untrusted. Plugins need stricter manifest/signature/isolation checks than static themes. Preserve provenance, redistribution/commercial terms, and license notices. Moderation needs roles, audit logs, appeals, and reporting channels. Monetization requires tax, consumer-law, and platform-compliance review. Localize all platform interface text under the shared language contract; user content retains its own language.

## Cases to test

Corrupt templates, ZIP bombs, remote URLs, license conflicts, malicious metadata, reported assets, and plugin updates before publication. Cloud/marketplace failures must not interrupt local editing.
