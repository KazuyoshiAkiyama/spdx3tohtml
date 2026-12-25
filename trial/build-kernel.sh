#!/bin/sh
# Builds dist/trial/kernel.wasm. WASM_OPT names the wasm-opt of Binaryen. The stack of 4 MB carries values that are 2,000 levels deep.
# wasm-opt must not put a function into its only caller: V8 gives a running call no faster code, so some loops are functions of their own.
set -e
cd "$(dirname "$0")/kernel"
out=../../dist/trial
RUSTFLAGS="-C target-feature=+simd128,+bulk-memory -C link-arg=-zstack-size=4194304 --remap-path-prefix=$(cd .. && pwd)=. --remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=cargo --remap-path-prefix=$(rustc --print sysroot)=rust" cargo build --release --quiet --target wasm32-unknown-unknown --target-dir $out/target
"${WASM_OPT:?}" -Oz --one-caller-inline-max-function-size=0 --enable-simd --enable-bulk-memory --enable-nontrapping-float-to-int --enable-sign-ext --enable-mutable-globals $out/target/wasm32-unknown-unknown/release/kernel.wasm -o $out/kernel.wasm
echo "module $(wc -c < $out/kernel.wasm) bytes, $(base64 -w0 $out/kernel.wasm | wc -c) in base64"
