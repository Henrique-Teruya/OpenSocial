#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
version="$(node -p "require('./package.json').version")"
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
mkdir -p "$stage"/{DEBIAN,usr/bin,usr/lib/opensocial,usr/share/applications,usr/share/icons/hicolor/128x128/apps}
cp desktop/target/release/{opensocial-desktop,opensocial} "$stage/usr/lib/opensocial/"
ln -s ../lib/opensocial/opensocial "$stage/usr/bin/opensocial"
ln -s ../lib/opensocial/opensocial-desktop "$stage/usr/bin/opensocial-desktop"
cp -R desktop/dist/runtime "$stage/usr/lib/opensocial/"
cp desktop/icons/icon.png "$stage/usr/share/icons/hicolor/128x128/apps/opensocial.png"
cat > "$stage/usr/share/applications/opensocial.desktop" <<ENTRY
[Desktop Entry]
Type=Application
Name=OpenSocial
Exec=opensocial-desktop
Icon=opensocial
Categories=Network;
Terminal=false
ENTRY
cat > "$stage/DEBIAN/control" <<CONTROL
Package: opensocial-desktop
Version: $version
Architecture: amd64
Maintainer: OpenSocial <maintainers@localhost>
Description: OpenSocial desktop and CLI
Depends: libc6 (>= 2.36), libwebkit2gtk-4.1-0, libgtk-3-0, libayatana-appindicator3-1, libsecret-tools, ca-certificates
CONTROL
dpkg-deb --build --root-owner-group "$stage" "desktop/dist/OpenSocial-$version-linux-amd64.deb"
