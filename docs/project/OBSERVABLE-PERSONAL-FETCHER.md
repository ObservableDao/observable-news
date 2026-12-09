# Observable Personal fetcher: project information

> **DRAFT. NOT IN EFFECT.** This page describes a fetcher that does not yet exist and has never made a request. It is a draft for the project's owner to review. It is not published as a contact page, no identifier points to it, and no statement below should be relied on until the owner has confirmed the items marked **to confirm** and removed this banner.

## What this is

Observable Personal is a private, single-user news reader that runs on one person's own computer. It is part of the Observable News project, a free, non-commercial UK news project. It is not a service for other people, it is not public, it does not republish anything, and it has no advertising or commercial use.

## Who operates it

The Observable News project. The operator is identified at project level only; no individual's name, personal email address or other personal information is published on this page.

## What the fetcher is for

To retrieve, on request, the news feeds that a publisher itself offers (for example RSS or Atom feeds), so that one person can read, search and organise their own selection of headlines and permitted excerpts. It does not crawl websites, does not follow links to article pages unless a publisher's terms allow it for that purpose, and does not retrieve anything that is not an approved feed address.

## How it identifies itself

Every request carries one fixed identification string of the form:

`ObservablePersonal/<version> (+<address of this page>)`

**To confirm:** the final address of this page. Until it is published at a stable address, the identification string is not used and the fetcher makes no requests.

## How it behaves

These are the rules the fetcher is designed to follow. They are design commitments for software that is not yet in use.

- It requests only the specific feed addresses the owner has approved, over HTTPS, and nothing else.
- It checks a publisher's terms and permissions per purpose before any use, and does not use a feed for a purpose the terms do not allow.
- It is run manually by one person on one computer, not on a schedule and not from a server.
- It sends a conditional request (using the validators a publisher supplies) so unchanged feeds are not downloaded again.
- It respects `Retry-After` and rate-limit responses, stops on HTTP 429 for the period given, and never retries sooner.
- It keeps requests infrequent. The project's approved initial direction (9 December 2026, a project policy that a publisher's stricter requirement always overrides): at least 60 minutes between requests to one feed, one collection batch per publisher site per 60 minutes, and at least 2 seconds between requests. **To confirm:** that these figures are what is finally published here once this page takes effect.
- It honours a publisher's robots directives and any stated bot or automated-access policy.
- It uses time limits and a size limit on every response, and follows no redirects: if a feed address redirects, the fetcher stops for that source and the redirect is left for a person to review.
- It sends nothing about the person using it.
- It is stopped at once, and the source removed, if a publisher asks.

## How to reach the project

**To confirm:** the contact route. The intended route is the project's existing public repository issue tracker at `https://github.com/ObservableDao/observable-news/issues`, which is not yet confirmed as monitored for this purpose. A publisher who wants the fetcher to stop, to change how it behaves, or to ask a question should be able to use it. Before this page takes effect the owner must confirm that:

1. the route exists and accepts reports from people without accounts where a publisher needs that, or an alternative is named;
2. someone monitors it and will act on a request promptly;
3. it satisfies any publisher's archived requirements for a contact.

No email address is listed here because none has been created, and none will be invented.

## Reporting a problem

If the fetcher causes a problem for your site, or you want it to stop, change how it behaves or answer a question, open an issue on the project's public repository at `https://github.com/ObservableDao/observable-news/issues`. Say which site and which feed address is affected, and what you would like to happen. Nothing in your report needs to include personal information, and the project will not ask for any beyond what you choose to give. Reports are taken as requests to stop that source first and investigate afterwards.

**To confirm before this page takes effect (the owner's decision, not assumed here):** that this Issues page exists and accepts reports from people who need to use it; that someone monitors it and will act promptly; and that it meets each publisher's own requirement for a contact. No email address, form or other contact route has been created, and none is invented.

## Changes

This page will record the date and the content of any change to how the fetcher behaves. **To confirm:** how the project will keep it accurate.
