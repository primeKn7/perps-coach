#!/usr/bin/env bash
# Run a command inside WSL with the Solana toolchain on PATH, from the repo root.
# Usage (from Windows): wsl -d Ubuntu-24.04 -u root -- bash scripts/wsl.sh anchor test
export PATH="$HOME/.local/share/solana/install/active_release/bin:$HOME/.cargo/bin:$HOME/.avm/bin:/usr/local/bin:/usr/bin:/bin"
[ -s "$HOME/.nvm/nvm.sh" ] && . "$HOME/.nvm/nvm.sh"
cd "$(dirname "$0")/.." || exit 1
exec "$@"
