#!/bin/sh
# Builds dist/trial/kernel.wasm. The stack of 4 MB carries values that are 2,000 levels deep.
cd "$(dirname "$0")/kernel" && RUSTFLAGS="-C target-feature=+simd128,+bulk-memory -C link-arg=-zstack-size=4194304" cargo build --release --quiet --target wasm32-unknown-unknown --target-dir ../../dist/trial/target && cp ../../dist/trial/target/wasm32-unknown-unknown/release/kernel.wasm ../../dist/trial/kernel.wasm && ls -l ../../dist/trial/kernel.wasm
