#!/bin/bash
# Builds the native files for one platform from pinned sources. Developer and release use only; nothing runs on install.
#   time-keep, weather-signal -> build/native/<platform>/, with its NOTICE
#   the speech engine         -> build/speech-assets/utilities-speech-<platform>, where ONNX Runtime allows one
#   the pinned models         -> build/speech-assets/, on every platform
# Then it regenerates manifest/native.json from the files present. manifest/speech-assets.json is committed; only the
# maintainer command `npm run speech:manifest` writes it. All of these are
# build outputs, never committed.
#
# Usage: [NATIVE_BUILD_ROOT=<directory>] scripts/native-build.sh [<platform>] [--no-speech | --speech-only] [--floors]
# --no-speech builds the programs only, and --speech-only the speech engine only: the release builds the programs on
# Ubuntu 22.04 and the engine on Ubuntu 24.04, and its assemble job merges them (GLIBC_FLOORS in src/domain/contract.ts).
# --speech-only stops after the engine's closure check: the notices, the manifests and the input record need the
# programs too. --floors refuses a Linux binary that requires a newer glibc than its floor.
# NATIVE_BUILD_ROOT holds the source checkouts and cargo's target directory, so later builds are incremental. It
# defaults to a folder in the user cache and must be outside the repository.
# <platform> defaults to this machine. Building for another platform adds its Rust target and needs a cross linker: on
# x86-64, linux-arm64-gnu builds with Ubuntu's aarch64-linux-gnu cross compiler (gcc-aarch64-linux-gnu,
# g++-aarch64-linux-gnu and libc6-dev-arm64-cross). NATIVE_CARGO=zigbuild with cargo-zigbuild sets its own. darwin-x64
# has no speech engine, because ONNX Runtime has no prebuilt static library for it (native/onnx-provenance.json).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd -P)"
NATIVE_BUILD_ROOT="${NATIVE_BUILD_ROOT:-${XDG_CACHE_HOME:-$HOME/.cache}/utilities-native-build}"
# The platform table is PLATFORMS in src/domain/contract.ts; node reads it (Node 24 strips the types).
platforms() { node --input-type=module -e 'const [root, key, field] = process.argv.slice(1), { PLATFORMS } = await import(`${root}/src/domain/contract.ts`); console.log(key ? PLATFORMS[key]?.[field] ?? "" : Object.keys(PLATFORMS).join(" "))' "$ROOT" "$@"; }
PLATFORM="$(node -p "process.platform === 'linux' ? 'linux-' + process.arch + '-gnu' : process.platform + '-' + process.arch")"
ALL="$(platforms)"
KNOWN=" $ALL "
SPEECH=1 PROGRAMS=1 FLOORS=()
for arg; do
  case "$arg" in
    --no-speech) SPEECH=0 ;;
    --speech-only) PROGRAMS=0 ;;
    --floors) FLOORS=(--floors) ;;
    *) if [[ "$KNOWN" == *" $arg "* ]]; then PLATFORM="$arg"; else echo "usage: native-build.sh [${ALL// /|}] [--no-speech | --speech-only] [--floors]" >&2; exit 2; fi ;;
  esac
done
(( SPEECH || PROGRAMS )) || { echo '--no-speech and --speech-only together build nothing' >&2; exit 2; }
TARGET="$(platforms "$PLATFORM" triple)"
[[ -n "$TARGET" ]] || { echo "There is no native build for $(uname -s)-$(uname -m)." >&2; exit 2; }
if [[ "$(uname -s)" == Linux && "$PLATFORM" == linux-* ]] && ! getconf GNU_LIBC_VERSION >/dev/null 2>&1; then
  echo 'The Linux builds target glibc; build them on a glibc system.' >&2; exit 1
fi
mkdir -p "$NATIVE_BUILD_ROOT"
NATIVE_BUILD_ROOT="$(cd "$NATIVE_BUILD_ROOT" && pwd -P)"
case "$NATIVE_BUILD_ROOT" in "$ROOT"|"$ROOT"/*) echo 'NATIVE_BUILD_ROOT must be outside the repository' >&2; exit 1 ;; esac
# Cargo creates its home on first use, but a rustup installed by a package manager may not have created it yet.
mkdir -p "${CARGO_HOME:-$HOME/.cargo}"
CARGO_HOME_DIR="$(cd "${CARGO_HOME:-$HOME/.cargo}" && pwd -P)"
case "$ROOT$NATIVE_BUILD_ROOT$CARGO_HOME_DIR" in *[[:space:]]*) echo 'The repository, NATIVE_BUILD_ROOT and CARGO_HOME paths must not contain spaces' >&2; exit 1 ;; esac

json() { node -p "JSON.parse(require('fs').readFileSync(process.argv[1], 'utf8'))$2 ?? ''" "$1"; }
RUST="$(json "$ROOT/native/sources.json" .rust)"
if ! command -v rustup >/dev/null 2>&1 || ! rustup run "$RUST" cargo --version >/dev/null 2>&1; then
  echo "npm run native:build needs the Rust $RUST toolchain. Install rustup (https://rustup.rs), then run: rustup toolchain install $RUST" >&2
  exit 1
fi
CARGO="${NATIVE_CARGO:-build}"
PKG="$ROOT/build/native/$PLATFORM"

# A cross build: the target's standard library and, on Linux, the cross compiler that links for it. The pinned Ubuntu
# containers install gcc-aarch64-linux-gnu, g++-aarch64-linux-gnu and libc6-dev-arm64-cross, whose compiler links
# against that release's glibc, so the binary keeps the floor. cc-rs, and so CMake and whisper.cpp's build, finds that
# compiler from the target triple itself; cargo needs its linker named.
CPU="$(platforms "$PLATFORM" cpu)"
case "$(uname -m)" in x86_64) HOST_CPU=x64 ;; aarch64) HOST_CPU=arm64 ;; *) HOST_CPU="$(uname -m)" ;; esac
if [[ "$PLATFORM" == linux-* && "$CPU" != "$HOST_CPU" ]]; then
  case "$PLATFORM" in
    linux-arm64-gnu)
      CROSS=aarch64-linux-gnu
      if ! command -v "$CROSS-gcc" >/dev/null 2>&1 || ! command -v "$CROSS-g++" >/dev/null 2>&1; then
        echo "Cross-building $PLATFORM from $HOST_CPU needs the $CROSS cross compiler: install gcc-$CROSS, g++-$CROSS and libc6-dev-arm64-cross." >&2
        exit 1
      fi
      TARGET_KEY="$(tr '[:lower:]-' '[:upper:]_' <<<"$TARGET")"
      export "CARGO_TARGET_${TARGET_KEY}_LINKER=$CROSS-gcc"
      # rustup carries the standard library, which cargo will not build the target without.
      rustup target add --toolchain "$RUST" "$TARGET"
      ;;
    *) echo "There is no cross compiler for $PLATFORM from $HOST_CPU: build it on its own machine." >&2; exit 1 ;;
  esac
fi

unset ORT_LIB_PATH ORT_LIB_LOCATION ORT_PREFER_DYNAMIC_LINK ORT_LIB_PROFILE ORT_LIB_NAME ORT_SKIP_DOWNLOAD ORT_OFFLINE
unset RUSTFLAGS CARGO_ENCODED_RUSTFLAGS CFLAGS CXXFLAGS CPPFLAGS LDFLAGS
# whisper-rs-sys passes GGML_* to whisper.cpp's CMake: portable CPU code, and no ccache or sccache found on PATH.
export CARGO_BUILD_JOBS="${CARGO_BUILD_JOBS:-4}" CARGO_TARGET_DIR="$NATIVE_BUILD_ROOT/target" GGML_NATIVE=OFF GGML_CCACHE=OFF
[[ "$PLATFORM" != darwin-* ]] || export MACOSX_DEPLOYMENT_TARGET=14.0
# No builder path reaches a binary: Rust source paths and C/C++ __FILE__ strings are rewritten to fixed prefixes.
RUSTFLAGS='' CFLAGS=''
for map in "$CARGO_HOME_DIR=/cargo" "$NATIVE_BUILD_ROOT=/build" "$ROOT=/utilities"; do
  RUSTFLAGS+=" --remap-path-prefix=$map" CFLAGS+=" -ffile-prefix-map=$map"
done
RUSTFLAGS="${RUSTFLAGS# }" CFLAGS="${CFLAGS# }"
export RUSTFLAGS CFLAGS CXXFLAGS="$CFLAGS"
cargo_build() { cargo "+$RUST" "$CARGO" --locked --release --target "$TARGET" --manifest-path "$1"; }

built=()
for name in time-keep weather-signal; do
  (( PROGRAMS )) || break
  repo="$(json "$ROOT/native/sources.json" ".binaries['$name'].repo")"
  commit="$(json "$ROOT/native/sources.json" ".binaries['$name'].commit")"
  dir="$NATIVE_BUILD_ROOT/src/$name"
  if [[ ! -d "$dir/.git" ]]; then
    git init -q "$dir"
    git -C "$dir" remote add origin "$repo"
    git -C "$dir" fetch -q --depth=1 origin "$commit"
    git -C "$dir" checkout -q --detach FETCH_HEAD
  fi
  [[ "$(git -C "$dir" rev-parse HEAD)" == "$commit" ]] || { echo "$name: the checkout is not at $commit" >&2; exit 1; }
  [[ -z "$(git -C "$dir" status --porcelain --untracked-files=no)" ]] || { echo "$name: the checkout has local changes" >&2; exit 1; }
  cmp -s "$dir/Cargo.lock" "$ROOT/native/locks/$name.Cargo.lock" || { echo "$name: Cargo.lock differs from native/locks/$name.Cargo.lock" >&2; exit 1; }
  cmp -s "$dir/LICENSE" "$ROOT/licenses/upstream/$name-MIT.txt" || { echo "$name: LICENSE differs from licenses/upstream/$name-MIT.txt" >&2; exit 1; }
  cargo_build "$dir/Cargo.toml"
  mkdir -p "$PKG"
  install -m 0755 "$CARGO_TARGET_DIR/$TARGET/release/$name" "$PKG/$name"
  built+=("$PKG/$name")
done

speech=()
if (( SPEECH )) && [[ -z "$(json "$ROOT/native/onnx-provenance.json" ".distributions['$TARGET']?.url")" ]]; then
  echo "$PLATFORM has no speech engine: ONNX Runtime has no prebuilt static library for $TARGET."
  (( PROGRAMS )) || { echo "--speech-only: $PLATFORM has no speech engine to build" >&2; exit 1; }
elif (( SPEECH )); then
  node "$ROOT/scripts/native-onnx.mjs" "$TARGET" "$NATIVE_BUILD_ROOT/onnx/$TARGET"
  ORT_LIB_PATH="$NATIVE_BUILD_ROOT/onnx/$TARGET" ORT_SKIP_DOWNLOAD=1 cargo_build "$ROOT/native/speech-bridge/Cargo.toml"
  mkdir -p "$ROOT/build/speech-assets"
  install -m 0755 "$CARGO_TARGET_DIR/$TARGET/release/utilities-speech" "$ROOT/build/speech-assets/utilities-speech-$PLATFORM"
  speech=(--speech)
  built+=("$ROOT/build/speech-assets/utilities-speech-$PLATFORM")
fi
if (( ! PROGRAMS )); then
  node "$ROOT/scripts/native-closure.mjs" ${FLOORS[@]+"${FLOORS[@]}"} "$PLATFORM" "${built[@]}"
  exit 0
fi
# The models are the same on every platform, and manifest/speech-assets.json lists them, so fetch them even where
# there is no engine.
node "$ROOT/scripts/native-models.mjs"

node "$ROOT/scripts/native-closure.mjs" ${FLOORS[@]+"${FLOORS[@]}"} "$PLATFORM" "${built[@]}"
node "$ROOT/scripts/native-notices.mjs" "$PLATFORM" "$NATIVE_BUILD_ROOT/src" ${speech[@]+"${speech[@]}"}
node "$ROOT/scripts/native-files.mjs"
node "$ROOT/scripts/native-ensure.mjs" --record "$PLATFORM"
