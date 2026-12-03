// Fails if a built binary has the wrong architecture or links anything outside the operating system. Such a change
// needs a reviewed bundling recipe, not a PATH or Homebrew fallback. Prints each binary's machine and minimum OS;
// writes nothing.
// Usage:
//   node scripts/native-closure.mjs <platform> <binary>...            machine, libraries, and the glibc floor printed
//   node scripts/native-closure.mjs --floors <platform> <binary>...   also refuses a Linux binary above its floor
// The floors are GLIBC_FLOORS in src/domain/contract.ts: 2.34 for time-keep and weather-signal (built on Ubuntu 22.04),
// 2.39 for the speech engine (built on Ubuntu 24.04). A binary's floor is the newest GLIBC_ version it requires.
// A Linux binary is read with readelf, which names the machine of an ELF of any architecture: a cross build is checked
// on the runner that built it, and the release-files job checks the arm64 binaries on an x86-64 runner.
import { execFileSync } from 'node:child_process';
import { basename } from 'node:path';
import { GLIBC_FLOORS, PLATFORMS } from '../src/domain/contract.ts';
const args=process.argv.slice(2);
const mode=args[0]==='--floors' ? args.shift() : undefined;
const [platform,...binaries]=args;
const run=(command,args)=>execFileSync(command,args,{encoding:'utf8',maxBuffer:64*1024*1024});
// Mach-O: lipo architecture. ELF: the Machine readelf reports.
const MACHINE=Object.fromEntries(Object.entries(PLATFORMS).map(([platform,p])=>[platform,p.machine]));
// glibc and the GCC runtimes that every glibc distribution ships. ONNX Runtime needs libstdc++ on Linux.
const LINUX=new Set(['libc.so.6','libm.so.6','libpthread.so.0','libdl.so.2','librt.so.1','libgcc_s.so.1','libstdc++.so.6','ld-linux-x86-64.so.2','ld-linux-aarch64.so.1']);
if(!MACHINE[platform] || !binaries.length)throw new Error('usage: native-closure.mjs [--floors] <platform> <binary>...');
const version=v=>v.split('.').map(Number);
const newer=(a,b)=>{const x=version(a),y=version(b);for(let i=0;i<Math.max(x.length,y.length);i++)if((x[i]??0)!==(y[i]??0))return (x[i]??0)>(y[i]??0);return false;};

/** The ELF's class, endianness and machine, as readelf names them. */
function elfOf(binary) {
  const header=run('readelf',['-h',binary]);
  const machine=header.match(/^\s*Machine:\s+(.+?)\s*$/m)?.[1];
  const size=header.match(/^\s*Class:\s+ELF(\d+)\s*$/m)?.[1];
  const endian=header.match(/^\s*Data:\s+.*?\b(little|big) endian\s*$/m)?.[1];
  if(!machine || !size || !endian)throw new Error(`${basename(binary)}: readelf prints no ELF header`);
  return { machine, size, endian };
}

/** The newest GLIBC_ version the binary requires, from its version needs (readelf reads an ELF of any architecture). */
function glibcOf(binary) {
  const needs=run('readelf',['-V','-W',binary]);
  return [...needs.matchAll(/\bName: GLIBC_(\d+(?:\.\d+)+)\b/g)].map(m=>m[1]).reduce((a,b)=>newer(b,a)?b:a,'2.0');
}

/** The floor a release binary must meet: the speech engine's, or the program's own. */
function floorOf(name) {
  const key=name.startsWith('utilities-speech-') ? 'utilities-speech' : name;
  const floor=GLIBC_FLOORS[key];
  if(!floor)throw new Error(`${name}: no glibc floor in GLIBC_FLOORS`);
  return floor;
}

/** Refuses a binary above its floor, under --floors; otherwise only names it. */
function checkFloor(name,glibc) {
  if(!mode)return '';
  const floor=floorOf(name);
  if(newer(glibc,floor))throw new Error(`${name}: requires glibc ${glibc}, above its floor ${floor}; build it on a runner with glibc ${floor}`);
  return ` (floor ${floor})`;
}

for(const binary of binaries) {
  const name=basename(binary);
  if(platform.startsWith('darwin-')) {
    const architecture=run('lipo',['-archs',binary]).trim();
    if(architecture!==MACHINE[platform])throw new Error(`${name}: architecture ${architecture}, expected ${MACHINE[platform]}`);
    for(const line of run('otool',['-L',binary]).trim().split('\n').slice(1)) {
      const dependency=line.trim().split(' (')[0];
      if(!dependency.startsWith('/usr/lib/') && !dependency.startsWith('/System/Library/Frameworks/'))throw new Error(`${name}: links ${dependency}, which macOS does not provide`);
    }
    const minimum=run('otool',['-l',binary]).match(/\bminos\s+(\S+)/)?.[1];
    if(!minimum)throw new Error(`${name}: no Mach-O platform load command`);
    console.log(`${name}: ${architecture}, macOS ${minimum} or later, system libraries only`);
  } else {
    const elf=elfOf(binary);
    if(elf.size!=='64' || elf.endian!=='little' || elf.machine!==MACHINE[platform])throw new Error(`${name}: ${elf.size}-bit ${elf.endian} ${elf.machine}, expected a 64-bit little-endian ${MACHINE[platform]}`);
    for(const [,dependency] of run('readelf',['-d',binary]).matchAll(/\(NEEDED\).*\[([^\]]+)\]/g)) {
      if(!LINUX.has(dependency))throw new Error(`${name}: links ${dependency}, which a glibc system does not provide`);
    }
    const glibc=glibcOf(binary);
    console.log(`${name}: ${elf.machine}, glibc ${glibc} or later${checkFloor(name,glibc)}, system libraries only`);
  }
}
