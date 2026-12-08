# Operator identification for a future Personal fetcher (revised 8 December 2026)

**Status: the format is accepted in principle by Dream. The identifier is INACTIVE. Nothing is implemented, no contact route has been created, no mailbox, account, domain or infrastructure has been created, no identifier is in use, and no request has been made to any publisher.** The identifier is not to be activated until the contact route exists, is monitored and satisfies the archived requirements (see "Activation conditions"). ONS collection stays pending for the same reason.

## What is being solved

The ONS guidance (read at layer A, `docs/sources/PERSONAL-ONS-BOTS-READING-2026-12-06.md` in PR #47) forbids personal names, usernames and personal email addresses in the User-Agent, asks for plain letters, numbers and basic symbols only, and prefers a name and version plus a contact: best a URL to a page saying who owns the bot, what it is for and how to reach them. The ONS Fair use policy (stored excerpt) says an automatic user must follow that guidance, including an identifying user agent with a contact. Dream's direction: a project-level User-Agent naming Observable Personal, its version and a legitimate project contact route, with no personal names or addresses, and the project information page route in preference to a new mailbox.

## Accepted format (in principle)

```
ObservablePersonal/<version> (+<project-contact-URL>)
```

- **Product token:** the literal `ObservablePersonal`, then `/`, then the application version in the form `1.0.0` (digits and dots only, taken from the package version at run time, never typed by hand).
- **Contact token:** `+` followed by the HTTPS address of the project information page. The page states who runs the project (the project name, not a person), what the fetcher is for, how it behaves and how to report a problem. A draft of that page is in `docs/project/OBSERVABLE-PERSONAL-FETCHER.md`; it is marked as a draft and not in effect.
- The role-mailbox form that earlier drafts offered is dropped. No mailbox is created or invented.
- The project contact URL is **not decided here**. It is whatever the project information page ends up at once the page is published and its contact route is confirmed. No address in these documents is a real, activated contact.

## Rules the implementation would enforce (design, for P5A)

1. One string for every request, built in one place in the transport, never from user input, a feed, a source configuration, or an environment variable.
2. ASCII only; letters, digits and the symbols `/ . - ( ) + :`; at most 120 characters; no personal names, no `@`, no HTML, no emoji; the contact URL must be HTTPS.
3. The transport refuses to start a real fetch while the identifier is unset, inactive or fails these rules (fail closed). Fixtures-only and fictional-server testing are unaffected.
4. The identifier is recorded, with the application version, in the run record in the Personal home, not in the repository.
5. Tests check the format against a list of accepted and refused strings, including one containing an email address, one containing a name-like username, one with a non-ASCII character, one over the length limit, and one with a non-HTTPS address. Test strings use reserved fictional addresses only.

## Activation conditions

The identifier stays inactive until **all** of these are true and Dream has said so:

1. The project information page is published at a stable address that the identifier can point to.
2. The contact route named on that page exists and is monitored, so a publisher's message would be seen and answered.
3. The page and the route satisfy the archived requirements: for ONS, the Fair use policy and bots guidance, archived by hand and assessed (`PERSONAL-ARCHIVING-CHECKLIST.md`); for any other source, whatever its archived terms require.
4. Nothing on the page is invented, and no personal information is published.

No account, mailbox, domain or additional infrastructure is created to meet these conditions without Dream's separate approval.

## ONS: what must be true before any ONS request

- The identifier is active under the conditions above.
- The transport stops on HTTP 429 for the `Retry-After` period and does not retry earlier; the three published thresholds (120 per 10 seconds, 200 per minute, 15 per 10 seconds on high-demand assets) are treated as limits to stay far below, not as polling guidance.
- A refresh interval for ONS is set deliberately as a **project policy** and recorded as such. The ONS pages as read give no interval, and none is invented here.
- The ONS pages are archived by hand and assessed per purpose, keeping publisher conditions apart from project-imposed limits.

## Open items

- Whether the existing repository's Issues page is an acceptable, monitored contact route, or whether a private route is needed; nothing here assumes either. Dream decides.
- The page's final address. It is listed on the draft page as to be confirmed.
