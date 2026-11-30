#!/usr/bin/env bash
# Produces relocatable FFmpeg/FFprobe with the decoders needed for metadata and poster frames.
set -euo pipefail
dest="${1:?Specify an output directory}"
mkdir -p "$dest"
dest="$(cd "$dest" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cd "$work"
curl -fLsS --retry 3 https://ffmpeg.org/releases/ffmpeg-8.1.tar.xz -o ffmpeg.tar.xz
checksum='b072aed6871998cce9b36e7774033105ca29e33632be5b6347f3206898e0756a  ffmpeg.tar.xz'
if command -v sha256sum >/dev/null; then
  printf '%s\n' "$checksum" | sha256sum -c -
else
  printf '%s\n' "$checksum" | shasum -a 256 -c -
fi
tar xf ffmpeg.tar.xz
cd ffmpeg-8.1
suffix=''
ldflags=()
if [[ ${MSYSTEM:-} == MINGW* ]]; then suffix='.exe'; ldflags=(--extra-ldflags=-static); fi
./configure "${ldflags[@]+"${ldflags[@]}"}" --prefix="$dest" --disable-autodetect --enable-zlib --disable-everything --disable-network --disable-doc --disable-debug --disable-x86asm --disable-ffplay --disable-avdevice --enable-ffprobe --enable-ffmpeg --enable-protocol=file --enable-demuxer=mov,matroska,mp3,wav,image_png_pipe,image_jpeg_pipe,image_webp_pipe --enable-decoder=h264,hevc,vp8,vp9,av1,mpeg4,aac,mp3,mjpeg,png,webp,pcm_s16le --enable-parser=h264,hevc,aac,vp8,vp9,mpeg4video --enable-encoder=mjpeg --enable-muxer=image2 --enable-filter=scale,format,buffer,buffersink,null
make -j"${JOBS:-4}" "ffprobe$suffix" "ffmpeg$suffix"
mkdir -p "$dest/bin"
for name in ffprobe ffmpeg; do
  if [[ -f "$name.exe" ]]; then cp "$name.exe" "$dest/bin/"; else cp "$name" "$dest/bin/"; fi
done
cp COPYING.LGPLv2.1 "$dest/FFmpeg-LICENSE"
