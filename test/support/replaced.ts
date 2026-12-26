// With PAGE=kernel, each of these modules is replaced: by test/vue-loader.mjs where a test imports it, and by scripts/kernel-tests.mjs in the command and the API of dist-kernel/. The module in its place cannot import it.
export const REPLACED: Readonly<Record<string, string>> = {
  'src/app/mount.ts': 'test/support/kernel-mount.ts',
  'src/cli/verification-code.ts': 'src/cli/kernel-verification-code.ts',
  'src/convert/stream.ts': 'src/convert/kernel-stream.ts',
};
