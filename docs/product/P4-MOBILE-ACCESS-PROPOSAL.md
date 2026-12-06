# Mobile web app and Personal access: proposal (6 December 2026)

**Status: proposal for review. Nothing here is built, configured or enabled.** No account, certificate, domain, tunnel, cloud resource or credential is created, and the existing loopback server is not exposed to any network. Real collection and Personal remote access each stay behind their own review.

## 1. Requirement

Observable Public and Observable Personal should each be usable as an installable mobile web app on iPhone, from the one shared application, not as native apps. Scope: install from Safari, icons and manifest metadata, standalone presentation, responsive layouts, touch-friendly controls, search, Saved, briefing and all core sections, light and dark, keyboard and touch accessibility, safe-area insets and viewport behaviour. The desktop editorial design is kept; the mobile layout is not a stretched desktop one, and the existing phone navigation (tab bar and Menu) is reviewed before any new component is added.

**Hard limit on caching.** Installability needs a manifest, icons and meta tags. It does **not** need a service worker or an offline content cache, so none is added. Nothing that is reading-only, expired or restricted publisher wording is ever persisted by the browser (no service worker, no Cache Storage, no stored article text). Saved stays in the server-side bookmark store, as now.

## 2. Part A: installability (no network question, in P4)

Plan for P4, kept small: a web app manifest and icon set (Public and Personal distinct, Personal marked as the private reader); the Apple home-screen meta tags and touch icon; `viewport-fit=cover` with safe-area insets on the tab bar and top bar; `theme-color` for light and dark; a check that touch targets are at least 44 px and that no page scrolls sideways at 390 px; real-browser tests at iPhone widths with a standalone-display emulation. Public and Personal share the code; the product name, icon and `start_url` come from the product context. The Public build's size budgets are unchanged. This does not depend on how Personal is reached from a phone, and it does not delay the first usable desktop news collection.

## 3. Part B: how an iPhone could reach Personal

Personal binds to 127.0.0.1 with a per-launch token, so a phone cannot reach it today. An iPhone's home-screen app also expects HTTPS to anything that is not the phone itself. Four routes, compared:

| | 1. Home-network access | 2. Private remote access to the laptop | 3. Private hosting | 4. Device-local collection or sync |
|---|---|---|---|---|
| **What it is** | Laptop serves the phone over the home Wi-Fi | Laptop reached from anywhere through a private encrypted overlay network (WireGuard-based) | Collector and reader run on a rented always-on server | The phone collects itself, or holds a synced copy of laptop data |
| **Security** | Opens a port to every device on the LAN; needs real sign-in (the launch token is not enough) and HTTPS with a certificate the phone trusts | No public port; only enrolled devices can connect; still needs sign-in and HTTPS; smaller exposure than 1 on shared Wi-Fi | Internet-facing server holding your data: the largest attack surface and ongoing patching | Phone collection is blocked by browsers (feeds lack cross-origin permission) unless a proxy exists, which is route 3 again; sync adds an encrypted copy on another device |
| **Privacy** | Data stays in the home | Data stays on the laptop, travels encrypted | Data (saved items, history, kept text) sits on a third party's machine | Copies on more devices |
| **Laptop availability** | Laptop awake, on, on the same network | Laptop awake and online (sleep means no access) | Independent of the laptop | Sync works only when devices meet; collection stays on the laptop |
| **Cost** | Free | Free personal tiers or self-hosted open source exist (price and terms to be confirmed when reviewed) | Recurring hosting cost, plus the time | Free to low |
| **Maintenance** | Certificate trust on the phone; network changes | Enrolment, key and device management; client updates | OS, TLS, backups, monitoring | Conflict handling; format and version drift |
| **Publisher-permission implications** | Unchanged: one person reading on their own devices | Unchanged for the same reason | **Largest change**: collection runs on third-party infrastructure and kept text is stored there, which publisher terms written for an individual reader or "personal use" may not cover | Unchanged if only the laptop collects; phone collection would change the fetching party |
| **Shared bookmarks, subscriptions, preferences** | Automatic: one server, one store | Automatic | Automatic | Needs a sync design |

**Recommendation.** Do route 2 when a phone is wanted, after a reviewed security design, and keep the laptop as the single collector and the single store, so Saved, subscriptions and preferences are shared with no sync layer. It meets the preferences for simple, free or open-source (WireGuard underneath), keeps data at home and does not change the publisher-permission position. Route 1 is a reasonable first step for use at home only, but it needs the same sign-in and certificate work and does not help away from home. Route 3 is the one to avoid until real publisher permissions exist that cover third-party hosting. Route 4 is not recommended: phone-side collection is blocked in practice, and sync duplicates a store that already exists.

## 4. What a reviewed security design for route 2 must cover (not started)

Sign-in stronger than the launch token, with session lifetime and a way to revoke devices; HTTPS terminated where the phone trusts it, with correct `Secure` and `SameSite` cookie settings; a Host and Origin allowlist for the private name; the current CSP, no-store headers and fetch-metadata checks kept; no change to the loopback default (remote access an explicit, off-by-default switch); what happens when the laptop sleeps; logging that records no publisher wording; rate limits; a written statement of who can reach what. Only after that review: any account, key, certificate or name is created.

## 5. Order of work

1. P4 delivers Part A (installability) with the personalisation work. No network change.
2. Real desktop collection follows its own gates (permissions, first-run verification), unaffected by mobile.
3. The route-2 security design is reviewed. Nothing is exposed before then.
4. Public's mobile web app is installed from the approved HTTPS host when Public is deployed (no deployment now).
