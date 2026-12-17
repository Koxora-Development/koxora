# Licensing, monetization, and business model

## Studio source license

The Product Owner chose the [Mozilla Public License 2.0 (MPL-2.0)](../../LICENSE) for Koxora Studio's first-party source code, including the browser editor, desktop app and shared packages. This decision covers the code in this repository. Koxora branding, logos and the separately maintained marketing website are outside its scope. Third-party code and assets retain their own terms.

The MPL applies copyleft at the file level. Distributors of desktop binaries or compiled browser bundles must make the covered source files, including changes, available to recipients under the MPL and tell them how to obtain that source. This keeps changes to Studio files open while allowing independent plugins and services in separate files to use their own terms. See the [Mozilla FAQ](https://www.mozilla.org/en-US/MPL/2.0/FAQ/).

## Proposed business model

Studio has a free local-first core. Pricing, service licenses and commercial boundaries remain open.

| Component | Goal | Candidate revenue |
| --- | --- | --- |
| Studio local core | Free, no login, import/export | No license-service requirement for local data |
| Community self-hosting | User-operated teams within the chosen license | Optional maintenance/support |
| Managed cloud | Storage, synchronization, collaboration, history | Free allowance and optional subscriptions |
| Enterprise | SSO/OIDC/SAML, auditing, policies, administration | B2B contracts and support |
| Marketplace | Templates, themes, shapes, plugins, community | Optional paid assets and commissions |
| Services | Hosting, migration, onboarding, support | Service contracts |

## Principles

1. Existing local files remain readable/exportable without an account, payment, or license server.
2. A cloud subscription cannot retroactively lock local basic functionality.
3. Document paid capabilities clearly and verify license compatibility before implementation.
4. Uploads need rights clearance, moderation, complaints/takedown handling, and applicable tax/consumer-law review.
5. Do not invent prices, limits, legal compliance, contracts, or an approved free/paid boundary.

## Before publication

Check direct and transitive libraries, imported assets and fonts, renderers, plugin compatibility and branding rights. Verify that recipients can obtain the source matching each distributed build. See [K-010, O-001, O-006, and O-008](../decisions.md).
