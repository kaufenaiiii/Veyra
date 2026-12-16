#!/usr/bin/env bash
# Baut Veyras schlankes FFmpeg (ffmpeg.exe + ffprobe.exe für Windows x64) und sammelt dabei
# ALLE verwendeten Quellen: FFmpeg, x264, dav1d, zlib, AMF-Header und die Quellen der
# Windows-Laufzeitteile aus dem Compiler (mingw-w64, GCC). Gedacht für Ubuntu 24.04
# (GitHub Actions, siehe .github/workflows/ffmpeg-build.yml).
#
# Ergebnis:
#   $OUT/bin      ffmpeg.exe, ffprobe.exe, Lizenztexte, BUILDINFO.txt, SHA256SUMS.txt
#   $OUT/sources  alle Quellarchive, Bauanleitung, Toolchain-Quellen, SHA256SUMS.txt
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
# shellcheck source=versions.env
source "$HERE/versions.env"

WORK="${WORK:-$PWD/ffbuild-work}"
OUT="${OUT:-$PWD/ffbuild-out}"
HOST=x86_64-w64-mingw32
CC="$HOST-gcc-win32"
PREFIX="$WORK/prefix"
SRC="$OUT/sources"
BIN="$OUT/bin"
JOBS="$(nproc)"

rm -rf "$WORK" "$OUT"
mkdir -p "$WORK/build" "$PREFIX/include" "$PREFIX/lib/pkgconfig" "$SRC/toolchain" "$SRC/build-recipe" "$BIN/licenses"
export PKG_CONFIG_LIBDIR="$PREFIX/lib/pkgconfig"
export PKG_CONFIG_PATH=""

log() { printf '\n=== %s ===\n' "$*"; }

# ---------------------------------------------------------------- Werkzeug prüfen
log "Compiler"
"$CC" -v 2>&1 | tee "$WORK/cc-version.txt"
grep -q 'Thread model: win32' "$WORK/cc-version.txt" || { echo "Erwartet: Thread-Modell win32 (ohne winpthreads)"; exit 1; }

# ---------------------------------------------------------------- Quellen holen und prüfen
fetch() { # url datei sha256
  curl -fsSL --retry 5 -o "$SRC/$2" "$1"
  echo "$3  $SRC/$2" | sha256sum -c -
}
gpg_verify() { # datei signatur fingerprint
  local home="$WORK/gnupg"
  mkdir -p "$home" && chmod 700 "$home"
  curl -fsSL --retry 5 "https://keyserver.ubuntu.com/pks/lookup?op=get&options=mr&search=0x$3" -o "$WORK/key-$3.asc"
  GNUPGHOME="$home" gpg --batch --quiet --import "$WORK/key-$3.asc"
  GNUPGHOME="$home" gpg --batch --status-fd 1 --verify "$2" "$1" | grep -q "VALIDSIG $3" || { echo "Signatur von $1 passt nicht zu $3"; exit 1; }
  echo "Signatur gültig: $(basename "$1") ($3)"
}

log "Quellen"
fetch "$FFMPEG_URL" "ffmpeg-$FFMPEG_VERSION.tar.xz" "$FFMPEG_SHA256"
curl -fsSL --retry 5 -o "$SRC/ffmpeg-$FFMPEG_VERSION.tar.xz.asc" "$FFMPEG_URL.asc"
gpg_verify "$SRC/ffmpeg-$FFMPEG_VERSION.tar.xz" "$SRC/ffmpeg-$FFMPEG_VERSION.tar.xz.asc" "$FFMPEG_GPG_FPR"

fetch "$ZLIB_URL" "zlib-$ZLIB_VERSION.tar.xz" "$ZLIB_SHA256"
curl -fsSL --retry 5 -o "$SRC/zlib-$ZLIB_VERSION.tar.xz.asc" "$ZLIB_URL.asc"
gpg_verify "$SRC/zlib-$ZLIB_VERSION.tar.xz" "$SRC/zlib-$ZLIB_VERSION.tar.xz.asc" "$ZLIB_GPG_FPR"

fetch "$DAV1D_URL" "dav1d-$DAV1D_VERSION.tar.xz" "$DAV1D_SHA256"
fetch "$AMF_URL" "AMF-headers-v$AMF_VERSION.tar.gz" "$AMF_SHA256"
fetch "$AMF_LICENSE_URL" "AMF-v$AMF_VERSION-LICENSE.txt" "$AMF_LICENSE_SHA256"

# x264 hat keine Release-Archive: fester Commit aus dem offiziellen Git, daraus ein Archiv
git clone --quiet "$X264_REPO" "$WORK/x264-git"
git -C "$WORK/x264-git" checkout --quiet "$X264_COMMIT"
[ "$(git -C "$WORK/x264-git" rev-parse HEAD)" = "$X264_COMMIT" ] || { echo "x264-Commit passt nicht"; exit 1; }
git -C "$WORK/x264-git" archive --format=tar --prefix="x264-$X264_COMMIT/" "$X264_COMMIT" | xz -9 > "$SRC/x264-$X264_COMMIT.tar.xz"

# ---------------------------------------------------------------- Bauen
cd "$WORK/build"
tar -xJf "$SRC/zlib-$ZLIB_VERSION.tar.xz"
tar -xJf "$SRC/dav1d-$DAV1D_VERSION.tar.xz"
tar -xJf "$SRC/x264-$X264_COMMIT.tar.xz"
tar -xzf "$SRC/AMF-headers-v$AMF_VERSION.tar.gz"
tar -xJf "$SRC/ffmpeg-$FFMPEG_VERSION.tar.xz"

log "zlib $ZLIB_VERSION"
(
  cd "zlib-$ZLIB_VERSION"
  make -f win32/Makefile.gcc PREFIX="$HOST-" CC="$CC" -j"$JOBS" libz.a
  cp zlib.h zconf.h "$PREFIX/include/"
  cp libz.a "$PREFIX/lib/"
  cat > "$PREFIX/lib/pkgconfig/zlib.pc" <<EOF
prefix=$PREFIX
libdir=\${prefix}/lib
includedir=\${prefix}/include
Name: zlib
Description: zlib compression library
Version: $ZLIB_VERSION
Libs: -L\${libdir} -lz
Cflags: -I\${includedir}
EOF
)

log "dav1d $DAV1D_VERSION"
cat > "$WORK/meson-cross.txt" <<EOF
[binaries]
c = '$CC'
ar = '$HOST-ar'
strip = '$HOST-strip'
windres = '$HOST-windres'
nasm = 'nasm'
pkg-config = 'pkg-config'

[host_machine]
system = 'windows'
cpu_family = 'x86_64'
cpu = 'x86_64'
endian = 'little'
EOF
(
  cd "dav1d-$DAV1D_VERSION"
  meson setup build --cross-file "$WORK/meson-cross.txt" --prefix="$PREFIX" --libdir=lib \
    --buildtype=release --default-library=static -Denable_tools=false -Denable_tests=false
  ninja -C build install
)

log "x264 $X264_COMMIT"
(
  cd "x264-$X264_COMMIT"
  CC="$CC" ./configure --host="$HOST" --cross-prefix="$HOST-" --prefix="$PREFIX" \
    --enable-static --disable-cli --enable-win32thread --disable-opencl \
    --disable-lavf --disable-swscale --disable-ffms --disable-gpac --disable-lsmash
  make -j"$JOBS"
  make install-lib-static
)

log "AMF-Header $AMF_VERSION"
cp -r "amf-headers-v$AMF_VERSION/AMF" "$PREFIX/include/"

log "FFmpeg $FFMPEG_VERSION"
FFCONF=(
  --prefix="$WORK/ffinstall"
  --target-os=mingw32 --arch=x86_64 --cross-prefix="$HOST-" --cc="$CC"
  --pkg-config=pkg-config --pkg-config-flags=--static
  --extra-cflags="-I$PREFIX/include" --extra-ldflags="-L$PREFIX/lib -static"
  --enable-gpl --disable-autodetect
  --enable-w32threads --enable-d3d11va --enable-dxva2 --enable-amf
  --enable-zlib --enable-libx264 --enable-libdav1d
  --disable-network --disable-indevs --disable-outdevs --disable-doc --disable-ffplay --disable-debug
  --enable-static --disable-shared --enable-stripping
)
(
  cd "ffmpeg-$FFMPEG_VERSION"
  ./configure "${FFCONF[@]}"
  make -j"$JOBS"
  make install
)

# ---------------------------------------------------------------- Ergebnis prüfen und packen
log "Ergebnis"
cp "$WORK/ffinstall/bin/ffmpeg.exe" "$WORK/ffinstall/bin/ffprobe.exe" "$BIN/"
for exe in ffmpeg.exe ffprobe.exe; do
  echo "$exe braucht diese DLLs:"
  "$HOST-objdump" -p "$BIN/$exe" | awk '/DLL Name/ {print "  " $3}' | sort -u | tee "$WORK/$exe.dlls"
  # Keine mitzuliefernden Laufzeit-DLLs (z. B. libwinpthread-1.dll, libgcc_s_seh-1.dll, zlib1.dll):
  # alles Fremde muss statisch drin sein, übrig bleiben nur Windows-Systembibliotheken.
  if grep -iqE '^\s*(lib|zlib|dav1d|x264|av|sw|postproc)' "$WORK/$exe.dlls"; then
    echo "Unerwartete DLL-Abhängigkeit in $exe"; exit 1
  fi
done
grep -q -- '--enable-libx264' "ffmpeg-$FFMPEG_VERSION/config.h"

# Lizenztexte neben die Programme
L="$BIN/licenses"
cp "ffmpeg-$FFMPEG_VERSION/LICENSE.md" "$L/FFmpeg-LICENSE.md"
cp "ffmpeg-$FFMPEG_VERSION/COPYING.GPLv2" "$L/FFmpeg-COPYING.GPLv2"
cp "ffmpeg-$FFMPEG_VERSION/COPYING.GPLv3" "$L/FFmpeg-COPYING.GPLv3"
cp "ffmpeg-$FFMPEG_VERSION/COPYING.LGPLv2.1" "$L/FFmpeg-COPYING.LGPLv2.1"
cp "x264-$X264_COMMIT/COPYING" "$L/x264-COPYING"
cp "dav1d-$DAV1D_VERSION/COPYING" "$L/dav1d-COPYING"
cp "zlib-$ZLIB_VERSION/LICENSE" "$L/zlib-LICENSE"
cp "$SRC/AMF-v$AMF_VERSION-LICENSE.txt" "$L/AMF-LICENSE.txt"

# ---------------------------------------------------------------- Quellen der Compiler-Laufzeitteile
# Statisch eingebunden werden Teile von mingw-w64 (Startcode, Importbibliotheken) und libgcc.
# Ubuntu legt fest, aus welcher Quellversion die Pakete gebaut wurden (Version bzw. Built-Using).
log "Toolchain-Quellen"
STATUS="$SRC/toolchain/STATUS.txt"
: > "$STATUS"
# Ältere Quellversionen sind oft nicht mehr im Ubuntu-Spiegel, aber dauerhaft im Ubuntu-Archiv auf
# Launchpad. Dort wird die Paketbeschreibung (.dsc) geholt; jede darin genannte Datei wird gegen
# die SHA256-Prüfsumme aus der .dsc geprüft.
launchpad_source() { # paket version
  local base="https://launchpad.net/ubuntu/+archive/primary/+sourcefiles/$1/$2"
  local dsc="$1_${2#*:}.dsc"
  curl -fsSL --retry 5 -o "$SRC/toolchain/$dsc" "$base/$dsc" || return 1
  sed -n '/^Checksums-Sha256:/,/^[^ ]/{/^ /p}' "$SRC/toolchain/$dsc" | while read -r sum size file; do
    curl -fsSL --retry 5 -o "$SRC/toolchain/$file" "$base/$file" || exit 1
    echo "$sum  $SRC/toolchain/$file" | sha256sum -c --quiet - || exit 1
    [ "$(stat -c %s "$SRC/toolchain/$file")" = "$size" ] || exit 1
  done
}
toolchain_source() { # paket version
  if (cd "$SRC/toolchain" && apt-get source --download-only "$1=$2" >/dev/null 2>&1); then
    echo "OK      $1 $2 (Ubuntu-Spiegel)" | tee -a "$STATUS"
  elif launchpad_source "$1" "$2"; then
    echo "OK      $1 $2 (Ubuntu-Archiv auf Launchpad, Prüfsummen aus der .dsc)" | tee -a "$STATUS"
  else
    echo "FEHLT   $1 $2" | tee -a "$STATUS"
  fi
}
MINGW_DEV_VER="$(dpkg-query -W -f='${source:Version}' mingw-w64-x86-64-dev)"
toolchain_source mingw-w64 "$MINGW_DEV_VER"
GCC_BIN_VER="$(dpkg-query -W -f='${source:Version}' gcc-mingw-w64-x86-64-win32)"
toolchain_source gcc-mingw-w64 "$GCC_BIN_VER"
# gcc-mingw-w64 wird aus dem GCC-Quellpaket gebaut, das in "Built-Using" steht (z. B. gcc-13 (= 13.x))
BUILT_USING="$(dpkg-query -W -f='${Built-Using}' gcc-mingw-w64-x86-64-win32-runtime 2>/dev/null || true)"
[ -n "$BUILT_USING" ] || BUILT_USING="$(dpkg-query -W -f='${Built-Using}' gcc-mingw-w64-x86-64-win32)"
echo "Built-Using: $BUILT_USING" >> "$STATUS"
echo "$BUILT_USING" | tr ',' '\n' | sed -n 's/^ *\(gcc-[0-9]*\) (= \(.*\))$/\1 \2/p' | while read -r pkg ver; do
  toolchain_source "$pkg" "$ver"
done
if grep -q '^FEHLT' "$STATUS"; then echo "Nicht alle Toolchain-Quellen gefunden"; exit 1; fi

# Lizenztexte der eingebundenen Laufzeitteile: mingw-w64 (aus dem Quellarchiv) und libgcc (GCC Runtime Library Exception)
MINGW_ORIG="$(ls "$SRC/toolchain"/mingw-w64_*.orig.tar.bz2)"
tar -xjOf "$MINGW_ORIG" --wildcards '*/COPYING.MinGW-w64-runtime/COPYING.MinGW-w64-runtime.txt' > "$L/mingw-w64-COPYING.MinGW-w64-runtime.txt"
tar -xjOf "$MINGW_ORIG" --wildcards '*/DISCLAIMER.PD' > "$L/mingw-w64-DISCLAIMER.PD"
curl -fsSL --retry 5 -o "$L/libgcc-COPYING.RUNTIME" "$GCC_RUNTIME_EXCEPTION_URL"
echo "$GCC_RUNTIME_EXCEPTION_SHA256  $L/libgcc-COPYING.RUNTIME" | sha256sum -c -
curl -fsSL --retry 5 -o "$L/libgcc-COPYING3" "$GCC_COPYING3_URL"
echo "$GCC_COPYING3_SHA256  $L/libgcc-COPYING3" | sha256sum -c -
[ -s "$L/mingw-w64-COPYING.MinGW-w64-runtime.txt" ] && [ -s "$L/mingw-w64-DISCLAIMER.PD" ]
# Gegenprobe: win32-Thread-Modell, also kein winpthreads im Programm
! grep -qa winpthread "$BIN/ffmpeg.exe" "$BIN/ffprobe.exe"

# ---------------------------------------------------------------- Bauinformationen
cp "$HERE/versions.env" "$HERE/build.sh" "$SRC/build-recipe/"
cp "$REPO/.github/workflows/ffmpeg-build.yml" "$SRC/build-recipe/" 2>/dev/null || true
{
  echo "Veyra – FFmpeg $FFMPEG_VERSION für Windows x64"
  echo "Gebaut: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "Bauumgebung: ${ImageOS:-?} ${ImageVersion:-?} (GitHub Actions, ${GITHUB_REPOSITORY:-lokal} Lauf ${GITHUB_RUN_ID:-?}, Commit ${GITHUB_SHA:-?})"
  echo
  echo "Quellen:"
  echo "  FFmpeg $FFMPEG_VERSION   $FFMPEG_URL   sha256 $FFMPEG_SHA256 (Signatur $FFMPEG_GPG_FPR)"
  echo "  x264 $X264_COMMIT   $X264_REPO"
  echo "  dav1d $DAV1D_VERSION   $DAV1D_URL   sha256 $DAV1D_SHA256"
  echo "  zlib $ZLIB_VERSION   $ZLIB_URL   sha256 $ZLIB_SHA256 (Signatur $ZLIB_GPG_FPR)"
  echo "  AMF-Header $AMF_VERSION   $AMF_URL   sha256 $AMF_SHA256"
  echo
  echo "FFmpeg configure:"
  printf '  %s\n' "${FFCONF[@]}"
  echo
  echo "Toolchain (Ubuntu-Pakete):"
  dpkg-query -W -f='  ${Package} ${Version} (Quelle ${source:Package} ${source:Version})\n' \
    gcc-mingw-w64-x86-64-win32 gcc-mingw-w64-x86-64-win32-runtime binutils-mingw-w64-x86-64 mingw-w64-x86-64-dev mingw-w64-common nasm meson 2>/dev/null || true
  echo
  echo "Compiler:"
  sed 's/^/  /' "$WORK/cc-version.txt"
  echo
  echo "Toolchain-Quellen:"
  sed 's/^/  /' "$STATUS"
  echo
  for exe in ffmpeg.exe ffprobe.exe; do echo "DLL-Abhängigkeiten $exe:"; sed 's/^/  /' "$WORK/$exe.dlls"; done
} > "$BIN/BUILDINFO.txt"
cp "$BIN/BUILDINFO.txt" "$SRC/BUILDINFO.txt"

(cd "$BIN" && find . -type f ! -name SHA256SUMS.txt -print0 | sort -z | xargs -0 sha256sum > SHA256SUMS.txt)
(cd "$SRC" && find . -type f ! -name SHA256SUMS.txt -print0 | sort -z | xargs -0 sha256sum > SHA256SUMS.txt)
log "Fertig"
cat "$BIN/BUILDINFO.txt"
du -sh "$BIN" "$SRC"
