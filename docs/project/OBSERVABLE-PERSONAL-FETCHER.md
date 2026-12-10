# Observable Personal fetcher: project information

> **DRAFT. NOT IN EFFECT.** This page describes a fetcher that does not yet exist and has never made a request. It is a draft for the project's owner to review. It is not published as a contact page, no identifier points to it, and no statement below should be relied on until the owner has confirmed the items marked **to confirm** and removed this banner.

## What this is

Observable Personal is a private, single-user news reader that runs on one person's own computer. It is part of the Observable News project, a free, non-commercial UK news project. It is not a service for other people, it is not public, it does not republish anything, and it has no advertising or commercial use.

## Who operates it

The Observable News project. The operator is identified at project level only; no individual's name, personal email address or other personal information is published on this page.

## What the fetcher is for

To retrieve, on request, the news feeds that a publisher itself offers (for example RSS or Atom feeds), so that one person can read, search and organise their own selection of headlines and permitted excerpts. It does not crawl websites, does not follow links to article pages unless a publisher's terms allow it for that purpose, and does not retrieve anything that is not an approved feed address.

## How it identifies itself

How a request identifies the program is decided per source, from that source's reviewed terms (decided 9 December 2026):

- **product-only:** `ObservablePersonal/<version>`, for example `ObservablePersonal/0.5.0`, where the publisher's archived conditions ask for no contact route;
- **contact-url:** `ObservablePersonal/<version> (+<address of this page>)`, where they ask for a means of contact;
- **monitored-contact:** the same, only where they make a monitored route a condition. The project does not operate a monitored route, so such a source is not used.

A source whose requirement is not settled is not requested at all.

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
- If a publisher answers with HTTP 401, 403, 410 or 451, the source is suspended and not requested again until the owner reviews it; for 401, 403 and 451 every reviewed feed at that address stops too.
- It is stopped at once if a publisher asks and the owner learns of the request (see below for the limitation).

## How to reach the project

The project's public issue tracker, `https://github.com/ObservableDao/observable-news/issues`, is available. **It is not routinely monitored.** A request posted there is seen when the owner next looks, which may not be soon. No email address is listed because none has been created, and none will be invented.

**Limitation, stated plainly.** The fetcher stops by itself only on what it can see in the publisher's own answers: a robots.txt rule or a refusing HTTP status. It cannot detect an objection sent separately (by post, email or a message elsewhere). Such a request is acted on immediately once the owner knows of it, but there is no promise of prompt detection. A source whose terms require a monitored contact route is not used.

## Changes

This page will record the date and the content of any change to how the fetcher behaves. **To confirm:** how the project will keep it accurate.
