import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

describe('Unraid and Cloudflare deployment topology', () => {
  it('does not publish the application port and uses the named edge network', () => {
    const compose = read('docker-compose.yml');
    expect(compose).not.toMatch(/^\s+ports:/m);
    expect(compose).toContain('name: pikkuste-harjutaja-edge');
    expect(compose).toMatch(/app:[\s\S]*?networks:\s*\n\s+- edge/);
    expect(compose).toMatch(/cloudflared:[\s\S]*?networks:\s*\n\s+- edge/);
    expect(compose.match(/init: true/g)).toHaveLength(2);
  });

  it('keeps the runtime non-root, read-only, and production-dependency-only', () => {
    const dockerfile = read('Dockerfile');
    const compose = read('docker-compose.yml');
    // Node 22 Alpine, pinned by tag and digest in one literal FROM that
    // Dependabot can bump (the exact patch version moves with its PRs).
    expect(dockerfile).toMatch(/^FROM node:22\.[0-9.]+-alpine[0-9.]+@sha256:[0-9a-f]{64} AS base$/m);
    expect(dockerfile.match(/^FROM /gm)).toHaveLength(dockerfile.match(/^FROM base AS /gm)!.length + 1);
    expect(dockerfile).toContain('npm ci --omit=dev');
    expect(dockerfile).toContain('rm -rf /usr/local/lib/node_modules/npm');
    expect(dockerfile).toContain('USER node');
    expect(compose).toMatch(/app:[\s\S]*?read_only: true/);
    expect(compose).toContain('${APP_DATA_DIR:-./data}:/data');
  });

  it('documents the Docker-network origin and rejects localhost as tunnel origin', () => {
    const deployment = read('docs/unraid-cloudflare.md');
    expect(deployment).toContain('http://pikkuste-harjutaja:3000');
    expect(deployment).toContain('not `127.0.0.1`, `localhost`');
    expect(read('docker-compose.yml')).toContain('--metrics 127.0.0.1:2000');
  });

  it('documents the real release: no npm in the image, the tunnel never recreated (C6)', () => {
    const deployment = read('docs/unraid-cloudflare.md');
    expect(deployment).toContain('/mnt/user/appdata/mata-teisendamine-vahemaad');
    expect(deployment).toContain('docker compose up -d --no-deps --force-recreate app');
    expect(deployment).not.toMatch(/docker compose run[^\n]*npm /);
    expect(deployment).not.toMatch(/--profile tunnel up -d --force-recreate/);
    expect(deployment).toContain(`node:${read('Dockerfile').match(/^FROM node:(\d+)\./m)![1]}`);
  });

  it('forwards graceful-stop signals to Next.js', () => {
    const startup = read('scripts/verified-start.ts');
    expect(startup).toContain("process.once('SIGTERM'");
    expect(startup).toContain("child.kill(signal)");
  });

  it('survives a host reboot and bounds a crash loop, memory, processes and logs (C2)', () => {
    const app = read('docker-compose.yml').split(/\r?\n  cloudflared:/)[0];
    // on-failure left the app down after a clean host shutdown (2026-12-03).
    expect(app).toContain('restart: unless-stopped');
    expect(app).not.toMatch(/restart: on-failure/);
    // What keeps a crash loop from filling the disk instead.
    expect(read('src/lib/server/database/verification.ts')).toMatch(/MAX_STARTUP_BACKUPS_PER_HOUR = [1-5];/);
    expect(app).toMatch(/mem_limit: \S+/);
    expect(app).toMatch(/pids_limit: \d+/);
    expect(app).toMatch(/driver: json-file[\s\S]*?max-size: "\d+m"[\s\S]*?max-file: "\d+"/);
  });
});
