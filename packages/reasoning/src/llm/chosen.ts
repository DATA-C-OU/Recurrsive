/**
 * The model a person chose on their own computer: once, for the terminal, an
 * agent's tools and the dashboard `open` starts. What the environment names
 * comes before it, as a setting given to one command does.
 */

import { mkdir, readFile, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { putInPlace, userConfigDir } from '#engine';
import { modelOf, type Model } from './models.js';
import { choiceInEnvironment, type ModelChoice } from './providers.js';

/** Beside their sign-in, and readable by them alone: the key is in it. */
const chosenAt = (): string => join(userConfigDir(), 'model.json');

/** What they chose; null when they chose none. */
export async function choiceKept(): Promise<ModelChoice | null> {
  try {
    const kept = JSON.parse(await readFile(chosenAt(), 'utf-8')) as Partial<ModelChoice>;
    return typeof kept.provider === 'string' && typeof kept.model === 'string' ? (kept as ModelChoice) : null;
  } catch {
    return null;
  }
}

export async function keepChoice(choice: ModelChoice): Promise<void> {
  const path = chosenAt();
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await putInPlace(path, `${JSON.stringify(choice, null, 2)}\n`, 0o600);
}

export const forgetChoice = (): Promise<void> => rm(chosenAt(), { force: true });

/** What is asked on this computer, and where that was said; null when nobody said. */
export async function choiceHere(): Promise<{ choice: ModelChoice; from: 'environment' | 'saved' } | null> {
  const named = choiceInEnvironment();
  if (named) return { choice: named, from: 'environment' };
  const kept = await choiceKept();
  return kept && { choice: kept, from: 'saved' };
}

/** The model asked on this computer; null when there is none. */
export async function modelHere(): Promise<Model | null> {
  const here = await choiceHere();
  return here && modelOf(here.choice);
}
