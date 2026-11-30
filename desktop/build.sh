#!/usr/bin/env sh
# Build webapp then native Linux binary. No Node/npm.
set -eu
cd "$(dirname "$0")/../webapp"
bun install
bun run build
cd ../desktop
cargo build --release
echo "Built: $(pwd)/target/release/texworks"
