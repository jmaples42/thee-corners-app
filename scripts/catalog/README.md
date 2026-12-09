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
```

| File | What it is |
| --- | --- |
| `albums.auto.json` | What the build found, before any hand fix. Generated and committed. |
| `albums.json` | `albums.auto.json` with `overrides.json` laid over it: what gets published. Generated; don't hand-edit. |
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
