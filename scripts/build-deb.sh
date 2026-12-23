#!/bin/sh
# stdout is reserved for the binary package.
set -eu
umask 022
src=$1
assets=$2
arch=$3
version=$4
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
root=$stage/pkg
app=$root/opt/campuslink
mkdir -p "$root/DEBIAN" "$app" "$root/usr/bin"
cp -R "$src/." "$app/"
find "$app" -type d -exec chmod 0755 {} +
find "$app" -type f -exec chmod 0644 {} +
chmod 0755 "$app/CampusLink" "$app/chrome_crashpad_handler"
# Standard Chromium sandbox helper. The containing tree is root-owned in the package.
chmod 4755 "$app/chrome-sandbox"
ln -s /opt/campuslink/CampusLink "$root/usr/bin/campuslink"
install -Dm644 "$assets/campuslink.desktop" "$root/usr/share/applications/campuslink.desktop"
install -Dm644 "$assets/CampusLink.png" "$root/usr/share/icons/hicolor/256x256/apps/campuslink.png"
install -Dm644 "$app/LICENSE" "$root/usr/share/doc/campuslink/copyright"
size=$(du -sk "$root" | cut -f1)
cat > "$root/DEBIAN/control" <<CONTROL
Package: campuslink
Version: $version
Architecture: $arch
Section: net
Priority: optional
Maintainer: CampusLink Developers <campuslink@localhost.invalid>
Installed-Size: $size
Depends: libc6 (>= 2.31), libgcc-s1, libstdc++6, libasound2t64 | libasound2, libatk-bridge2.0-0t64 | libatk-bridge2.0-0, libatk1.0-0t64 | libatk1.0-0, libatspi2.0-0t64 | libatspi2.0-0, libcairo2, libcups2t64 | libcups2, libdbus-1-3, libexpat1, libgbm1, libglib2.0-0t64 | libglib2.0-0, libgtk-3-0t64 | libgtk-3-0, libnspr4, libnss3, libpango-1.0-0, libudev1, libx11-6, libxcb1, libxcomposite1, libxdamage1, libxext6, libxfixes3, libxkbcommon0, libxrandr2, libegl1, libgles2, xdg-utils
Recommends: fonts-noto-cjk, libsecret-1-0
Description: CampusLink desktop file transfer
 Send files over a local network, create temporary browser download links
 and manage files on Google Drive and SSH servers via SFTP.
CONTROL
(cd "$root" && find opt usr -type f -print0 | LC_ALL=C sort -z | xargs -0 md5sum > DEBIAN/md5sums)
dpkg-deb --root-owner-group -Zxz -z2 --build "$root" "$stage/campuslink.deb" >&2
dpkg-deb --info "$stage/campuslink.deb" >&2
cat "$stage/campuslink.deb"
