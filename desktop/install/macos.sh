#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
base=desktop/dist
build="${OPENSOCIAL_RUST_BUILD:-desktop/target/release}"
arch="${OPENSOCIAL_TARGET_ARCH:-$(uname -m)}"
case "$arch" in arm64|x86_64) ;; *) echo "Unsupported CPU: $arch" >&2; exit 1;; esac
lipo "$build/opensocial-desktop" -verify_arch "$arch"
lipo "$build/opensocial" -verify_arch "$arch"
for tool in node ffmpeg ffprobe; do
  lipo "$base/runtime/bin/$tool" -verify_arch "$arch"
  unexpected="$(otool -L "$base/runtime/bin/$tool" | awk '$1 ~ /^\// && $1 !~ /:$/ && $1 !~ /^\/System\/Library\// && $1 !~ /^\/usr\/lib\// { print $1 }')"
  if [[ -n "$unexpected" ]]; then
    echo "Runtime $tool depends on non-system libraries: $unexpected" >&2
    exit 1
  fi
done
stage="$(mktemp -d)"
candidate="$base/.OpenSocial-stage-$$.pkg"
trap 'rm -rf "$stage"; rm -f "$candidate"' EXIT
app="$stage/Applications/OpenSocial.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" "$stage/usr/local/bin"
cp "$build/opensocial-desktop" "$build/opensocial" "$app/Contents/MacOS/"
strip -S "$app/Contents/MacOS/opensocial-desktop" "$app/Contents/MacOS/opensocial"
cp -cR "$base/runtime" "$app/Contents/Resources/runtime"
ln -s /Applications/OpenSocial.app/Contents/MacOS/opensocial "$stage/usr/local/bin/opensocial"

minimum="$(for binary in "$app/Contents/MacOS/opensocial-desktop" "$app"/Contents/Resources/runtime/bin/*; do
  xcrun vtool -show-build "$binary" | awk '/minos/ { print $2 }'
done | sort -V | tail -1)"
version="$(node -p "require('./package.json').version")"
cat > "$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>CFBundleExecutable</key><string>opensocial-desktop</string><key>CFBundleName</key><string>OpenSocial</string><key>CFBundlePackageType</key><string>APPL</string><key>CFBundleIdentifier</key><string>com.opensocial.desktop</string><key>CFBundleShortVersionString</key><string>$version</string><key>CFBundleVersion</key><string>$version</string><key>CFBundleIconFile</key><string>OpenSocial.icns</string><key>LSMinimumSystemVersion</key><string>$minimum</string><key>NSHighResolutionCapable</key><true/></dict></plist>
PLIST
node desktop/install/icon.mjs "$app/Contents/Resources/OpenSocial.icns"
out="$base/OpenSocial-${version}-macOS-${arch}.pkg"
if [[ -n "${APPLE_APP_IDENTITY:-}" ]]; then
  : "${APPLE_INSTALLER_IDENTITY:?Installer signing identity required}"
  sign=(codesign --force --options runtime --timestamp --sign "$APPLE_APP_IDENTITY")
  while IFS= read -r -d '' binary; do
    if file -b "$binary" | grep -q 'Mach-O'; then
      if [[ $(basename "$binary") == node ]]; then
        "${sign[@]}" --entitlements desktop/install/node.entitlements "$binary"
      else "${sign[@]}" "$binary"; fi
    fi
  done < <(find "$app/Contents/Resources/runtime" -type f \( -perm -100 -o -name '*.node' -o -name '*.dylib' \) -print0)
  "${sign[@]}" "$app/Contents/MacOS/opensocial"
  "${sign[@]}" "$app"
  codesign --verify --deep --strict "$app"
  pkgbuild --root "$stage" --component-plist desktop/install/mac-components.plist --scripts desktop/install/mac-scripts --identifier com.opensocial.desktop --version "$version" --sign "$APPLE_INSTALLER_IDENTITY" "$candidate"
  xcrun notarytool submit "$candidate" --keychain-profile "${APPLE_NOTARY_PROFILE:?}" --wait
  xcrun stapler staple "$candidate"
  spctl -a -vv -t install "$candidate"
else
  for tool in node ffmpeg ffprobe; do
    codesign --force --sign - "$app/Contents/Resources/runtime/bin/$tool"
    codesign --verify --strict "$app/Contents/Resources/runtime/bin/$tool"
  done
  codesign --force --sign - "$app/Contents/MacOS/opensocial"
  codesign --force --sign - "$app"
  for binary in "$app/Contents/MacOS/opensocial" "$app/Contents/MacOS/opensocial-desktop"; do
    codesign --verify --strict "$binary"
  done
  codesign --verify --deep --strict "$app"
  out="${out%.pkg}-unsigned.pkg"
  pkgbuild --root "$stage" --component-plist desktop/install/mac-components.plist --scripts desktop/install/mac-scripts --identifier com.opensocial.desktop --version "$version" "$candidate"
fi
mv -f "$candidate" "$out"
echo "$out"
