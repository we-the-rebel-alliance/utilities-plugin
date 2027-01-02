# CI

Four workflows, all in `.github/workflows`. A job that runs on the org's fleet asks for `boxd-public` by name, never a
matrix variable. Decision 0058 fixes how the org's reusable workflows are called: a CI-class workflow follows `master`,
so a standards fix inherits, and a release-class workflow pins the commit this repository reviewed, so a release changes
only when this repository says so.

The two Linux arm64 builds cross-build inside the same pinned containers as the x64 builds. The two macOS builds stay
on GitHub's hosted runners, in jobs of their own, because the org's fleet has no macOS host.

## `ci.yml`

| Job | Does |
|---|---|
| `plugin` | Calls `reusable-plugin-ci.yml` at `master` with `opencode-version: "2.6.7"`: lint, typecheck, the committed `dist/` the sources produce, the tests, `plugin-kit check`, the generated docs check, the docs site with `mkdocs build --strict`, actionlint, and the OpenCode 2.6.7 install smoke test. |
| `brand` | Runs `scripts/brand-guard.mjs --self-test`, then `scripts/brand-guard.mjs`: no product brand in the runtime code, and no allowlist entry the tree no longer writes. |
| `native` | This repository's own job: the strict native build, then `npm run check` with the real `time-keep` and `weather-signal` programs, the pack test and the recorded conformance fixture. |
| `repo-check` | Calls `reusable-repository-check-v2.yml` pinned at `1d5cdcc4ce63e6419b3a53ed2f0ce13aa1f173d1` with `kind: plugin` and the same `scripts_ref`, plus built-site asset and `llms.txt` checks: the README's sections and managed header, the `AGENTS.md` baseline and its budget, CODEOWNERS, the docs' OpenMono pins, the workflow pins and runner labels, and the house style. |
| `ci` | The one required check. It needs `plugin`, `native`, `brand` and `repo-check`, runs however they ended (`if: always()`), and fails unless each result is `success`. |

A called workflow's checks report as `<caller> / <callee>`, so the calling job is `plugin`, never `ci`: the check the
organisation's ruleset requires is named exactly `ci`, and that is the last job.

The runner's egress signs TLS with a certificate of its own, and Node trusts only its bundled roots, so a workflow that
runs an action on our runners sets `NODE_EXTRA_CA_CERTS` to the runner's CA bundle: `ci.yml`, `release.yml` and
`native.yml` do, at workflow level. `docs.yml` runs no action of its own, so it sets nothing: the Pages actions run
inside `reusable-docs-publish.yml`, which carries the bundle for its own jobs, and a caller's `env` never reaches a
called workflow, so an `env` in the caller would be a no-op. The `native` job of `ci.yml` uses the Bun the runner carries
when it is 1.4.5 or newer, and installs `bun-v1.4.5` from bun.sh otherwise.

## `native.yml`

Builds the `time-keep` and `weather-signal` programs, the speech engine, and the release files, on every push to
`master` and on a manual run. The Linux job asks for `boxd-public` by name, never a matrix variable: x64 and arm64 in an
Ubuntu 22.04 container for the programs and Ubuntu 24.04 for the speech engine, all four rows cross-building inside the
same pinned images. The two macOS builds are two jobs of their own, one per hosted label, `macos-26` for darwin-arm64
and `macos-15-intel` for darwin-x64, because a hosted label is a runner and only one row uses each. darwin-x64 has no
speech engine: ONNX Runtime ships no prebuilt static library for x86_64-apple-darwin, so its staging copies the programs
and takes the engine only if the build produced one. The arm64 rows cross-build with the containers' aarch64 cross
compiler, which links against that release's glibc, so each binary keeps its floor; the job needs no emulation on the
runner.

The runner's egress signs `github.com` with a certificate the runner trusts and a fresh image does not, so every Linux
row mounts the runner's trust store and the prerequisites step appends it to the image's bundle before `checkout` runs.
Without that, `checkout` and every later fetch inside the container fail with `server certificate verification failed.
CAfile: none CRLfile: none`. One merge job then checks every Linux binary's
machine and glibc floor, gzips the programs, writes `manifest/native.json` from the same bytes, attests the files and
uploads them. It publishes nothing: the release job reads this run's artifacts.

## `release.yml`

Runs on a `v*` tag. `manifest/speech-assets.json` keeps its own `v0.0.0` pins. `release` calls
`reusable-plugin-release.yml` at
`64850cb36b2609c4b3a5b31053497585c420ce78`, the commit this repository reviewed, which checks that the tag is on `master` and names
`package.json`'s version, runs `plugin-kit check` against the committed `dist/`, packs the tarball, copies in the files of
the `extra-artifact` the caller names, writes bare-name `SHA256SUMS` once over every file in `release/`, checks them
against it and creates the GitHub Release. `native`, which runs before the Release exists, stages the successful
`native.yml` run on the tagged commit, its `native.json` and the programs it pins, each verified against the manifest and
attested by the run, and uploads them as `native-files`; the `release` job passes that name on. `native` waits for the run on the tagged commit and fails unless it succeeded.
Nothing uploads an asset after the Release exists, so no published file is ever replaced and there is no `--clobber`.
`verify` then downloads every published asset and holds it to the rule a host applies: each file but `SHA256SUMS` and
`SHA256SUMS.minisig` is named in the sums, `sha256sum -c SHA256SUMS` passes over all of them, and the count is twelve, or
three. A tag whose commit has no successful native run is not released.
[Release](release.md) has the steps a person runs.

## `docs.yml`

Builds the site on every push to `master` and on a manual run through `reusable-docs-publish.yml` at the commit this
repository reviewed, and deploys it to
GitHub Pages. The deploy job carries `if: github.event_name == 'push' && github.ref == 'refs/heads/master'`, so a pull
request, or a manual run from another branch, builds and stops. The calling job grants `contents: read` beside
`pages: write` and `id-token: write`: a calling job's permissions replace the workflow's, and the called workflow needs
to read the repository. The reusable workflow carries the `pages` concurrency group and this file declares none, because
a caller that repeats the group deadlocks the run. This workflow runs no action of its own, so it needs no
`NODE_EXTRA_CA_CERTS`: the Pages actions run inside `reusable-docs-publish.yml`, which carries the runner's CA bundle
for its own jobs.

## Locally

```sh
npm ci --ignore-scripts
npm run check
python3 -m venv .venv && .venv/bin/pip install -r docs/requirements.txt
.venv/bin/mkdocs build --strict
```

`npm run lint` is Biome 2.6.9 with `biome.json`. actionlint 1.7.12 reads `.github/actionlint.yaml` for the org's runner
labels.
