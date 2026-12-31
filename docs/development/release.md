# Release

A release is the tag `v<version>` (such as `v0.0.14`) on a `master` commit whose CI passed.
Nothing is published to npm: a consumer pins the tag, and the committed `dist/index.js` is what the tag installs.

`.github/workflows/release.yml` triggers on `v*` tags and builds the GitHub Release from the tagged commit.
`manifest/native.json` and `native.json` URLs use `v<version>` for every version; `manifest/speech-assets.json` keeps its
own pinned URLs at `v0.0.0`.

## Prepare it

The version and the changelog section are part of a pull request, not of the tag:

1. Set `package.json`, `package-lock.json` and a new `## [<version>]` section in `CHANGELOG.md` in one
   `chore(release): prepare v<version>` pull request.
2. Merge it when its checks pass.

Only the 0.0.x line releases while the package is 0.x.

## Cut it

On a clean `master`, level with `origin/master` and green in CI, push the `v<version>` tag (such as `v0.0.14`). Only
the release owner cuts and pushes a tag.

## What a tag publishes

`release.yml` calls the org's reusable plugin release workflow, pinned to the commit the repository
reviewed. It checks that the tag is on `master` and names `package.json`'s version, runs `plugin-kit check` against the
committed `dist/`, and publishes:

- the tarball `npm pack` builds;
- `conformance.json`, the redacted `plugin-kit check` report;
- `native.json` and every native program it pins, from the successful native run on the tagged commit;
- `SHA256SUMS`, the digest of each of those files, each named by its bare file name so `sha256sum -c SHA256SUMS` passes in
  the download folder.

The `native` job stages the extra files before any Release exists: it waits for the `native.yml` run on the tagged
commit to finish, for up to forty minutes, requires that it succeeded, checks that its `native.json` names this tag, repository and commit, and verifies `native.json` and every native
program it pins, by its exact name. It uploads them as the `native-files` artifact, and the `release` job passes that name
as the reusable workflow's `extra-artifact`. The reusable workflow copies every file in it into `release/` before it
writes `SHA256SUMS`, refusing a file that would take a name the release already has, and then creates the Release once
from that folder. A tag whose commit has no successful native run is not released: the `native` job fails, so the `release`
job never runs, because a Release without the native files is one `native_install` can only report as missing. Speech files are not staged by this workflow: the release owner's bot carries the pinned speech
engine and model bytes across a re-cut, verified against `manifest/speech-assets.json`.

A host that installs a release keeps nothing when the release carries a file `SHA256SUMS` does not name (metal#452), so
the sums has to cover every asset. The `extra-artifact` input is why there is no second write: the native files are part
of `release/` when the sums is written, so the Release carries one list over all twelve assets, or three, written once
and never replaced. A `verify` job then downloads the finished Release and holds it to the same rule:
`sha256sum -c SHA256SUMS` passes over every asset, every asset but the sums and its signature is named in it, and the
count is twelve or three. `scripts/release-sums.mjs` holds that rule on its own, and `test/unit/release-sums.test.ts`
holds it on a twelve-file release.

## What a consumer installs

```sh
opencode plugin add github:we-the-rebel-alliance/utilities-plugin#v0.0.14
```

A release tree has no `manifest/native.json`, so an accepted `native_install` fetches `native.json` from the
`v<version>` release, checks it with the same parser and caches it under `<cacheRoot>/native/<tag>/native.json`.
Reads and planning reads never fetch or write that cache, so declining or merely previewing installs downloads nothing.
When the release has no `native.json`, the fetch is a clean `NATIVE_MANIFEST_MISSING` refusal with the install step. The
committed `manifest/speech-assets.json` keeps its pinned URLs at `v0.0.0`.

## A re-cut

A release that has to be cut again follows the same steps with a new version. The speech files are the one difference:
the release owner's bot carries them across the re-cut, verified against the committed hashes.
