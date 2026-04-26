import { bundle } from '@remotion/bundler';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.join(__dirname, 'dist');
const tarPath = path.join(__dirname, 'hello.tar.gz');

await bundle({
  entryPoint: path.join(__dirname, 'index.ts'),
  outDir: distDir,
});

const tarResult = spawnSync('tar', ['-czf', tarPath, '-C', distDir, '.'], { stdio: 'inherit' });
if (tarResult.status !== 0) process.exit(tarResult.status ?? 1);

console.log(`Bundle ready: ${tarPath}`);
