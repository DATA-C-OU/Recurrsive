#!/usr/bin/env node
/**
 * The product as images, for a person who has Docker and no checkout: one rule
 * for every image, checked the way a person who runs it meets it.
 *
 *   node scripts/images.mjs list                               the images, and the package each one holds
 *   node scripts/images.mjs build                              each image, for this machine's architecture
 *   node scripts/images.mjs check                              the rule, on the images built here
 *   node scripts/images.mjs save <file>                        the images built here, as one archive `docker load` reads
 *   node scripts/images.mjs publish <registry/owner> <tag>...  the loaded images of every architecture, under each tag
 *
 * There is an image of each published package that has an executable (what
 * people install: docs/RELEASING.md), built by docker/Dockerfile.package and
 * named after the executable. Nothing else decides it: there is no list to
 * keep beside the manifests. Here an image is tagged with its architecture
 * (`<product>:amd64`); a registry gets one tag that holds every architecture.
 *
 * The rule (`check`, on a repository mounted at /repo):
 *
 *   1. Run as the repository's owner, the CLI and the MCP server answer as
 *      this checkout's builds do: the same version, the same report and graph on the
 *      same project, the same tools (scripts/lib/answers.mjs, the comparison
 *      the npm packages keep).
 *   2. What the analysis kept belongs to that owner.
 *   3. Run as someone who may not write there, the CLI says so in words, with
 *      what to do, before it reads anything, and leaves nothing behind.
 *   4. Git in the image reads a repository another user owns: in a container
 *      the owner of a mounted repository is rarely the user inside.
 *   5. Interrupted, a container stops (Ctrl-C at a prompt, `docker stop`).
 *   6. What a command keeps outside the repository is kept by a volume mounted
 *      at the home of the image, for the owner it runs as.
 *
 * `publish` sends a tag with every architecture or not at all, then reads it
 * back: the registry must serve, for each architecture, the layers that were
 * checked. It says whether anyone can pull the image without signing in,
 * which a registry decides, not this repository (docs/RELEASING.md). Nothing
 * here reads or prints a credential: docker takes it from `docker login`.
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROOT, CLI, answersAsBuilt, must, readJson, run, said, workspace, writeFixture } from './lib/answers.mjs';
import { PRODUCT } from './lib/product.mjs';

const DOCKERFILE = 'docker/Dockerfile.package';
/** What a published tag holds: the machines people run containers on. */
const ARCHITECTURES = ['amd64', 'arm64'];

/** The images: one of each published package that has an executable, named after it. */
function images() {
  return workspace()
    .filter((pkg) => pkg.published && pkg.manifest.bin)
    .map((pkg) => ({ pkg, name: Object.keys(pkg.manifest.bin)[0], argument: pkg.name.split('/')[1] }));
}

const local = (image, architecture) => `${image.name}:${architecture}`;

/** The architecture docker builds and runs here. */
const here = () => must('docker', ['version', '--format', '{{.Server.Arch}}']).trim();

function report(problems) {
  if (problems.length === 0) return;
  for (const problem of problems) console.error(`  ✗ ${problem}`);
  console.error(`\n${problems.length} problem${problems.length === 1 ? '' : 's'}.`);
  process.exit(1);
}

function build() {
  const architecture = here();
  const version = readJson(join(ROOT, 'package.json')).version;
  const commit = must('git', ['-C', ROOT, 'rev-parse', 'HEAD']).trim();
  for (const image of images()) {
    const labels = { title: image.name, description: image.pkg.manifest.description, version };
    const built = run(
      'docker',
      [
        'build', '--provenance=false', '--file', DOCKERFILE, '--build-arg', `PACKAGE=${image.argument}`, '--build-arg', `GIT_SHA=${commit}`,
        ...Object.entries(labels).flatMap(([key, value]) => ['--label', `org.opencontainers.image.${key}=${value}`]),
        '--tag', local(image, architecture), '.',
      ],
      { cwd: ROOT, stdio: 'inherit' },
    );
    if (built.status !== 0) report([`${local(image, architecture)} could not be built from ${DOCKERFILE}`]);
    console.log(`  ✓ ${local(image, architecture)} built from ${image.pkg.dir} at ${commit.slice(0, 12)}`);
  }
}

/** How an image is started on a project: the project mounted at /repo, as `user`. */
const container = (image, user) => (project) => ({
  command: 'docker',
  args: ['run', '--rm', '--interactive', '--user', user, '--volume', `${project}:/repo`, image],
  options: {},
});

/** Rule 3: someone who may not write to the repository is told so in words, before anything is read or written. */
function refusalProblems(cli, stranger, work) {
  const project = join(work, 'project-refused', 'fixture');
  writeFixture(project);
  const { command, args } = container(cli, stranger)(project);
  const result = run(command, [...args, 'analyze']);
  const printed = `${result.stdout}${result.stderr}`;
  const problems = [];
  if (result.status !== 1) problems.push(`run as someone who may not write to the repository, the CLI exits ${result.status}, not 1`);
  if (!printed.includes('Permission denied: /repo') || !printed.includes('--user')) problems.push('it does not say that the repository may not be written, and as whom to run');
  if (/^\s+at .+:\d+:\d+\)?$/m.test(printed)) problems.push('it answers a directory it may not write with a trace');
  if (printed.includes('Analyzed')) problems.push('it reads the whole repository before it finds that it may not keep the analysis');
  if (existsSync(join(project, PRODUCT.folder))) problems.push(`it leaves a ${PRODUCT.folder} directory behind`);
  return problems;
}

/** Rule 4: git in the image reads a repository that belongs to another user. */
function gitProblems(cli, stranger, work) {
  const project = join(work, 'project-refused', 'fixture');
  const head = must('git', ['-C', project, 'rev-parse', 'HEAD']).trim();
  const result = run('docker', ['run', '--rm', '--user', stranger, '--volume', `${project}:/repo`, '--entrypoint', 'git', cli, '-C', '/repo', 'rev-parse', 'HEAD']);
  if (result.status === 0 && result.stdout.trim() === head) return [];
  return [`git in the image does not read a repository another user owns: ${(result.stderr || result.stdout).trim().split('\n')[0]}`];
}

/** Rule 6: a volume at the image's home keeps, for the next container, what a command wrote outside the repository. */
function homeProblems(cli, owner, work) {
  const project = join(work, 'project-copy', 'fixture');
  const volume = must('docker', ['volume', 'create']).trim();
  const inIt = (...after) => must('docker', ['run', '--rm', '--user', owner, '--volume', `${project}:/repo`, '--volume', `${volume}:/home/${PRODUCT.id}`, ...after]);
  try {
    inIt(cli, 'analyze');
    const kept = inIt('--entrypoint', 'find', cli, `/home/${PRODUCT.id}`, '-type', 'f').trim().split('\n').filter(Boolean);
    return kept.some((file) => file.includes(`/${PRODUCT.id}/facts/`)) ? [] : ['a volume mounted at the home does not keep the facts of an analysis for the next container'];
  } finally {
    run('docker', ['volume', 'rm', '--force', volume]);
  }
}

/** Rule 5: a container waiting at a prompt stops when it is interrupted. */
async function interruptProblems(cli) {
  const asking = 'Password';
  const name = `${PRODUCT.id}-interrupt-${process.pid}`;
  // Read as it is printed: `docker logs` keeps a line back until it ends, and a prompt does not end
  const waiting = spawn('docker', ['run', '--rm', '--interactive', '--name', name, cli, 'login', '--username', 'someone']);
  const ended = once(waiting, 'close');
  const within = (what) => Promise.race([what, new Promise((resolve) => { setTimeout(resolve, 15_000, null).unref(); })]);
  let printed = '';
  const asked = new Promise((resolve) => {
    for (const out of [waiting.stdout, waiting.stderr]) out.on('data', (piece) => { if ((printed += piece).includes(asking)) resolve(true); });
  });
  try {
    // Without a prompt there is nothing to interrupt, and what follows would say something else
    if ((await within(Promise.race([asked, ended.then(() => null)]))) === null) return [`no prompt to interrupt: \`login --username\` did not ask for a password. It printed: ${printed.trim() || 'nothing'}`];
    must('docker', ['kill', '--signal', 'INT', name]);
    const end = await within(ended);
    // 130: ended by the interrupt, as a shell reports it
    if (end?.[0] === 130) return [];
    return [`interrupted at a prompt, the container ${end ? `exits ${end[0]}, not 130` : 'is still running 15 s later'}`];
  } finally {
    run('docker', ['rm', '--force', name]);
  }
}

async function check() {
  const architecture = here();
  const all = images();
  const missing = all.filter((image) => run('docker', ['image', 'inspect', local(image, architecture)]).status !== 0);
  if (missing.length > 0) report(missing.map((image) => `${local(image, architecture)} is not built. Build first: node scripts/images.mjs build`));
  const cli = local(all.find((image) => image.pkg.name === CLI), architecture);

  const owner = `${process.getuid()}:${process.getgid()}`;
  // Anyone but the owner, and not root, whom no file refuses: the user "nobody", or its neighbor when that is the owner
  const stranger = process.getuid() === 65534 ? '65533:65533' : '65534:65534';
  const work = mkdtempSync(join(tmpdir(), 'images-'));
  try {
    const byPackage = new Map(all.map((image) => [image.pkg.name, local(image, architecture)]));
    const outcome = await answersAsBuilt(workspace(), (pkg) => container(byPackage.get(pkg.name), owner), work);
    report(outcome.problems);
    console.log(`  ✓ run as the owner of the mounted repository: ${outcome.summary}`);

    const kept = statSync(join(work, 'project-copy', 'fixture', PRODUCT.folder, 'analysis.json'));
    report(`${kept.uid}:${kept.gid}` === owner ? [] : [`what the analysis kept belongs to ${kept.uid}:${kept.gid}, not to the owner ${owner} it ran as`]);
    console.log('  ✓ what the analysis kept belongs to that owner');

    report(refusalProblems(cli, stranger, work));
    console.log('  ✓ run as someone who may not write there: said in words before anything is read, nothing left behind');

    report(gitProblems(cli, stranger, work));
    console.log('  ✓ git in the image reads a repository another user owns');

    report(await interruptProblems(cli));
    console.log('  ✓ interrupted at a prompt, the container stops');

    report(homeProblems(cli, owner, work));
    console.log('  ✓ a volume mounted at the home keeps the facts of an analysis for the next container');
    console.log(`  ✓ ${all.map((image) => local(image, architecture)).join(' and ')}: ${said(container(cli, owner), work, ['--version']).trim()}, ${architecture}`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

function save(file) {
  if (!file) {
    console.error('Usage: node scripts/images.mjs save <file>');
    process.exit(1);
  }
  const architecture = here();
  must('docker', ['save', '--output', file, ...images().map((image) => local(image, architecture))]);
  console.log(`  ✓ ${images().map((image) => local(image, architecture)).join(' and ')} in ${file}`);
}

/** What makes an image the one that was checked: the layers it is made of and what it starts, of one loaded here. */
function identity(reference) {
  const [loaded] = JSON.parse(must('docker', ['image', 'inspect', reference]));
  return JSON.stringify([loaded.RootFS.Layers, loaded.Config.Entrypoint, loaded.Config.Labels]);
}

/** The same of a published tag, by architecture, as the registry states it. */
function published(reference) {
  const stated = JSON.parse(must('docker', ['buildx', 'imagetools', 'inspect', reference, '--format', '{{json .Image}}']));
  return new Map(
    Object.entries(stated).map(([platform, image]) => [
      platform.split('/')[1],
      JSON.stringify([image.rootfs.diff_ids, image.config.Entrypoint, image.config.Labels]),
    ]),
  );
}

/**
 * Whether anyone can pull a reference without signing in: asked of the registry the way docker asks, with no
 * credential. True, false, or null when the registry did not answer the question.
 */
async function publicly(registry, repository, tag) {
  const base = `${/^localhost(:|$)/.test(registry) ? 'http' : 'https'}://${registry}`;
  const manifest = (headers = {}) =>
    fetch(`${base}/v2/${repository}/manifests/${tag}`, {
      headers: { accept: 'application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json', ...headers },
      signal: AbortSignal.timeout(20_000),
    });
  try {
    const first = await manifest();
    if (first.ok) return true;
    const challenge = first.headers.get('www-authenticate') ?? '';
    const realm = /realm="([^"]+)"/.exec(challenge)?.[1];
    if (first.status !== 401 || !realm) return false;
    const service = /service="([^"]+)"/.exec(challenge)?.[1];
    const asked = new URL(realm);
    if (service) asked.searchParams.set('service', service);
    asked.searchParams.set('scope', `repository:${repository}:pull`);
    const granted = await fetch(asked, { signal: AbortSignal.timeout(20_000) });
    if (!granted.ok) return false;
    const { token } = await granted.json();
    return (await manifest({ authorization: `Bearer ${token}` })).ok;
  } catch {
    return null;
  }
}

async function publish(destination, tags) {
  if (!destination || tags.length === 0 || !destination.includes('/')) {
    console.error('Usage: node scripts/images.mjs publish <registry/owner> <tag>...');
    process.exit(1);
  }
  // A registry's names are lowercase, whatever the owner's name is elsewhere
  const to = destination.toLowerCase();
  const [registry, ...owner] = to.split('/');
  const all = images();

  report(
    all.flatMap((image) =>
      ARCHITECTURES.flatMap((architecture) => {
        const found = run('docker', ['image', 'inspect', '--format', '{{.Architecture}}', local(image, architecture)]);
        if (found.status !== 0) return [`${local(image, architecture)} is not loaded: a tag is published with every architecture (${ARCHITECTURES.join(', ')}) or not at all`];
        return found.stdout.trim() === architecture ? [] : [`${local(image, architecture)} is built for ${found.stdout.trim()}`];
      }),
    ),
  );

  for (const image of all) {
    const repository = `${to}/${image.name}`;
    const each = ARCHITECTURES.map((architecture) => ({ architecture, reference: `${repository}:${tags[0]}-${architecture}` }));
    for (const { architecture, reference } of each) {
      must('docker', ['tag', local(image, architecture), reference]);
      must('docker', ['push', reference]);
    }
    must('docker', ['buildx', 'imagetools', 'create', ...tags.flatMap((tag) => ['--tag', `${repository}:${tag}`]), ...each.map((one) => one.reference)]);

    // Read back: under each tag, for each architecture, the registry serves the image that was checked
    const problems = tags.flatMap((tag) => {
      const served = published(`${repository}:${tag}`);
      return ARCHITECTURES.filter((architecture) => served.get(architecture) !== identity(local(image, architecture))).map(
        (architecture) => `${repository}:${tag} for ${architecture} is ${served.has(architecture) ? 'not the image that was checked' : 'not there'}`,
      );
    });
    report(problems);
    console.log(`  ✓ ${tags.map((tag) => `${repository}:${tag}`).join(', ')} (${ARCHITECTURES.join(', ')}): read back, the image that was checked`);

    const open = await publicly(registry, `${owner.join('/')}/${image.name}`, tags[0]);
    if (open === true) console.log('  ✓ anyone can pull it');
    else if (open === false) console.log(`  ⛔ only a signed-in member can pull it: an owner of ${owner[0]} makes the package ${image.name} public once (docs/RELEASING.md)`);
    else console.log('  ? the registry did not say whether anyone can pull it');
  }
}

const [command, ...rest] = process.argv.slice(2);
try {
  if (command === 'list') {
    for (const image of images()) console.log(`${image.name}  ${image.pkg.name}  ${image.pkg.dir}`);
  } else if (command === 'build') {
    build();
  } else if (command === 'check') {
    await check();
  } else if (command === 'save') {
    save(rest[0]);
  } else if (command === 'publish') {
    await publish(rest[0], rest.slice(1));
  } else {
    console.error('Usage: node scripts/images.mjs list | build | check | save <file> | publish <registry/owner> <tag>...');
    process.exit(1);
  }
} catch (error) {
  console.error(`  ✗ ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
