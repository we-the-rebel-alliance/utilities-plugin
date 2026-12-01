# CI

Four workflows, all in `.github/workflows`. The jobs that run on the org's fleet ask for `boxd-public` by name. The two
Linux arm64 builds and the two macOS builds stay on GitHub's hosted runners, because the org's fleet has no arm64
machine and no macOS host.

## `ci.yml`

| Job | Does |
|---|---|
| `docs` | Builds the site with the pinned tools and `mkdocs build --strict`, so a page the nav does not name or a link that resolves nowhere fails the check. |
| `ci` | The one required check. It needs `docs`, and it runs the gate: `npm ci --ignore-scripts`, the bundle diff, the strict native build, then `npm run check`. |

`ci` runs even when `docs` failed (`if: ${{ !cancelled() }}`) and tests its result first, so the required check is red
rather than absent. [Testing](testing.md) lists what the gate runs.

## `native.yml`

Builds the `time-keep` and `weather-signal` programs, the speech engine, and the release files, on every push to
`master` and on a manual run. Each platform builds on its own runner: Linux x64 and arm64 in an Ubuntu 22.04 container
for the programs and Ubuntu 24.04 for the speech engine, and macOS on `macos-26` and `macos-26-intel`. One merge job then
checks every Linux binary against its glibc floor, gzips the programs, writes `manifest/native.json` from the same bytes,
attests the files and uploads them. It publishes nothing: the release job reads this run's artifacts.

## `release.yml`

Runs on a `v*` tag. It checks that the tag names `package.json`'s version, runs the gate again with the strict native
build, finds the successful `native.yml` run on the tagged commit, and takes that run's `native.json` and pinned programs.
It then packs the tarball, records the conformance report, writes `SHA256SUMS`, checks the files against it, and creates
the GitHub Release. Each sum names its file by bare name, so the check also passes in a folder a person downloads. A tag
whose commit has no successful native run attaches the tarball, the conformance report and `SHA256SUMS` only.
[Release](release.md) has the steps a person runs.

## `docs.yml`

Builds the site on every push to `master` and on a manual run, and deploys it to GitHub Pages. The deploy job carries
`if: github.event_name == 'push' && github.ref == 'refs/heads/master'`, so a pull request, or a manual run from another
branch, builds and stops.

## Locally

```sh
npm ci --ignore-scripts
npm run check
python3 -m venv .venv && .venv/bin/pip install -r docs/requirements.txt
.venv/bin/mkdocs build --strict
```
