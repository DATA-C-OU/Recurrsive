/**
 * Dockerfiles, read as Docker reads them: a continued line is one
 * instruction, a here-document is its text and not instructions, a name
 * given before the first stage (`ARG BASE=node:22`) is put into the images
 * that use it, and a stage built on an earlier one has what that one set.
 * Every rule about containers, and what an image gives the program it
 * starts, is read from here.
 */

export interface Instruction {
  /** In capitals: `FROM`, `CMD`. */
  word: string;
  rest: string;
  /** The line it starts on, from 1. */
  line: number;
}

export interface Stage {
  name?: string;
  /** The image or the earlier stage it is built on, as Docker would read it; absent when a name in it has no value here. */
  image?: string;
  /** The earlier stage it is built on, when it is one. */
  on?: Stage;
  line: number;
  instructions: Instruction[];
}

/** How a here-document starts, and the word that ends it: `RUN <<EOF`, `COPY <<-"END" /etc/x`. */
const HERE_DOCUMENT = /(?<=\s|^)\d*<<-?(["']?)([A-Za-z_]\w*)\1/g;

/** The instructions of a Dockerfile, each whole, with the line it starts on. */
function instructionsOf(content: string): Instruction[] {
  const out: Instruction[] = [];
  const lines = content.split('\n').map((raw) => raw.replace(/\r$/, ''));
  let open: { text: string; line: number } | undefined;
  /** The words that end the here-documents being passed over, in order. */
  let until: string[] = [];
  const close = ({ text, line }: { text: string; line: number }): void => {
    const [, word, rest] = /^([A-Za-z]+)(?:\s+([\s\S]*))?$/.exec(text) ?? [];
    if (word) out.push({ word: word.toUpperCase(), rest: rest?.trim() ?? '', line });
    // One that nothing ends is a shell's own sign, and no document
    if (/^(RUN|COPY|ADD)\b/i.test(text)) until = [...text.matchAll(HERE_DOCUMENT)].map((m) => m[2]!).filter((word) => lines.indexOf(word, line) >= 0);
  };
  lines.forEach((line, i) => {
    if (until.length > 0) {
      if (line.trim() === until[0]) until.shift();
      return;
    }
    // A comment or an empty line inside a continued instruction is passed over, as Docker does
    if (/^\s*(#|$)/.test(line)) return;
    const goesOn = /\\\s*$/.test(line);
    const part = line.replace(/\\\s*$/, '').trim();
    open = open ? { text: `${open.text} ${part}`, line: open.line } : { text: part, line: i + 1 };
    if (goesOn) return;
    close(open);
    open = undefined;
  });
  if (open) close(open);
  return out;
}

/** A text with the names in it put in (`$NAME`, `${NAME}`, `${NAME:-other}`), or nothing when one has no value. */
function withValues(text: string, values: ReadonlyMap<string, string>): string | undefined {
  let known = true;
  const read = text.replace(/\$(?:\{([A-Za-z_]\w*)(?::?-([^}]*))?\}|([A-Za-z_]\w*))/g, (_, braced?: string, otherwise?: string, plain?: string) => {
    const value = values.get((braced ?? plain)!) ?? otherwise;
    if (value === undefined || value === '') known = false;
    return value ?? '';
  });
  return known ? read : undefined;
}

/** The stages of a Dockerfile, in order. */
export function stagesOf(content: string): Stage[] {
  const stages: Stage[] = [];
  /** What is given before the first stage: the only names an image may use. */
  const given = new Map<string, string>();
  for (const instruction of instructionsOf(content)) {
    const stage = stages.at(-1);
    if (instruction.word === 'FROM') {
      const [, written, name] = /^(?:--\S+\s+)*(\S+)(?:\s+AS\s+(\S+))?/i.exec(instruction.rest) ?? [];
      if (!written) continue;
      const image = withValues(written.replace(/^["']|["']$/g, ''), given);
      const on = stages.find((s) => s.name !== undefined && s.name === image?.toLowerCase());
      stages.push({ line: instruction.line, instructions: [], ...(name ? { name: name.toLowerCase() } : {}), ...(image !== undefined ? { image } : {}), ...(on ? { on } : {}) });
    } else if (stage) stage.instructions.push(instruction);
    else if (instruction.word === 'ARG') {
      const [, name, value] = /^([A-Za-z_]\w*)=(.*)$/.exec(instruction.rest) ?? [];
      const read = value === undefined ? undefined : withValues(value.trim().replace(/^["']|["']$/g, ''), given);
      if (name && read !== undefined) given.set(name, read);
    }
  }
  return stages;
}

/** The stage that is shipped (the last: what is built when none is asked for) and those it is built on, from it down. */
export function shippedStages(stages: readonly Stage[]): Stage[] {
  const chain: Stage[] = [];
  for (let at = stages.at(-1); at; at = at.on) chain.push(at);
  return chain;
}

/** The last instruction of one of these kinds that holds in the shipped image, looked for from it down. */
function lastOf(chain: readonly Stage[], ...words: string[]): Instruction | undefined {
  for (const stage of chain) {
    const found = stage.instructions.filter((i) => words.includes(i.word)).at(-1);
    if (found) return found;
  }
  return undefined;
}

/** What a container is started with, in both the forms it is written in: `["node", "server.js"]`, `node server.js`. */
function commandOf(instruction: Instruction | undefined): string[] {
  if (!instruction) return [];
  const list = /^\[([\s\S]*)\]$/.exec(instruction.rest)?.[1];
  const parts = list !== undefined ? [...list.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]!) : instruction.rest.split(/\s+/);
  return parts.filter((part) => part !== '');
}

/** A program in the image that is a server by itself: with no command of its own, the image still starts it. */
const SERVES_BY_ITSELF = /(^|\/)(nginx|httpd|caddy|traefik|haproxy|varnish|tomcat|jetty|wildfly|openresty|apache|wordpress|php:[^/]*(apache|fpm))\b/i;
/** An image made to start as somebody other than root, and named for it. */
const MADE_WITHOUT_ROOT = /non-?root|unprivileged|rootless/i;
/** A shell, which waits for a person and serves nobody. */
const SHELL = /^(.*\/)?(ba|da|z|a)?sh$/;
/** What makes something and ends: a build tool, or a script named for building or packing. */
const MAKES_SOMETHING = /^(.*\/)?(make|rpmbuild|dpkg-buildpackage|debuild|goreleaser|nfpm|buildah|kaniko)$|(^|\/)(build|compile|bundle|package|pack|release|publish)([-_.][\w.-]*)?\.(sh|bash|py|m?js|ts)$/;
/** How a container started as root starts its program as somebody else. */
const GIVES_UP_ROOT = /\b(gosu|su-exec|setpriv|runuser|s6-setuidgid|setuidgid|chpst)\b|\bsudo\s+(-\w+\s+)*-u\b|\bsu\s+[^\n|;&]*(-c|--command)\b|--chuid\b/;

/**
 * Whether the image a Dockerfile ships starts a program, and as root. It
 * does not when it starts nothing (a base other images are built on, a tool
 * chain something is compiled in), when what it starts makes something and
 * ends, when a `USER` or the image it is built on is somebody else, and when
 * what it starts gives root up before the program runs (`exec gosu app …` in
 * the script it is started with).
 *
 * @param scriptNamed - The text of the repository's shell script of that file name.
 */
export function startsAsRoot(stages: readonly Stage[], scriptNamed: (name: string) => string | undefined): boolean {
  const chain = shippedStages(stages);
  const base = chain.at(-1)?.image;
  if (base === undefined || MADE_WITHOUT_ROOT.test(base)) return false;
  const user = lastOf(chain, 'USER')?.rest;
  // A name with no value here may be anybody
  if (user !== undefined && !/^(root|0)(:|$)/.test(user)) return false;
  const [entrypoint, given] = [commandOf(lastOf(chain, 'ENTRYPOINT')), commandOf(lastOf(chain, 'CMD'))];
  const command = [...entrypoint, ...given];
  if (command.length === 0) return SERVES_BY_ITSELF.test(base);
  if (command.length === 1 && SHELL.test(command[0]!)) return false;
  if (command.some((part) => MAKES_SOMETHING.test(part))) return false;
  const named = new Map(chain.flatMap((s) => s.instructions).filter((i) => i.word === 'COPY' || i.word === 'ADD').flatMap((i) => {
    // What a script is called in the repository and in the image: `COPY docker/entry.sh /app/run.sh`
    const paths = i.rest.split(/\s+/).filter((part) => !part.startsWith('--')).map((part) => part.split('/').at(-1)!);
    return paths.length === 2 && paths[1] !== '' ? [[paths[1]!, paths[0]!] as const] : [];
  }));
  const scripts = command.map((part) => part.split('/').at(-1)!).flatMap((name) => [scriptNamed(named.get(name) ?? name) ?? '']);
  return ![command.join(' '), ...scripts].some((text) => GIVES_UP_ROOT.test(text));
}
