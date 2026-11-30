# Proposed first verification run (for Dream's approval; nothing has been run)

Prepared 1 December 2026 (UTC). The tool is `scripts/verify-feeds.mjs`, in its own pull request, **not merged**. This document is the list it would use. The list is `config/verification-allowlist.json`, whose `approval` field is `null`, so **the tool refuses to make any request** until Dream records an approval there in a reviewed change.

## Tier 1: six feeds (fetch right confirmed and evidenced)

| Source | Organisation | Feed URL (one request, plus robots.txt) | Recorded now |
| --- | --- | --- | --- |
| global-voices | Global Voices | https://globalvoices.org/feed/ | active (legacy, undated) |
| mongabay | Mongabay | https://news.mongabay.com/feed/ | active (legacy, undated) |
| liberty-investigates | Liberty Investigates | https://libertyinvestigates.org.uk/feed/ | unverifiable |
| gov-uk | HM Government | https://www.gov.uk/search/news-and-communications.atom | active (legacy, undated) |
| ons | UK Statistics Authority | https://www.ons.gov.uk/releasecalendar?rss | active (legacy, undated) |
| nasa | NASA | https://www.nasa.gov/news-release/feed/ | active (legacy, undated) |

Why these six: they are the only sources whose fetch right passes the same evidence test the pipeline and launch gate use. Four independent organisations are among them, so a successful run is what could move the readiness report's "active" count (currently 2 of 5).

## Tier 2: six terms pages (hash only, no feed)

The `termsUrl` of each tier-1 source, listed by id in the allow-list (`<source>-terms`). Each is fetched once; only its SHA-256, text SHA-256 and size are kept, to refresh the evidence hash. No text is stored.

Not proposed, because no URL is held in the repository and none is guessed here: the Open Government Licence and the MOD News / Editorial Licence pages. If Dream wants their hashes recorded, supply the URLs and they are added as pages.

## Tier 3: not proposed, not authorised

Every source whose fetch right is pending, absent or refused (for example The Conversation UK, Tech Policy Press, Undark) stays unchecked. The tool refuses them even if listed.

## What a run does and does not do

- One request per feed and page, plus each origin's robots.txt; sequential; identified user agent; no redirects followed, no conditional requests, no crawling.
- Keeps status, item counts, the newest item's calendar day and hashes. No title, link or text leaves the response.
- Writes only the file named by `--out`, never into `config/`, and never edits the register. The output is proposed `operational` records.
- The Liberty Investigates feed, if it fetches and parses, will be recorded `active` or `stale` on evidence; if not, it stays `unverifiable` or becomes `blocked` or `moved`. A failure is never reported as inactivity.

## To approve

1. This list (or edits to it).
2. Running it once, by hand, from a GitHub-hosted runner or Dream's computer.
3. Merging the tool's PR first. The run is a separate step and is not authorised by this proposal.
