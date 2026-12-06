# Operator identification for a future Personal fetcher: proposed format (6 December 2026)

**Status: proposal for Dream's decision. Nothing is implemented, no contact address or account has been created, no identifier is in use, and no request has been made to any publisher.** ONS collection stays pending until its requirements can be met (see below).

## What is being solved

The ONS guidance (read at layer A, `docs/sources/PERSONAL-ONS-BOTS-READING-2026-12-06.md` in PR #47) forbids personal names, usernames and personal email addresses in the User-Agent, asks for plain letters, numbers and basic symbols only, and prefers a name and version plus a contact: best a URL to a page saying who owns the bot, what it is for and how to reach them. The ONS Fair use policy (stored excerpt) says an automatic user must follow that guidance, including an identifying user agent with a contact. Dream's direction: a project-level User-Agent naming Observable Personal, its version and a legitimate project contact route, with no personal names or addresses.

## Proposed exact format

```
ObservablePersonal/<MAJOR.MINOR.PATCH> (<ContactToken>)
```

- **Product token:** the literal `ObservablePersonal`, then `/`, then the application version in the form `1.0.0` (digits and dots only, taken from the package version at run time, never typed by hand).
- **Contact token, one of two forms** (Dream chooses; neither is created by this proposal):
  1. `+<https-address-of-a-project-page>` : a page that states who runs the project (the project name, not a person), what the fetcher is for (a single-user news reader that fetches only feeds a publisher offers), how often it fetches, that it honours `Retry-After` and robots, and how to report a problem.
  2. `<role-mailbox>` : a project role mailbox on a project domain. No such mailbox exists, and none is invented here.
- **Example with the existing public repository as the contact page** (shown only to make the grammar concrete; whether it is acceptable is Dream's decision, and it would need a short section describing the fetcher and a way to report a problem before it could be used):
  `ObservablePersonal/1.0.0 (+https://github.com/ObservableDao/observable-news)`

## Rules the implementation would enforce (design, for P5)

1. One string for every request, built in one place in the transport, never from user input, a feed, a configuration file for a source, or an environment variable.
2. ASCII only; letters, digits and the symbols `/ . - ( ) + :`; at most 120 characters; no personal names, no `@` unless the contact is the role mailbox in form 2, no HTML, no emoji.
3. The transport refuses to start a real fetch while the identifier is unset or fails these rules (fail closed). Fixtures-only mode is unaffected.
4. The identifier is recorded, with the application version, in the run record in the Personal home, not in the repository.
5. Tests check the format against a list of accepted and refused strings, including one containing an email address, one containing a name-like username and one with a non-ASCII character.

## ONS: what must be true before any ONS request

- The identifier above is decided and its contact route exists and says what it should.
- The transport stops on HTTP 429 for the `Retry-After` period and does not retry earlier; the three published thresholds (120 per 10 seconds, 200 per minute, 15 per 10 seconds on high-demand assets) are treated as limits to stay far below, not as polling guidance.
- A refresh interval for ONS is set deliberately as a **project policy** and recorded as such. The ONS pages as read give no interval, and none is invented here.
- The ONS Fair use policy and bots guidance are archived by hand and assessed per purpose (`PERSONAL-ARCHIVING-CHECKLIST.md`), keeping licence conditions apart from project-imposed limits.

## Open decision

Form 1 or form 2, and, for form 1, which page. No other decision is needed for the format.
