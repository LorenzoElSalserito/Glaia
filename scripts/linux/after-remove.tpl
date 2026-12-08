#!/bin/sh
set -eu
# RPM calls the old package's postun with 1 on upgrade; Debian passes upgrade.
# In both cases the newly installed launcher must remain intact.
case "$1" in
    0|remove|purge)
        if command -v update-alternatives >/dev/null 2>&1; then
            update-alternatives --remove '${executable}' '/opt/${sanitizedProductName}/${executable}'
        elif [ -L '/usr/bin/${executable}' ]; then
            rm -f '/usr/bin/${executable}'
        fi
        ;;
esac
