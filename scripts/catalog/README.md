# Corners catalog

The internal album catalog: the Rolling Stone 500 Greatest Albums (2023 list, as tabled on
`Wikipedia:WikiProject_Albums/500`) with exact IDs and cover art. Lives in Firestore as
`catalog/{id}`; the files here build and fix it.

```
npm run catalog:edit               # the editor: http://localhost:4747 (fix covers/titles, then Publish)
npm run catalog:build              # Wikipedia + Wikidata + MusicBrainz + Cover Art Archive -> albums.json
npm run catalog:publish -- --dry   # see what would be written
npm run catalog:publish            # write catalog/{id} (needs service-account.json)
npm run catalog:publish -- --prune # ...and delete docs no longer in albums.json
npm run catalog:releases           # add the weekly new releases from Discover to the catalog (see below)
```

| File | What it is |
| --- | --- |
| `albums.auto.json` | What the build found, before any hand fix. Generated and committed. |
| `additions.json` | Albums added by hand in the editor (one at a time or imported from a list). Never overwritten by a build. Committed. |
| `labels.json` | Record labels from MusicBrainz (`npm run catalog:labels`, ~1.3 s per new album, resumable). Merged into every album as `label`; a label fixed by hand in the editor wins. Committed. |
| `albums.json` | `albums.auto.json` plus `additions.json`, with `overrides.json` laid over it: what gets published. Generated; don't hand-edit. |
| `overrides.json` | **Hand fixes.** Never overwritten by a build. Keyed by album id. The editor writes it. |
| `missing-covers.txt` | Albums with no cover after every fallback. Regenerated each build. |
| `.cache.json` | API answers, so rebuilds take seconds. Gitignored; `--fresh` ignores it. |

## The editor

`npm run catalog:edit`, then open http://localhost:4747. It listens on this machine only and uses
`service-account.json`, so it is a tool for you, not something to deploy.

- Search by title or artist; filters for **No cover**, **Worth a look** (Deezer or other-edition covers),
  **Fixed by hand** and **Hidden**.
- **Edit** an album: change title, artist or year; paste a cover URL; **Find covers** (suggests Deezer
  results and other pressings from the Cover Art Archive; the search box is editable); or drop an
  image file, which is shrunk to 600px and uploaded to Firebase Storage. **Hide album** takes it out
  of the catalog; **Reset to automatic** removes your fixes for it.
- **+ Add album** searches MusicBrainz (exact IDs) and adds the one you pick, with its Cover Art Archive
  cover when there is one; "Add it by hand" covers anything MusicBrainz doesn't have. Additions get a rank
  after the 500, an **Added** badge and filter, and a **Delete album** button (hiding works on the 500 only).
- **Import a list** reads a year's best-of list into the catalog: paste a page address (e.g.
  `https://pitchfork.com/story/best-albums-2026/`) or paste one `Artist – Album` per line, give the year and a
  list name, then **Match** them to MusicBrainz (a few seconds each; it retries when MusicBrainz says it's busy).
  Rows that matched cleanly are ticked; **Check this match** / **Not on MusicBrainz** / **No cover** rows need
  a look (use the dropdown to pick another edition, or "Use as typed"). Importing adds them as additions
  tagged with the list name and their rank in it (`lists` on the album). From a page it reads only rank, artist
  and album title (no review text or images), makes one request, identifies itself, and refuses pages the
  site's `robots.txt` disallows; the paste box is the fallback for any site.
- **Artists** (or http://localhost:4747/artists) shows the artist catalog (`artists.json`, from `npm run catalog:artists`;
  every artist credited on a catalog album plus the Chartmetric top artists, keyed by MusicBrainz id; see the top of `artists.js`
  for where each field comes from. Run it after adding albums: it only looks up what's new):
  search, filter by country, career stage, genre, with or without albums in the catalog, and the names left out by hand;
  open an artist for their facts, moods, Spotify links and their albums in the catalog. Look only: fix names in
  `artists-fixes.json`, rebuild, then `npm run catalog:artists:publish`.
- A field you leave equal to the automatic value isn't saved as a fix.
- **Publish** writes the catalog to Firestore (with `--prune`, so hidden albums disappear). Saving only
  changes the local files; nothing reaches the app until you publish.

Image uploads need **Firebase Storage** switched on for the project (Firebase console → Build → Storage →
Get started). Until then, paste a URL instead; the editor says so if you try an upload.

## Fixing something by hand

Find the album's `id` in `albums.json` (or `missing-covers.txt`), add an entry to `overrides.json`, then
`npm run catalog:build` and `npm run catalog:publish`:

```json
{
  "e4b7d0a2-0000-0000-0000-000000000000": { "cover": "https://example.com/cover.jpg" },
  "a1b2c3d4-0000-0000-0000-000000000000": { "title": "Corrected Title", "year": 1973 },
  "f0e1d2c3-0000-0000-0000-000000000000": { "hidden": true }
}
```

Any field of an album can be overridden (`title`, `artist`, `year`, `cover`, …). A `cover` override is
marked `coverSource: "manual"`. `hidden: true` drops the album from the catalog (publish with `--prune`
to remove it from Firestore).

## Cover sources (`coverSource`)

`caa` exact cover from the Cover Art Archive by MusicBrainz ID. `caa-release` a specific pressing's
cover when the album itself has none. `deezer` Deezer match accepted only on an exact title and artist
match; the build prints these so they can be eyeballed. `manual` an override.

## Album pages

Every catalog album opens a release page in the app (`src/screens/CatalogAlbumScreen.tsx`): cover, title,
artist, year, label, any best-of lists it came from, an add/remove-from-collection button, and a REVIEWS
section: people write one review per album (`catalog/{id}/reviews/{uid}`, up to 1000 characters), which they can edit or delete. Opened from a
collection cover (yours or someone else's) or from Discover's search ("From the Corners catalog").
After adding albums: `npm run catalog:labels`, `npm run catalog:build`, then Publish in the editor.

## Weekly new releases

Every LP and EP that has been on Discover's weekly new releases belongs in the catalog too (singles and
the best-of albums are left out). After each Thursday's `npm run publish-releases`:

```
npm run catalog:releases -- --dry   # see what's new and how each would match, add nothing
npm run catalog:releases            # match to MusicBrainz, add, look up labels, rebuild albums.json
npm run catalog:publish             # when it looks right (or pass --publish to the first command)
```

It reads the releases from Firestore, matches each the way **Import a list** does (exact MusicBrainz ids,
Cover Art Archive covers), and skips what is already in the catalog (`release-imports.json` remembers which
release became which album, so re-running costs nothing; `--week 2026-11-20` limits it to one week).
One MusicBrainz can't match under the name Discover uses (a different artist credit, say) is added by hand
with Discover's own cover and label, and listed at the end with MusicBrainz's nearest results: check those
in the editor (filter **Added**), and swap in the right MusicBrainz entry with **Delete album** then
**+ Add album** if one fits. Nothing reaches the app until `catalog:publish`.

## Suggestions from the app

People can tap "Suggest for the catalog" on a result in the add-albums search that isn't in the
catalog. Each one is saved at `profiles/{uid}/suggestions/{key}` (private to them; the doc id is the
album's key, so asking twice changes nothing). In the editor, **Suggestions** gathers everyone's with
the admin key, groups repeats ("3 people"), and leaves out what is already in the catalog or that you
chose to **Ignore** (kept in `suggestions-dismissed.json`). **Match these to MusicBrainz** runs the same
matching as Import a list (the cover the sender saw is the fallback); tick the ones to add, Import,
then Publish. Added albums carry no list tag.

## Reports from the app

Reviews of catalog albums, comments on weekly releases and drops have a REPORT link, a message is reported
by holding it, and a person's profile has REPORT @handle (Spam / Harassment or hate / Something else). A report is saved at `profiles/{uid}/reports/{key}`, private to the reporter,
and hides the item for them straight away. In the editor, **Reports** lists each reported item as it
reads now (and notes if it was edited after), with who wrote it and how many people reported it. **Remove**
deletes it for everyone (and the reports about it; not offered for a person, whose account you'd disable in the Firebase console); **Leave it** stops listing it (`reports-dismissed.json`)
but it stays hidden for the people who reported it. Check it now and then: App Review expects reports
to be looked at promptly.
