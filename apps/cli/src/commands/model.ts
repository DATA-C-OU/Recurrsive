/**
 * @module cli/commands/model
 *
 * `model`: the language model asked on this computer, chosen once for the
 * terminal (`analyze --explain`, `fix`), an agent's tools and the dashboard
 * `open` starts. Nothing needs one to find, rank or judge.
 *
 * @packageDocumentation
 */

import type { Command } from 'commander';
import { counted, PRODUCT } from '#core';
import { askedName, choiceHere, forgetChoice, keepChoice, modelsOf, NoModelsError, PROVIDERS, usualOf, type ListedModel, type ModelChoice, type Provider } from '#reasoning';
import { prompt, readStdin } from '../prompt.js';
import { bold, cyan, dim, error, header, info, success } from '../output/terminal.js';

interface ModelFlags { model?: string; baseUrl?: string; keyStdin?: boolean; forget?: boolean; json?: boolean }

const offered = PROVIDERS.filter((p) => !p.isUnlisted);
/** How many of a long list are shown to choose from by number; any other by its name. */
const SHOWN = 20;

/** What is asked now, and how to choose. */
async function say(json: boolean): Promise<void> {
  const here = await choiceHere();
  if (json) {
    console.log(JSON.stringify(here ? { provider: here.choice.provider, model: here.choice.model, base_url: here.choice.baseUrl ?? null, from: here.from } : null, null, 2));
    return;
  }
  header('Language model');
  if (here) {
    success(`${bold(here.choice.model)}, from ${askedName(here.choice)}${here.from === 'environment' ? ` ${dim(`(named in this environment: ${PRODUCT.setting('LLM_PROVIDER')}, ${PRODUCT.setting('LLM_MODEL')}, ${PRODUCT.setting('LLM_API_KEY')})`)}` : ''}`);
  } else {
    info('None is chosen. Findings, their order and the gate never need one. With one, findings are explained, fixes are written and proven, and you can ask in your own words.');
  }
  console.log(`\n  ${here ? 'To choose another' : 'To choose one'}:  ${cyan(`${PRODUCT.command} model <who>`)}\n`);
  for (const { id, name } of offered) console.log(`    ${id.padEnd(12)}${dim(name)}`);
  console.log('');
}

/** The key for a provider: given by a script, or typed unseen. */
async function keyFor(provider: Provider, fromStdin: boolean): Promise<string | undefined> {
  if (provider.isLocal) return undefined;
  if (fromStdin) return (await readStdin()).trim() || undefined;
  if (provider.keysAt) info(`${provider.name} gives a key at ${provider.keysAt}`);
  return (await prompt(`  ${bold(provider.keysAt ? 'Key' : 'Key, if it asks for one')}: `, true)).trim() || undefined;
}

/** Which of them: the one named, or the person's pick, the usual one with Enter alone. */
async function pick(provider: Provider, name: string, listed: readonly ListedModel[], named: string | undefined): Promise<string> {
  const usual = usualOf(provider.id, listed);
  const isOne = (id: string): boolean => listed.some((m) => m.id === id);
  if (named !== undefined) {
    if (!isOne(named)) throw new NoModelsError('answer', `${provider.isLocal ? 'There is' : `${name} lists`} no model "${named}"${provider.isLocal ? ' on this computer' : ' for this key'}. There ${listed.length === 1 ? 'is' : 'are'}: ${listed.slice(0, 5).map((m) => m.id).join(', ')}${listed.length > 5 ? ', …' : ''}`);
    return named;
  }
  if (usual !== null && (!process.stdin.isTTY || listed.length === 1)) return usual;
  const some = listed.slice(0, 5).map((m) => m.id).join(', ');
  if (!process.stdin.isTTY) throw new NoModelsError('answer', `Say which of its models:  --model <id>, such as ${some}`);
  const shown = [...listed.filter((m) => m.id === usual), ...listed.filter((m) => m.id !== usual)].slice(0, SHOWN);
  console.log('');
  shown.forEach((m, n) => console.log(`  ${String(n + 1).padStart(2)}  ${m.name}${m.name === m.id ? '' : dim(`  ${m.id}`)}`));
  if (listed.length > shown.length) console.log(dim(`      and ${counted(listed.length - shown.length)} more, by their id`));
  for (;;) {
    const said = (await prompt(`\n  ${bold('Which')} ${dim(usual === null ? '(its number, or its id)' : '(Enter for the first)')}: `)).trim();
    const chosen = said === '' ? usual : shown[Number(said) - 1]?.id ?? said;
    if (chosen !== null && isOne(chosen)) return chosen;
    if (said) error(`There is no "${said}" among them.`);
  }
}

async function choose(who: string, flags: ModelFlags): Promise<void> {
  const provider = offered.find((p) => p.id === who.toLowerCase());
  if (!provider) throw new NoModelsError('address', `Who is "${who}"? One of: ${offered.map((p) => p.id).join(', ')}`);
  if (!provider.baseUrl && provider.id !== 'anthropic' && !flags.baseUrl) throw new NoModelsError('address', `Give its address:  ${PRODUCT.command} model ${provider.id} --base-url https://models.example.com/v1`);
  const key = await keyFor(provider, flags.keyStdin === true);
  const asked: Omit<ModelChoice, 'model'> = { provider: provider.id, ...(key ? { key } : {}), ...(flags.baseUrl ? { baseUrl: flags.baseUrl } : {}) };
  // Its own list proves the key, and costs nothing
  const model = await pick(provider, askedName(asked), await modelsOf(asked), flags.model);
  await keepChoice({ ...asked, model });
  console.log('');
  success(`${bold(model)} is asked from now on: here, by an agent's tools on this computer, and in the dashboard that ${cyan(`${PRODUCT.command} open`)} opens.`);
  info(`${provider.isLocal ? 'It runs on this computer, and nothing leaves it.' : 'What is asked and the code it is about go to it, and it costs what it charges for them.'} Kept for you alone; ${dim(`${PRODUCT.command} model --forget`)} forgets it.`);
  if ((await choiceHere())?.from === 'environment') info(`In this terminal another comes first: the one ${PRODUCT.setting('LLM_API_KEY')} names.`);
}

/** Register the `model` command on the Commander program. */
export function registerModelCommand(program: Command): void {
  program
    .command('model')
    .description('Choose the language model that explains findings, writes fixes and answers questions on this computer: yours, with your key, or one that runs here')
    .argument('[who]', `Who it is from: ${offered.map((p) => p.id).join(', ')}`)
    .option('--model <id>', 'Which of its models (default: asked, or its usual one)')
    .option('--base-url <address>', 'Its address, for one that is none of these')
    .option('--key-stdin', 'Read the key from stdin (for scripts)')
    .option('--forget', 'Forget the one that was chosen, and its key')
    .option('--json', 'Print the one in use as JSON, without its key')
    .action(async (who: string | undefined, flags: ModelFlags) => {
      try {
        if (flags.forget) {
          await forgetChoice();
          success('Forgotten, and its key with it.');
        } else if (who === undefined) await say(flags.json === true);
        else await choose(who, flags);
      } catch (err) {
        if (!(err instanceof NoModelsError)) throw err;
        error(err.message);
        process.exitCode = 1;
      }
    });
}
