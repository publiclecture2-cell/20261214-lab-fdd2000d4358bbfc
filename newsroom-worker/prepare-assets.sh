#!/usr/bin/env bash
set -eu
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
public_root="${1:-..}"
mkdir -p site/admin-assets
cp "$public_root"/index.html "$public_root"/install.html "$public_root"/manifest.json site/
cp -R "$public_root"/articles "$public_root"/images "$public_root"/icons site/
cp admin/*.html admin/*.js admin/*.css admin/seed.json site/admin-assets/
