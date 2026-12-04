#!/usr/bin/env bash
# Install npm dependencies on the Linux filesystem and symlink node_modules into the repo.
# Needed when the repo sits on a Windows/OneDrive drive: keeps node_modules out of OneDrive and fast.
# Usage (from Windows): wsl -d Ubuntu-24.04 -u root --cd <repo> -- bash scripts/wsl.sh bash scripts/install-wsl.sh
set -e
BUILD_DIR="${BUILD_DIR:-$HOME/coach-build}"
mkdir -p "$BUILD_DIR"
cp package.json "$BUILD_DIR/"
[ -f package-lock.json ] && cp package-lock.json "$BUILD_DIR/"
(cd "$BUILD_DIR" && npm install --no-audit --no-fund)
cp "$BUILD_DIR/package-lock.json" .
rm -rf node_modules
ln -s "$BUILD_DIR/node_modules" node_modules
echo "node_modules -> $BUILD_DIR/node_modules"
