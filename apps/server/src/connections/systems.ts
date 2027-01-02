/** The systems a team may work in, in the order they are offered. A new one is a row. */

import { AZURE } from './azure.js';
import { BITBUCKET } from './bitbucket.js';
import { GITHUB } from './github.js';
import { GITLAB } from './gitlab.js';
import { JIRA } from './jira.js';
import { LINEAR } from './linear.js';
import type { System, SystemId } from './system.js';

const BY_ID: Readonly<Record<SystemId, System>> = { github: GITHUB, gitlab: GITLAB, bitbucket: BITBUCKET, azure: AZURE, jira: JIRA, linear: LINEAR };

export const SYSTEMS: readonly System[] = Object.values(BY_ID);

export const systemOf = (id: SystemId): System => BY_ID[id];
