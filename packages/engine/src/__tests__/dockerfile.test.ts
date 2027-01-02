import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { extractFacts } from '../index.js';
import { shippedStages, stagesOf, startsAsRoot } from '../extract/dockerfile.js';

const asRoot = (content: string, scripts: Record<string, string> = {}): boolean => startsAsRoot(stagesOf(content), (name) => scripts[name]);

describe('a Dockerfile, read as Docker reads it', () => {
  it('joins what goes on over several lines, with the comments between', () => {
    const [base, app] = stagesOf('FROM python:3.14-slim@sha256:abc \\\n  # the smallest one\n  AS python-base\nENV A=1 \\\n    B=2\nFROM python-base AS app\n');
    expect(base).toMatchObject({ name: 'python-base', image: 'python:3.14-slim@sha256:abc', line: 1 });
    expect(base!.instructions).toEqual([{ word: 'ENV', rest: 'A=1 B=2', line: 4 }]);
    expect(app!.on).toBe(base);
    expect(shippedStages([base!, app!])).toEqual([app, base]);
  });

  it('puts in what ARG gives before the first stage, and says nothing of a name without a value', () => {
    expect(stagesOf('ARG VERSION=22\nARG BASE=node:$VERSION-slim\nFROM ${BASE}\nFROM ${OTHER:-debian:12}\nFROM $UNKNOWN\n').map((s) => s.image)).toEqual(['node:22-slim', 'debian:12', undefined]);
    // one given inside a stage is that stage's own
    expect(stagesOf('FROM node:22\nARG BASE=alpine:3\nFROM $BASE\n')[1]!.image).toBeUndefined();
  });

  it('passes over a here-document, which is text', () => {
    const [stage] = stagesOf('FROM debian:12\nRUN <<EOF\nFROM nowhere\nUSER root\nEOF\nCOPY <<"ONE" /one <<-TWO /two\nUSER a\nONE\nUSER b\nTWO\nUSER app\nRUN echo $((1 <<2)) <<NEVER_ENDED\nCMD ["run"]\n');
    expect(stage!.instructions.map((i) => i.word)).toEqual(['RUN', 'COPY', 'USER', 'RUN', 'CMD']);
  });
});

describe('whether the image it ships starts a program as root', () => {
  it('does where nothing makes it anybody else', () => {
    expect(asRoot('FROM node:22\nCMD ["node", "server.js"]')).toBe(true);
    expect(asRoot('FROM node:22\nUSER node\nRUN npm ci\nUSER root\nENTRYPOINT node server.js')).toBe(true);
    // a server by itself is started by its own image's command
    expect(asRoot('FROM nginx:1.27\nCOPY dist /usr/share/nginx/html')).toBe(true);
  });

  it('does not where a USER is somebody else, in its stage or one it is built on', () => {
    expect(asRoot('FROM node:22 AS base\nUSER node\nCMD ["node", "a.js"]\nFROM base\nCOPY . .')).toBe(false);
    expect(asRoot('FROM node:22\nUSER 1000:1000\nCMD ["node", "a.js"]')).toBe(false);
    expect(asRoot('FROM gcr.io/distroless/nodejs22:nonroot\nCMD ["a.js"]')).toBe(false);
    expect(asRoot('FROM nginxinc/nginx-unprivileged:1.27\nCOPY dist /usr/share/nginx/html')).toBe(false);
  });

  it('does not where the script it starts with gives root up', () => {
    const file = 'FROM python:3.14-slim\nCOPY ./docker/entry.sh /app/run.sh\nENTRYPOINT ["/app/run.sh"]';
    expect(asRoot(file, { 'entry.sh': 'usermod -o -u "$PUID" abc\nexec gosu $PUID uvicorn app:app' })).toBe(false);
    expect(asRoot(file, { 'entry.sh': 'exec uvicorn app:app' })).toBe(true);
    // a whole directory copied in: the script keeps its name
    expect(asRoot('FROM alpine:3\nCOPY . /app\nENTRYPOINT ["/app/start.sh"]', { 'start.sh': 'exec su-exec app /app/bin' })).toBe(false);
    expect(asRoot('FROM alpine:3\nENTRYPOINT ["setpriv", "--reuid=app", "/app/bin"]')).toBe(false);
  });

  it('does not where nothing is served from it: a base, a tool chain, what builds and ends', () => {
    expect(asRoot('FROM golang:1-trixie\nRUN go build ./extra/healthcheck.go')).toBe(false);
    expect(asRoot('FROM node:26-slim AS base\nRUN apt-get update')).toBe(false);
    expect(asRoot('FROM golang:1\nCMD ["/src/packaging/debian/build.sh"]')).toBe(false);
    expect(asRoot('FROM rockylinux:10\nCMD ["rpmbuild", "-bb", "a.spec"]')).toBe(false);
    expect(asRoot('FROM debian:12\nCMD ["bash"]')).toBe(false);
    expect(asRoot('ARG BASE\nFROM $BASE\nCMD ["node", "server.js"]')).toBe(false); // who it is made for is not known here
  });
});

it('is read of a project with the script its image starts, wherever that is', async () => {
  const root = mkdtempSync(join(tmpdir(), 'image-'));
  try {
    const files = {
      'docker/Dockerfile': 'FROM python:3.14-slim@sha256:abc \\\n  AS base\nFROM base AS production\nCOPY ./docker/entry.sh $HOME/run.sh\nENTRYPOINT ["/app/run.sh"]\n',
      'docker/entry.sh': '#!/bin/bash\nexec gosu $PUID app\n',
      'test/radius.dockerfile': 'FROM freeradius/freeradius-server:latest\nCMD ["radiusd"]\n',
    };
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    // what only tests start is not the product's to pin or to guard
    expect((await extractFacts(root)).containers).toEqual([{ path: 'docker/Dockerfile', baseImages: [{ image: 'python:3.14-slim@sha256:abc', pinned: 'digest', line: 1 }], startsAsRoot: false, healthcheck: false }]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
