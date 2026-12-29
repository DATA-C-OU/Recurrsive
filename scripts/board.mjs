#!/usr/bin/env node
/**
 * Who is working on what, computed from git, never kept by hand.
 *
 *   node scripts/board.mjs [--no-fetch] [--json] [--landed] [--remote origin] [--days 14]
 *
 * A branch on the remote is a claim (AGENTS.md). This reads every branch of
 * the remote against its main branch and says:
 *
 * - **In flight**: branches holding changes main does not have, with when each
 *   last moved, how far it is ahead and behind, whether it merges cleanly, and
 *   its claim: the line its own commits add to docs/ROADMAP.md naming it.
 * - **The same work on two branches**: one branch whose commits are all on
 *   another, or whose changes another holds as its own patches.
 * - **Branches changing the same files**: two pieces of work that will meet.
 * - **Stale claims on main**: a line of main's roadmap that says a branch is in
 *   progress when it has landed or is gone, or that a pull request is open when
 *   main holds its merge.
 * - **Reached main without a merge commit**: a direct push or a squash, which
 *   AGENTS.md rules out, in the last `--days` days.
 * - **Landed**: branches whose work is in main however it got there (a merge,
 *   the same patches, or the same file contents after a squash), still on the
 *   remote. `--landed` prints their names alone, one per line.
 * - **Apart**: branches that share no history with main (a project kept to try
 *   the product on, say): there is nothing of theirs to merge.
 *
 * It fetches first (`git fetch --prune`) unless told `--no-fetch`: a board read
 * from stale refs is the drift it exists to prevent. So is one read from part of
 * the history, which a cloud session's clone has: a shallow clone is given the
 * rest, once, and with `--no-fetch` this says what it cannot tell. `--json` prints the same
 * board as one JSON object. Only git is read: pull requests, reviews and
 * checks are on the forge, and this says nothing about them it cannot prove
 * from the history.
 */

import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const DAY = 24 * 60 * 60 * 1000;

const remote = flag('--remote') ?? 'origin';
const days = Number(flag('--days') ?? 14);
/** A branch is quiet after this many days without a commit, and stale after the second. */
const QUIET_DAYS = 3;
const STALE_DAYS = 14;
const now = flag('--now') ? Date.parse(flag('--now')) : Date.now();
/** The record every branch edits: overlapping on it says nothing about the work. */
const ROADMAP = 'docs/ROADMAP.md';
const RECORDS = new Set([ROADMAP, 'CHANGELOG.md']);
/** Branches a bot opens: they claim nothing in the roadmap. */
const BOT = /^(dependabot|renovate)\//;
/** Words that, next to a branch's name, claim work under way on it: "in progress on `x`", "`x` (in flight)". */
const UNDER_WAY = /\b(in progress|in flight|under way|being built|claimed)\b/i;
const OPEN_PR = /\bPR #(\d+)\b[^.;]*?\b(open|remains open|in review|awaiting review)\b/gi;

function git(...gitArgs) {
  return execFileSync('git', ['-c', 'core.quotepath=off', ...gitArgs], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
}
/** A git command whose exit status is the answer. */
function gitStatus(...gitArgs) {
  return spawnSync('git', ['-c', 'core.quotepath=off', ...gitArgs], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
}
const lines = (text) => text.split('\n').filter(Boolean);
const literal = (paths) => paths.map((p) => `:(literal)${p}`);

const isShallow = () => git('rev-parse', '--is-shallow-repository').trim() === 'true';
let fetched = false;
if (!args.includes('--no-fetch')) {
  git('fetch', '--prune', '--quiet', ...(isShallow() ? ['--unshallow'] : []), remote);
  fetched = true;
}
const shallow = isShallow();

const prefix = `refs/remotes/${remote}/`;
const head = gitStatus('symbolic-ref', '--quiet', `${prefix}HEAD`).stdout.trim();
const mainName = flag('--main') ?? (head.startsWith(prefix) ? head.slice(prefix.length) : 'main');
const mainRef = `${prefix}${mainName}`;
const mainCommit = git('rev-parse', mainRef).trim();
const mainDate = git('log', '-1', '--format=%cI', mainRef).trim();

const refs = lines(git('for-each-ref', '--format=%(refname)%00%(objectname)%00%(committerdate:iso-strict)%00%(authorname)', prefix))
  .map((line) => {
    const [ref, commit, date, author] = line.split('\0');
    return { ref, name: ref.slice(prefix.length), commit, date, author };
  })
  .filter((b) => b.name !== 'HEAD' && b.name !== mainName);
const merged = new Set(lines(git('for-each-ref', `--merged=${mainRef}`, '--format=%(refname)', prefix)));
const daysSince = (date) => Math.floor((now - Date.parse(date)) / DAY);

/** The paths a branch changes since it left main, with what it did to each. */
function changes(base, tip) {
  const out = git('diff', '--name-status', '--no-renames', '-z', base, tip).split('\0');
  const files = [];
  for (let i = 0; i + 1 < out.length; i += 2) if (out[i]) files.push({ status: out[i], path: out[i + 1] });
  return files;
}

/** The content of each path at a commit (absent when the path does not exist there). */
function blobsAt(commit, paths) {
  const blobs = new Map();
  for (let i = 0; i < paths.length; i += 500) {
    for (const entry of git('ls-tree', '-r', '-z', '--full-tree', commit, '--', ...literal(paths.slice(i, i + 500))).split('\0')) {
      const tab = entry.indexOf('\t');
      if (tab > 0) blobs.set(entry.slice(tab + 1), entry.slice(0, tab).split(' ')[2]);
    }
  }
  return blobs;
}

/** Every content each path has had on main since the branch left it ("" for a deletion). */
function contentsOnMain(base, paths) {
  const seen = new Set();
  for (let i = 0; i < paths.length; i += 500) {
    const raw = git('log', '--format=', '--raw', '-z', '--no-abbrev', '--no-renames', `${base}..${mainRef}`, '--', ...literal(paths.slice(i, i + 500))).split('\0');
    for (let j = 0; j + 1 < raw.length; j += 2) {
      const meta = raw[j].replace(/^\n+/, '');
      if (!meta.startsWith(':')) continue;
      const blob = meta.split(' ')[3];
      seen.add(`${raw[j + 1]}\0${/^0+$/.test(blob) ? '' : blob}`);
    }
  }
  return seen;
}

/** Whether every commit of the branch has an equivalent patch on `upstream`. */
function samePatches(upstream, tip) {
  const marks = lines(git('cherry', upstream, tip)).map((l) => l[0]);
  return marks.length > 0 && marks.every((m) => m === '-');
}

/** The files a merge of the branch into main would leave in conflict; null when this git cannot say. */
function conflicts(tip) {
  const result = gitStatus('merge-tree', '--write-tree', '--name-only', '--no-messages', mainRef, tip);
  if (result.status === 0) return [];
  if (result.status !== 1) return null;
  return lines(result.stdout).slice(1);
}

const names = new Set(refs.map((b) => b.name));
const landed = [];
const apart = [];
const inFlight = [];
for (const b of refs) {
  if (merged.has(b.ref)) {
    landed.push({ branch: b.name, how: 'merged' });
    continue;
  }
  // Exit status 1, and nothing said: the two have no commit in common
  const shared = gitStatus('merge-base', mainRef, b.commit);
  if (shared.status === 1) {
    apart.push({ branch: b.name, date: b.date, why: shallow ? 'this clone is shallow and holds no commit it shares with main (without --no-fetch, the board fetches the rest)' : 'it shares no history with main' });
    continue;
  }
  if (shared.status !== 0) throw new Error(`git merge-base ${mainRef} ${b.name}: ${shared.stderr}`);
  const base = shared.stdout.trim();
  const files = changes(base, b.commit);
  const paths = files.map((f) => f.path);
  const tipBlobs = blobsAt(b.commit, paths);
  const onMain = contentsOnMain(base, paths);
  const filesOnMain = paths.filter((p) => onMain.has(`${p}\0${tipBlobs.get(p) ?? ''}`)).length;
  if (files.length === 0 || samePatches(mainRef, b.commit)) {
    landed.push({ branch: b.name, how: files.length === 0 ? 'changes nothing main lacks' : 'same patches' });
    continue;
  }
  if (filesOnMain === files.length) {
    landed.push({ branch: b.name, how: 'same contents' });
    continue;
  }
  const added = lines(git('diff', '--no-color', '-U0', base, b.commit, '--', ROADMAP))
    .filter((l) => l.startsWith('+') && !l.startsWith('+++'))
    .map((l) => l.slice(1).trim());
  const claim = added.find((l) => l.includes(`\`${b.name}\``)) ?? null;
  const namesOthers = [...new Set(added.flatMap((l) => [...l.matchAll(/`([^`\s]+\/[^`\s]+)`/g)].map((m) => m[1])))].filter((n) => n !== b.name && names.has(n));
  const age = daysSince(b.date);
  inFlight.push({
    branch: b.name,
    commit: b.commit,
    date: b.date,
    author: b.author,
    bot: BOT.test(b.name),
    ahead: Number(git('rev-list', '--count', `${mainRef}..${b.commit}`).trim()),
    behind: Number(git('rev-list', '--count', `${b.commit}..${mainRef}`).trim()),
    files: paths,
    filesOnMain,
    days: age,
    activity: age > STALE_DAYS ? 'stale' : age > QUIET_DAYS ? 'quiet' : 'active',
    claim,
    namesOthers,
    onlyRoadmap: paths.length === 1 && paths[0] === ROADMAP,
    conflicts: conflicts(b.commit),
  });
}
inFlight.sort((a, b) => Date.parse(b.date) - Date.parse(a.date) || a.branch.localeCompare(b.branch));
landed.sort((a, b) => a.branch.localeCompare(b.branch));
apart.sort((a, b) => a.branch.localeCompare(b.branch));

/** Branches whose work is all on another in-flight branch: a copy, or the base of a stack that must land first. */
const sameWork = [];
const overlaps = [];
const isAncestor = (a, b) => gitStatus('merge-base', '--is-ancestor', a, b).status === 0;
const holds = (a, b) => a.commit !== b.commit && isAncestor(a.commit, b.commit);
for (const a of inFlight) {
  const alsoOn = inFlight.filter((b) => b !== a && !b.bot && (a.commit === b.commit ? a.branch > b.branch : holds(a, b))).map((b) => b.branch);
  if (alsoOn.length) sameWork.push({ branch: a.branch, alsoOn, how: 'every commit' });
}
const contained = new Set(sameWork.map((s) => s.branch));
// Two pieces of work that will meet: neither is stale, neither is a part of another, and they change the same files
const live = inFlight.filter((b) => b.activity !== 'stale' && !contained.has(b.branch));
for (let i = 0; i < live.length; i++) {
  for (let j = i + 1; j < live.length; j++) {
    const [a, b] = [live[i], live[j]];
    const shared = a.files.filter((f) => !RECORDS.has(f) && b.files.includes(f));
    if (shared.length === 0) continue;
    if (samePatches(b.commit, a.commit)) sameWork.push({ branch: a.branch, alsoOn: [b.branch], how: 'every change' });
    else if (samePatches(a.commit, b.commit)) sameWork.push({ branch: b.branch, alsoOn: [a.branch], how: 'every change' });
    else overlaps.push({ branches: [a.branch, b.branch], files: shared });
  }
}

const mainSubjects = lines(git('log', '--format=%s', mainRef));
const mergedPulls = new Set(mainSubjects.flatMap((s) => [...s.matchAll(/^Merge pull request #(\d+) |\(#(\d+)\)$/g)].map((m) => m[1] ?? m[2])));
const flightNames = new Set(inFlight.map((b) => b.branch));
const landedNames = new Set(landed.map((b) => b.branch));
const staleClaims = [];
const mainRoadmap = gitStatus('show', `${mainRef}:${ROADMAP}`).stdout ?? '';
/** What a branch name looks like here: a prefix some branch of the remote uses (or AGENTS.md names), then a name, not a file. */
const prefixes = new Set(['claude', 'feat', 'fix', ...refs.map((b) => b.name.split('/')[0])]);
const branchLike = (name) => prefixes.has(name.split('/')[0]) && !/\.[a-z]{1,4}$/i.test(name);
mainRoadmap.split('\n').forEach((text, i) => {
  for (const match of text.matchAll(/`([^`\s]+\/[^`\s]+)`/g)) {
    const name = match[1];
    if (!branchLike(name) || flightNames.has(name)) continue;
    // The claim is said next to the name, within its sentence: before it, or in a parenthesis after it
    const before = text.slice(Math.max(0, match.index - 40), match.index).split(/[.`]/).pop();
    const after = text.slice(match.index + match[0].length, match.index + match[0].length + 25).split(/[.`]/)[0];
    if (!UNDER_WAY.test(before) && !UNDER_WAY.test(after)) continue;
    staleClaims.push({ line: i + 1, name, why: landedNames.has(name) ? 'it has landed in main' : 'no such branch on the remote', text: text.trim() });
  }
  for (const [, number] of text.matchAll(OPEN_PR)) {
    if (mergedPulls.has(number)) staleClaims.push({ line: i + 1, name: `#${number}`, why: 'main holds its merge', text: text.trim() });
  }
});

/** Commits a shallow clone holds without what came before them: git sees no parents, and takes a merge for none. */
const edges = new Set(shallow ? lines(readFileSync(git('rev-parse', '--git-path', 'shallow').trim(), 'utf8')) : []);
const outsideMerge = lines(git('log', '--first-parent', '--no-merges', `--since=${new Date(now - days * DAY).toISOString()}`, '--format=%H%x00%cI%x00%an%x00%s', mainRef)).map((line) => {
  const [commit, date, author, subject] = line.split('\0');
  const pull = /\(#(\d+)\)$/.exec(subject);
  return { commit, date, author, subject, how: pull ? `squash of #${pull[1]}` : 'pushed directly' };
}).filter((c) => !edges.has(c.commit));

const sameWorkSays = (s) => `${s.how === 'every change' ? 'its changes are all' : 'its commits are all'} on ${s.alsoOn.join(', ')}`;
/** One line per branch that needs a decision, with every reason; then main's stale claims and the merges around the rule. */
const reasons = new Map();
const reason = (branch, text) => reasons.set(branch, [...(reasons.get(branch) ?? []), text]);
for (const s of sameWork) reason(s.branch, sameWorkSays(s));
for (const b of inFlight) {
  if (!b.bot && !b.claim) reason(b.branch, `no line of its roadmap names it${b.namesOthers.length ? ` (it names ${b.namesOthers.join(', ')})` : ''}`);
  if (b.activity === 'stale') reason(b.branch, `no commit for ${b.days} days`);
  if (b.onlyRoadmap && b.activity !== 'active') reason(b.branch, 'it changes nothing but the roadmap');
}
const attention = [
  ...staleClaims.map((c) => `${ROADMAP}:${c.line} on main names ${c.name} as under way, but ${c.why}`),
  ...[...reasons].map(([branch, texts]) => `${branch}: ${texts.join('; ')}`),
  ...outsideMerge.map((c) => `${c.commit.slice(0, 7)} reached main without a merge commit (${c.how})`),
];

const board = {
  remote,
  fetched,
  main: { branch: mainName, commit: mainCommit, date: mainDate },
  inFlight,
  sameWork,
  overlaps,
  staleClaims,
  outsideMerge,
  landed,
  apart,
  attention,
};

if (args.includes('--json')) {
  console.log(JSON.stringify(board, null, 2));
} else if (args.includes('--landed')) {
  for (const b of landed) console.log(b.branch);
} else {
  const out = [];
  const short = (c) => c.slice(0, 7);
  const list = (items, max = 3) => (items.length > max ? `${items.slice(0, max).join(', ')} and ${items.length - max} more` : items.join(', '));
  out.push(`${remote}/${mainName} at ${short(mainCommit)} (${mainDate.slice(0, 10)})${fetched ? '' : ', not fetched: as of the last fetch'}`);
  out.push('', `In flight (${inFlight.length})`);
  if (inFlight.length === 0) out.push('  nothing: every branch on the remote has landed');
  for (const b of inFlight) {
    const merge = b.conflicts === null ? 'merge not checked' : b.conflicts.length ? `conflicts with main in ${list(b.conflicts)}` : 'merges cleanly';
    const part = b.filesOnMain ? `, ${b.filesOnMain} already on main` : '';
    out.push(`  ${b.branch}  ${b.date.slice(0, 10)} ${b.activity}, ${b.ahead} ahead, ${b.behind} behind, ${b.files.length} ${b.files.length === 1 ? 'file' : 'files'}${part}, ${merge}`);
    if (b.bot) out.push('    a dependency update a bot opened');
    else if (b.claim) out.push(`    claim: ${b.claim.length > 160 ? `${b.claim.slice(0, 157)}...` : b.claim}`);
    else out.push(`    claim: none (no line it adds to the roadmap names it${b.namesOthers.length ? `; it names ${b.namesOthers.join(', ')}` : ''})`);
  }
  if (sameWork.length) {
    out.push('', 'The same work on two branches');
    for (const s of sameWork) out.push(`  ${s.branch}: ${sameWorkSays(s)}`);
  }
  if (overlaps.length) {
    out.push('', 'Branches changing the same files');
    for (const o of overlaps) out.push(`  ${o.branches.join(' and ')}: ${list(o.files)}`);
  }
  if (staleClaims.length) {
    out.push('', "Stale claims on main's roadmap");
    for (const c of staleClaims) out.push(`  ${ROADMAP}:${c.line} names ${c.name} as under way, but ${c.why}`);
  }
  if (outsideMerge.length) {
    out.push('', `Reached main without a merge commit (last ${days} days)`);
    for (const c of outsideMerge) out.push(`  ${short(c.commit)} ${c.date.slice(0, 10)} ${c.how}: ${c.subject}`);
  }
  if (apart.length) {
    out.push('', 'Apart from main');
    for (const b of apart) out.push(`  ${b.branch}  ${b.date.slice(0, 10)}: ${b.why}`);
  }
  out.push('', `Landed, still on the remote: ${landed.length} (names: node scripts/board.mjs --landed)`);
  out.push('', attention.length ? `Needs someone: ${attention.length}` : 'Nothing needs anyone.');
  for (const a of attention) out.push(`  - ${a}`);
  console.log(out.join('\n'));
}
