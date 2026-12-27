// Writes manifest/speech-assets.json from a folder of the speech release files. A maintainer command: build, pack and release
// never run it, and the committed manifest is pinned by test/unit/speech-manifest.test.ts.
//   npm run speech:manifest -- --from <folder> [--tag <tag>]
// The folder holds the speech engine of each platform that has one (utilities-speech-<platform>) and the four models, under
// their release names. Each model must match native/model-sources.json; each engine's size and sha256 are read from its
// file. Speech assets have their own URL pins in this manifest, independent of the native programs' tag; the committed
// manifest is never rewritten by build, pack or release.
// The committed manifest keeps the legacy v* pins for the already released files. In a beta tree (`0.0.N-beta` or `0.0.N-beta.M`), the
// default target is the legacy tag already named by the committed manifest, so regenerating from those files reproduces
// the legacy pins and never maps them to a beta tag. Pass `--tag beta-v0.0.N` explicitly to write staged beta pins for
// beta release files; that tag is staged-only verification and publishes nothing while release.yml remains the historic
// v* workflow. Review the diff before committing it.
import { createHash } from 'node:crypto';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PLATFORMS } from '../src/domain/contract.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (name) => { const at = args.indexOf(name); return at < 0 ? undefined : args[at + 1]; };
const from = flag('--from');
if (!from) throw new Error('usage: npm run speech:manifest -- --from <folder of the speech release files> [--tag <tag>]');

const json = async (path) => JSON.parse(await readFile(resolve(root, path), 'utf8'));
const { version } = await json('package.json');
const BETA = /^(0\.0\.(?:0|[1-9][0-9]*))-beta(?:\.[1-9][0-9]*)?$/;
const LEGACY_TAG = /^v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const STAGED_TAG = /^beta-v0\.0\.(0|[1-9][0-9]*)$/;
const legacyTag = (tag) => typeof tag === 'string' && LEGACY_TAG.test(tag) && !tag.includes('-beta');
const beta = BETA.exec(version);
if (version.includes('-beta') && !beta) {
  throw new Error(`package.json version ${version} is not of the form 0.0.N-beta or 0.0.N-beta.M`);
}
const RELEASE_BASE = (tag) => `https://github.com/we-the-rebel-alliance/utilities-plugin/releases/download/${tag}/`;
const legacyTagFromManifest = async () => {
  const existing = await json('manifest/speech-assets.json').catch(() => undefined);
  if (!existing) return undefined;
  const assets = [...Object.values(existing.engines ?? {}), ...Object.values(existing.models ?? {})];
  const urls = assets.map((asset) => asset?.url).filter((url) => typeof url === 'string');
  const first = urls[0];
  if (first === undefined) return undefined;
  const tag = first.split('/releases/download/')[1]?.split('/')[0];
  if (!legacyTag(tag) || !urls.every((url) => url.startsWith(RELEASE_BASE(tag)))) return undefined;
  return tag;
};
let TAG = flag('--tag');
if (args.includes('--tag') && TAG === undefined) throw new Error('--tag needs a legacy v<version> or staged beta-v0.0.N tag');
if (TAG !== undefined) {
  if (!legacyTag(TAG) && !STAGED_TAG.test(TAG)) {
    throw new Error('--tag must be a legacy v<version> tag or the exact staged beta-v0.0.N tag');
  }
  const staged = STAGED_TAG.exec(TAG);
  if (staged && (beta === null || beta[1] !== `0.0.${staged[1]}`)) {
    throw new Error(`--tag ${TAG} does not match package version ${version}`);
  }
} else if (beta !== null) {
  TAG = await legacyTagFromManifest();
  if (TAG === undefined) {
    throw new Error('the committed speech manifest names no legacy tag; pass --tag beta-v0.0.N to stage the beta pins explicitly');
  }
} else {
  TAG = `v${version}`;
}
const { assets: models } = await json('native/model-sources.json');
const RELEASE = (name) => `https://github.com/we-the-rebel-alliance/utilities-plugin/releases/download/${TAG}/${name}`;
const ROLES = ['tiny-q5_1', 'kitten-model', 'kitten-voices', 'kitten-config'];

/** The size and SHA-256 of one file. A missing file is an error: the manifest names only files that exist. */
async function info(name) {
  const bytes = await readFile(join(from, name));
  return { bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
}
const asset = (name, found) => ({ name, url: RELEASE(name), sha256: found.sha256, bytes: found.bytes });

const engines = {};
for (const platform of Object.keys(PLATFORMS)) {
  const name = `utilities-speech-${platform}`;
  const present = await stat(join(from, name)).then((entry) => entry.isFile(), () => false);
  if (present) engines[platform] = asset(name, await info(name));
}

const roles = {};
for (const model of models) {
  const found = await info(model.name);
  if (found.sha256 !== model.sha256 || found.bytes !== model.bytes) {
    throw new Error(`${model.name} does not match native/model-sources.json`);
  }
  roles[model.role] = asset(model.name, found);
}
for (const role of ROLES) if (!roles[role]) throw new Error(`native/model-sources.json has no model for ${role}`);

const manifest = { engines, models: Object.fromEntries(ROLES.map((role) => [role, roles[role]])) };
await writeFile(resolve(root, 'manifest/speech-assets.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`wrote manifest/speech-assets.json: ${Object.keys(engines).length} engines and ${ROLES.length} models at ${TAG}`);
