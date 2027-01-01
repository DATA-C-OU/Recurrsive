/**
 * The pipeline this runs in, if it runs in one: what the change it checks is
 * to be judged against, and where what was found is read. Each says both in
 * its environment, so nothing has to be written in a pipeline's file but the
 * command. What a row needs of a vendor is from its documentation
 * (packages/presentation/src/annotations.ts has the addresses).
 */

import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { git, gitLine, type ChangeReport } from '#engine';
import { asCodeQuality, asLoggingCommand, asWorkflowCommand, changeMarkdown, commandsNothing, remarksOf } from '#presentation';

type Env = Readonly<Record<string, string | undefined>>;

/** What a pipeline knows of the change it checks. */
interface Checked {
  /** What is checked out is the merge the pipeline made of the change: its first parent is the base, and no name for it is as exact. */
  merge?: boolean;
  /** A commit of the branch the change goes to, or that branch. The base is where the change leaves it. */
  commit?: string;
  branch?: string;
}

export interface Pipeline {
  name: string;
  /** What it checks; null when that is no change (a schedule, a tag). */
  checked: (head: string) => Checked | null;
  /** Hands over what a change does, and says what is left to do for it to be read. */
  tell: (report: ChangeReport, under: string) => string | undefined;
}

/** What is written for the pipeline itself: everything else this program prints is made to command none ({@link commandNoPipeline}). */
let command: (line: string) => void = (line) => void process.stdout.write(`${line}\n`);

/** A job's summary takes a megabyte: GitHub refuses one that is longer. */
const LONGEST_SUMMARY = 1_000_000;
function summaryOf(report: ChangeReport): string {
  const text = changeMarkdown(report);
  return text.length <= LONGEST_SUMMARY ? text : `${text.slice(0, text.lastIndexOf('\n', LONGEST_SUMMARY))}\n\nThe rest is in the job's log.\n`;
}

const isCommit = (said: string | undefined): said is string => said !== undefined && /^(?!0+$)[0-9a-f]{40,64}$/.test(said);

/** What GitHub says of the event that started the job. */
interface GitHubEvent { pull_request?: { base?: { sha?: string } }; merge_group?: { base_sha?: string }; before?: string }

const PIPELINES: ReadonlyArray<{ here: (env: Env) => boolean; as: (env: Env) => Pipeline }> = [
  {
    // Gitea and Forgejo set these too, and read the same commands
    here: (env) => env['GITHUB_ACTIONS'] === 'true',
    as: (env) => ({
      name: 'GitHub Actions',
      checked: (head) => {
        const event = env['GITHUB_EVENT_PATH'] ? (JSON.parse(readFileSync(env['GITHUB_EVENT_PATH'], 'utf8')) as GitHubEvent) : {};
        if (event.pull_request) return { merge: head === env['GITHUB_SHA'], commit: event.pull_request.base?.sha, branch: env['GITHUB_BASE_REF'] };
        const commit = event.merge_group?.base_sha ?? event.before;
        return isCommit(commit) ? { commit } : null;
      },
      tell: (report, under) => {
        for (const remark of remarksOf(report, under)) command(asWorkflowCommand(remark));
        if (env['GITHUB_STEP_SUMMARY']) appendFileSync(env['GITHUB_STEP_SUMMARY'], summaryOf(report));
        return undefined;
      },
    }),
  },
  {
    here: (env) => env['GITLAB_CI'] === 'true',
    as: (env) => ({
      name: 'GitLab CI/CD',
      checked: () => {
        // The second is there only where GitLab checks the merge: what is checked out then stands on it
        const commit = env['CI_MERGE_REQUEST_TARGET_BRANCH_SHA'] || env['CI_MERGE_REQUEST_DIFF_BASE_SHA'] || env['CI_COMMIT_BEFORE_SHA'];
        return isCommit(commit) ? { commit } : null;
      },
      tell: (report, under) => {
        const file = 'gl-code-quality-report.json';
        writeFileSync(join(env['CI_PROJECT_DIR'] ?? '.', file), asCodeQuality(remarksOf(report, under)));
        return `${file} is written: the merge request shows it when the job keeps it (artifacts: reports: codequality: ${file}).`;
      },
    }),
  },
  {
    here: (env) => env['TF_BUILD'] === 'True',
    as: (env) => ({
      name: 'Azure Pipelines',
      checked: (head) => {
        const branch = env['SYSTEM_PULLREQUEST_TARGETBRANCH']?.replace(/^refs\/heads\//, '');
        return branch ? { branch, merge: /^refs\/pull\/\d+\/merge$/.test(env['BUILD_SOURCEBRANCH'] ?? '') && env['BUILD_SOURCEVERSION'] === head } : null;
      },
      tell: (report, under) => {
        for (const remark of remarksOf(report, under)) command(asLoggingCommand(remark));
        const file = join(env['AGENT_TEMPDIRECTORY'] ?? '.', 'what-this-change-does.md');
        writeFileSync(file, summaryOf(report));
        command(`##vso[task.uploadsummary]${file}`);
        return undefined;
      },
    }),
  },
  {
    here: (env) => Boolean(env['BITBUCKET_BUILD_NUMBER']),
    as: (env) => ({
      name: 'Bitbucket Pipelines',
      checked: () => (isCommit(env['BITBUCKET_PR_DESTINATION_COMMIT']) || env['BITBUCKET_PR_DESTINATION_BRANCH']
        ? { commit: env['BITBUCKET_PR_DESTINATION_COMMIT'], branch: env['BITBUCKET_PR_DESTINATION_BRANCH'] }
        : null),
      tell: () => undefined,
    }),
  },
];

/** The pipeline this runs in, or null. */
export function pipelineHere(env: Env = process.env): Pipeline | null {
  return PIPELINES.find(({ here }) => here(env))?.as(env) ?? null;
}

/**
 * A pipeline reads what its programs print for commands, and this one prints
 * code somebody else may have written. In a pipeline, whatever is printed from
 * here on commands nothing but what {@link Pipeline.tell} says.
 */
export function commandNoPipeline(streams: readonly NodeJS.WriteStream[] = [process.stdout, process.stderr], env: Env = process.env): void {
  if (!pipelineHere(env)) return;
  for (const stream of streams) {
    const write = stream.write.bind(stream) as (chunk: unknown, ...rest: unknown[]) => boolean;
    if (stream === streams[0]) command = (line) => void write(`${line}\n`);
    stream.write = ((chunk: unknown, ...rest: unknown[]) => write(typeof chunk === 'string' ? commandsNothing(chunk) : chunk, ...rest)) as typeof stream.write;
  }
}

/** Whether a checkout has a commit. */
const has = (root: string, commit: string): Promise<boolean> => git(root, ['cat-file', '-e', `${commit}^{commit}`]).then(() => true, () => false);

/** A commit of this checkout's origin, or the tip of a branch there, fetched when the checkout does not have it: a pipeline's often has one commit. */
async function bring(root: string, { commit, branch }: Pick<Checked, 'commit' | 'branch'>): Promise<string> {
  if (isCommit(commit) && (await has(root, commit))) return commit;
  if (!isCommit(commit) && branch) {
    const here = await gitLine(root, ['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${branch}^{commit}`]).catch(() => '');
    if (here) return here;
  }
  const asked = isCommit(commit) ? commit : `refs/heads/${branch}`;
  try {
    await git(root, ['fetch', '--quiet', '--no-tags', '--depth=1', 'origin', asked]);
    return await gitLine(root, ['rev-parse', '--verify', '--quiet', 'FETCH_HEAD^{commit}']);
  } catch (err) {
    const why = err instanceof Error ? err.message.trim().split('\n').at(-1) : String(err);
    throw new Error(`The base of this change, ${isCommit(commit) ? commit.slice(0, 10) : branch}, is not in this checkout and could not be fetched (${why}). Check out its history before this (in GitHub Actions, actions/checkout with fetch-depth: 0).`);
  }
}

/** Where the checkout leaves a commit, with as much history fetched as that takes; the commit itself where the two share none that can be had. */
async function leaves(root: string, head: string, commit: string): Promise<string> {
  const meets = (): Promise<string> => gitLine(root, ['merge-base', 'HEAD', commit]).catch(() => '');
  const here = await meets();
  if (here) return here;
  if ((await gitLine(root, ['rev-parse', '--is-shallow-repository'])) !== 'true') return commit;
  await git(root, ['fetch', '--quiet', '--no-tags', '--deepen=1000', 'origin', head, commit]).catch(() => '');
  return (await meets()) || commit;
}

/** The commit a pipeline's change is judged against; undefined when it checks none, which leaves it to where HEAD leaves the default branch. */
export async function baseIn(pipeline: Pipeline, root: string): Promise<string | undefined> {
  const head = await gitLine(root, ['rev-parse', 'HEAD']).catch(() => '');
  const checked = head ? pipeline.checked(head) : null;
  if (!checked) return undefined;
  if (checked.merge) {
    // Read from the commit itself: a checkout of one commit says it has no parents
    const [message = ''] = (await git(root, ['cat-file', '-p', 'HEAD'])).split('\n\n');
    const [first, second] = [...message.matchAll(/^parent ([0-9a-f]+)$/gm)].map((m) => m[1]!);
    if (first && second) return bring(root, { commit: first });
  }
  return leaves(root, head, await bring(root, checked));
}

/** Where a directory is in its repository: `apps/web/`, or '' at the root. */
export const placeInRepository = (root: string): Promise<string> => gitLine(root, ['rev-parse', '--show-prefix']).catch(() => '');
