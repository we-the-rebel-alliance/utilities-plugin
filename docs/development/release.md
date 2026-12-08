# Release

A release is the tag `v<version>` on a `master` commit whose CI passed. Nothing is published to npm: a consumer pins the
tag, and the committed `dist/index.js` is what the tag installs.

## Prepare it

The version and the changelog section are part of a pull request, not of the tag:

1. Set `package.json`, `package-lock.json` and a new `## [<version>]` section in `CHANGELOG.md` in one
   `chore(release): prepare v<version>` pull request.
2. Merge it when its checks pass.

Only the 0.0.x line releases while the package is 0.x.

## Cut it

On a clean `master`, level with `origin/master` and green in CI, the owner runs:

```sh
npx plugin-kit release 0.0.9
```

The command checks the tree, the version, the changelog section and the gate, and creates one annotated tag locally. It
never writes a release file, never pushes and never publishes. The owner pushes the tag:

```sh
git push origin v0.0.9
```

## What the tag publishes

`release.yml` calls the org's reusable plugin release workflow, pinned to the commit the repository reviewed. It checks
that the tag is on `master` and names `package.json`'s version, runs `plugin-kit check` against the committed `dist/`,
and publishes:

- the tarball `npm pack` builds;
- `conformance.json`, the redacted `plugin-kit check` report;
- `SHA256SUMS`, the tarball's and the report's digests, each named by its bare file name so `sha256sum -c SHA256SUMS`
  passes in the download folder.

The `native` job stages the extra files before any Release exists: it finds the successful `native.yml` run on the tagged
commit, checks that its `native.json` names this tag, repository and commit, and verifies `native.json` and every native
program it pins, by its exact name. The reusable workflow then creates the Release, and the `attach` job adds exactly
those staged files. A tag whose commit has no successful native run publishes only the tarball, the report and
`SHA256SUMS`. Speech files are not attached by this workflow: the release owner's bot carries the pinned speech engine
and model bytes across a re-cut, verified against `manifest/speech-assets.json`.

A host that installs a release keeps nothing when the release carries a file `SHA256SUMS` does not name
(metal#452), so the sums has to cover every asset, not only the two the reusable workflow writes it for. The `attach` job
therefore finishes the list after it adds the native files: it downloads the published files into one folder, checks them
against the sums it finds, copies `native.json` and the programs the manifest names in beside them by bare file name,
and rewrites `SHA256SUMS` with `scripts/release-sums.mjs`. The file is sorted byte order, one bare name per line, and it
carries no entry for itself or for its signature. `gh release upload --clobber` replaces the two-file list, so the sums
grows to all twelve assets at once. A `verify` job then downloads the finished Release and holds it to the same rule:
`sha256sum -c SHA256SUMS` passes over every asset, every asset but the sums and its signature is named in it, and the
count is twelve or three.

## What a consumer installs

```sh
opencode plugin add github:we-the-rebel-alliance/utilities-plugin#v0.0.9
```

A tag's tree has no `manifest/native.json`, so `native_install` reads `native.json` from the release, checks it with the
same parser and caches it under `<cacheRoot>/native/<tag>/native.json`. A missing or invalid file is a clean
`NATIVE_FILES_MISSING` or `CONTRACT_MISMATCH` refusal with the install step.

## A re-cut

A release that has to be cut again follows the same steps with a new version. The speech files are the one difference:
the release owner's bot carries them across the re-cut, verified against the committed hashes.
