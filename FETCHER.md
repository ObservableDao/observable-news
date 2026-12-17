# Observable Personal fetcher: project information

> In effect from 17 December 2026, approved by the project's owner. This is the page the fetcher's identifier links to, for publishers who ask for one.

## What this is

Observable Personal is a private, single-user news reader that runs on one person's own computer. It is part of the Observable News project, a free, non-commercial UK news project. It is not a service for other people, it is not public, it does not republish anything, and it has no advertising or commercial use.

## Who operates it

The Observable News project. The operator is identified at project level only; no individual's name, personal email address or other personal information is published on this page.

## What the fetcher is for

To retrieve, on request, the news feeds that a publisher itself offers (for example RSS or Atom feeds), so that one person can read their own selection of headlines, and, only where a publisher's terms allow it, keep or excerpt them. It does not crawl websites, does not follow links to article pages unless a publisher's terms allow it for that purpose, and does not retrieve anything that is not an approved feed address.

## How it identifies itself

How a request identifies the program is decided per source, from that source's reviewed terms (decided 9 December 2026):

- **product-only:** `ObservablePersonal/<version>`, for example `ObservablePersonal/0.5.0`, where the publisher's archived conditions ask for no contact route;
- **contact-url:** `ObservablePersonal/<version> (+<address of this page>)`, where they ask for a means of contact;
- **monitored-contact:** the same, where they make a monitored route a condition. The route below is monitored.

A source whose requirement is not settled is not requested at all.

## How it behaves

These are the rules the fetcher follows.

- It requests only the specific feed addresses the owner has approved, over HTTPS, and nothing else.
- It checks a publisher's terms and permissions per purpose before any use, and does not use a feed for a purpose the terms do not allow.
- It is run manually by one person on one computer, not on a schedule and not from a server.
- It sends a conditional request (using the validators a publisher supplies) so unchanged feeds are not downloaded again.
- It respects `Retry-After` and rate-limit responses, stops on HTTP 429 for the period given, and never retries sooner.
- It keeps requests infrequent: at least 60 minutes between requests to one feed, one collection batch per publisher site per 60 minutes, and at least 2 seconds between requests (project policy; a publisher's stricter requirement always overrides it).
- It honours a publisher's robots directives and any stated bot or automated-access policy.
- It uses time limits and a size limit on every response, and follows no redirects: if a feed address redirects, the fetcher stops for that source and the redirect is left for a person to review.
- It sends nothing about the person using it.
- If a publisher answers with HTTP 401, 403, 410 or 451, the source is suspended and not requested again until the owner reviews it; for 401, 403 and 451 every reviewed feed at that address stops too.
- It is stopped at once if a publisher asks and the owner learns of the request (see below for the limitation).

## How to reach the project

Open an issue at `https://github.com/ObservableDao/observable-news/issues`. **This route is monitored by the project's owner.** A request to stop fetching a publisher's feeds is acted on as soon as it is seen, and the source is stopped until it is resolved. No email address is listed because none has been created, and none will be invented.

The fetcher also stops by itself on what it can see in a publisher's own answers: a robots.txt rule, HTTP 429 with `Retry-After`, or a refusing HTTP status.

## Changes

Any change to how the fetcher behaves is recorded here, with its date.

- 17 December 2026: page put into effect; the issue tracker became a monitored contact route.
