#!/bin/sh
set -eu
# Stable launcher across upgrades; never touch user profiles or documents.
if command -v update-alternatives >/dev/null 2>&1; then
    update-alternatives --install '/usr/bin/${executable}' '${executable}' '/opt/${sanitizedProductName}/${executable}' 100
else
    ln -sfn '/opt/${sanitizedProductName}/${executable}' '/usr/bin/${executable}'
fi
chmod 4755 '/opt/${sanitizedProductName}/chrome-sandbox'
if command -v update-desktop-database >/dev/null 2>&1; then
    update-desktop-database /usr/share/applications
fi
