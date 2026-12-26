import { kernelAsset, type KernelAsset } from '../../src/assets.ts';
import { repoPath } from '../fixture.ts';

export const kernel = (): KernelAsset => kernelAsset(repoPath('dist', 'kernel.wasm.gz'));
