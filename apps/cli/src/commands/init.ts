/**
 * @module @recurrsive/cli/commands/init
 *
 * `recurrsive init` — Initialize Recurrsive in a project directory.
 *
 * Reads the directory with the same inventory an analysis takes and says
 * what it will check (the code per language, and when there is none),
 * creates the `.recurrsive/` data directory and `config.json`, and prints
 * the next steps.
 *
 * @packageDocumentation
 */

import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Command } from 'commander';
import { isProgrammingLanguage, languageName, parsedLanguageNames, plural, RecurrsiveConfigSchema, type Language, type RecurrsiveConfig } from '@recurrsive/core';
import { unreadByLanguage } from '@recurrsive/analyzers';
import { inventory, isCheckedCode } from '@recurrsive/engine';
import { projectNameAt } from '../config/loader.js';
import { projectDirProblem } from '../local/project-dir.js';
import {
  banner,
  error,
  success,
  info,
  warning,
  bold,
  cyan,
  green,
  dim,
  header,
} from '../output/terminal.js';

// ---------------------------------------------------------------------------
// What an analysis will read here
// ---------------------------------------------------------------------------

/** What `recurrsive analyze` will read in a directory, from the same inventory the analysis takes. */
export interface ProjectSurvey {
  name: string;
  files: number;
  /** Files of code the rules check, per parsed language, most first. */
  checked: Array<[Language, number]>;
  /** Source files whose code will not be read, per language: one Recurrsive does not parse, or a file too large to. */
  unread: Record<string, number>;
}

/** The project's source files the rules that read code will not read, by language: what the analysis then says of its coverage. */
function unread(entries: Awaited<ReturnType<typeof inventory>>): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const e of entries) {
    if (e.role === 'source' && isProgrammingLanguage(e.language) && !isCheckedCode(e)) counts[e.language] = (counts[e.language] ?? 0) + 1;
  }
  return counts;
}

export async function surveyProject(dir: string): Promise<ProjectSurvey> {
  const entries = await inventory(dir);
  const checked = new Map<Language, number>();
  for (const e of entries) if (isCheckedCode(e)) checked.set(e.language, (checked.get(e.language) ?? 0) + 1);
  return {
    name: projectNameAt(dir),
    files: entries.length,
    checked: [...checked.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
    unread: unread(entries),
  };
}

function printSurvey(survey: ProjectSurvey): void {
  console.log('');
  console.log(`  ${bold('Project:')}  ${cyan(survey.name)}`);
  console.log(`  ${bold('Files:')}    ${plural(survey.files, 'file')} (git-ignored files, node_modules and build output are not read)`);
  if (survey.checked.length > 0) {
    const parts = survey.checked.map(([language, n]) => `${languageName(language)} ${n}`);
    console.log(`  ${bold('Code:')}     ${parts.join(', ')} ${dim('(files the code rules check; vendored and generated ones are not)')}`);
  }
  console.log('');
  if (survey.checked.length === 0) {
    warning(`No ${parsedLanguageNames()} code found here: the rules that read code will not run, and an analysis will say so. ` +
      'Manifests, lockfiles, CI, containers, docs, the git history and credentials written in any file are still read.');
  }
  const notRead = Object.values(survey.unread).reduce((n, count) => n + count, 0);
  if (notRead > 0) {
    info(`${plural(notRead, 'source file')} will not be read by the rules that read code (${unreadByLanguage(survey.unread)}): Recurrsive reads ${parsedLanguageNames()}.`);
  }
}

/**
 * The configuration `init` writes: the project's name and every analyzer
 * enabled; everything else is the defaults the loader fills in.
 */
function buildConfig(name: string): RecurrsiveConfig {
  return RecurrsiveConfigSchema.parse({
    version: '1',
    project: { name },
    analyzers: { enabled: ['*'], disabled: [] },
    output: { format: 'markdown', directory: '.recurrsive' },
  });
}

// ---------------------------------------------------------------------------
// Command Registration
// ---------------------------------------------------------------------------

/**
 * Register the `init` command on the Commander program.
 *
 * @param program - The Commander program instance.
 */
export function registerInitCommand(program: Command): void {
  program
    .command('init')
    .description('Initialize Recurrsive in a project')
    .argument('[path]', 'Path to the project root', '.')
    .option('-f, --force', 'Overwrite existing configuration')
    .action(async (pathArg: string, opts: { force?: boolean }) => {
      const projectDir = resolve(pathArg);
      const recurrsiveDir = join(projectDir, '.recurrsive');
      const configPath = join(recurrsiveDir, 'config.json');

      banner();
      const pathProblem = projectDirProblem(projectDir);
      if (pathProblem) {
        error(pathProblem);
        process.exitCode = 1;
        return;
      }

      // Check for existing config
      if (existsSync(configPath) && !opts.force) {
        warning(
          `Recurrsive is already initialized in ${cyan(projectDir)}`,
        );
        info(`Use ${bold('--force')} to reinitialize.`);
        return;
      }

      info(`Reading ${cyan(projectDir)} as an analysis will...`);
      const survey = await surveyProject(projectDir);
      printSurvey(survey);

      // Create .recurrsive directory
      await mkdir(recurrsiveDir, { recursive: true });
      await mkdir(join(recurrsiveDir, 'reports'), { recursive: true });

      // Generate and write config
      const config = buildConfig(survey.name);
      await writeFile(configPath, JSON.stringify(config, null, 2) + '\n', 'utf-8');
      success(`Created ${dim(configPath)}`);

      // Write .gitignore for .recurrsive
      const gitignorePath = join(recurrsiveDir, '.gitignore');
      if (!existsSync(gitignorePath)) {
        // What an analysis writes here is this machine's (results, reports, the graph, the run history);
        // the configuration is the project's, the gate's rules among it, and is kept with the code
        const gitignoreContent = [
          '# Recurrsive writes its results here; the configuration is the project\'s and is committed',
          '*',
          '!.gitignore',
          '!config.json',
          '!config.yaml',
          '!config.yml',
          '',
        ].join('\n');
        await writeFile(gitignorePath, gitignoreContent, 'utf-8');
        success(`Created ${dim(gitignorePath)}`);
      }

      // Print next steps
      header('Next Steps');

      console.log(`  ${green('1.')} Run your first analysis:`);
      console.log(`     ${bold(cyan('recurrsive analyze'))}`);
      console.log('');
      console.log(`  ${green('2.')} View discovered opportunities:`);
      console.log(`     ${bold(cyan('recurrsive opportunities'))}`);
      console.log('');
      console.log(`  ${green('3.')} Check project health:`);
      console.log(`     ${bold(cyan('recurrsive health'))}`);
      console.log('');
      console.log(`  ${green('4.')} Explore the knowledge graph:`);
      console.log(`     ${bold(cyan('recurrsive graph --stats'))}`);
      console.log('');
      console.log(
        dim('  Edit .recurrsive/config.json to choose the analyzers, the output directory and the gate\'s thresholds (gate). ') +
          dim('Commit it: the project\'s gate is read from the repository wherever it is analyzed.'),
      );
      console.log('');

      success('Recurrsive initialized successfully! 🚀');
    });
}
