import { execFileSync } from 'node:child_process';
import { CONTAINER } from './global-setup';

export default function globalTeardown(): void {
  execFileSync('docker', ['rm', '-f', CONTAINER], { stdio: 'ignore' });
}
