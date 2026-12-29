/**
 * A model provider for the checks that run the built product: it speaks the
 * OpenAI-compatible protocol, looks up what to do next with the tools it is
 * given, and says that, with a link to what it read; and asked for a fix, it
 * asks to see how the project's database is reached and then binds what a SQL
 * statement was built from, and of anything else writes a change that settles
 * nothing, as a model can. The provider alone is
 * stood in for: the look-ups, the rights, the cards and the pages are the
 * product's own.
 */

import { createServer } from 'node:http';
import { PRODUCT } from './product.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** A fix it writes of the lines it is shown: the statement with its value bound, or a comment. */
function fix(shown, asked) {
  const file = /^### (\S+) \(/m.exec(shown)?.[1];
  const [, n, before, value] = /^(\d+)\| (.*)'\$\{(req\.query\.\w+)\}'`.*$/m.exec(shown) ?? [];
  if (n && !asked) return { look: [{ kind: 'definition', term: 'db' }] };
  return n
    ? { says: `Binds \`${value}\` as a parameter, so that what a request says is never part of the statement.`, leaves: ['Try the search with a quote in the name.'], edits: [{ file, from: Number(n), to: Number(n), text: `${before.replace('`', "'")}$1', [${value}]);` }] }
    : { says: 'Notes what is left to do.', leaves: [], edits: [{ file, from: 1, to: 0, text: '// To be looked at' }] };
}

/** What it says next, from what was said to it. */
function next(messages) {
  if (messages[0].content.startsWith('You fix one problem')) return { text: JSON.stringify(fix(messages[1].content, messages.length > 2)) };
  const at = messages.findLastIndex((m) => m.role === 'user');
  const question = messages[at].content;
  const read = messages.slice(at + 1).filter((m) => m.role === 'tool').map((m) => { try { return JSON.parse(m.content); } catch { return m.content; } });
  const projects = read.find((r) => r.projects)?.projects;
  const inbox = read.find((r) => r.next !== undefined || r.sections);
  if (read.length === 0) return { calls: [['list_projects', {}]] };
  const project = projects?.find((p) => messages[0].content.includes(`(slug ${p.slug})`)) ?? projects?.[0];
  if (!project) return { text: 'There is no project here yet.' };
  if (!inbox) return { calls: [['what_next', { project: project.slug }], ['check_gate', { project: project.slug }], ['list_opportunities', { project: project.slug, status: 'open', limit: 5 }]] };
  const [first] = read.find((r) => r.opportunities)?.opportunities ?? [];
  if (!first) return { text: `Nothing in [${project.name}](/projects/${project.slug}) asks anything of you.` };
  const accepts = /accept/i.test(question);
  if (accepts && !read.some((r) => String(r).startsWith('Nothing has changed'))) return { calls: [['decide_opportunities', { project: project.slug, ids: [first.id], status: 'accepted', reason: 'It comes first.' }]] };
  const link = `[${first.title}](/projects/${project.slug}/opportunities/${first.id})`;
  return { text: `${accepts ? 'Press the card and it is yours: ' : ''}${link} comes first in [${project.name}](/projects/${project.slug}).\n\n- It is **${first.severity}**, in ${first.places} ${first.places === 1 ? 'place' : 'places'}, the first at \`${first.first_place}\`.\n- [The whole list](/projects/${project.slug}/opportunities) is in the order to take it.` };
}

/** Starts it; `settings` point a server at it. `pace` is how long it takes over each word. */
export async function startModel({ pace = 0 } = {}) {
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', async () => {
      const { messages, stream } = JSON.parse(raw);
      const { text = '', calls = [] } = next(messages);
      if (!stream) {
        await sleep(pace * 100);
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ model: 'stand-in', choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }], usage: { prompt_tokens: 1000, completion_tokens: 100, total_tokens: 1100 } }));
        return;
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const say = (delta, finish_reason = null) => res.write(`data: ${JSON.stringify({ model: 'stand-in', choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
      await sleep(pace * 10);
      for (const word of text.match(/\s*\S+/g) ?? []) {
        say({ content: word });
        await sleep(pace);
      }
      if (calls.length > 0) say({ tool_calls: calls.map(([name, args], index) => ({ index, id: `call_${index}`, function: { name, arguments: JSON.stringify(args) } })) });
      say({}, calls.length > 0 ? 'tool_calls' : 'stop');
      res.end(`data: ${JSON.stringify({ model: 'stand-in', choices: [], usage: { prompt_tokens: 1000, completion_tokens: 100 } })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return {
    settings: { [PRODUCT.setting('LLM_PROVIDER')]: 'openai', [PRODUCT.setting('LLM_API_KEY')]: 'stand-in', [PRODUCT.setting('LLM_MODEL')]: 'stand-in', [PRODUCT.setting('LLM_BASE_URL')]: `http://127.0.0.1:${server.address().port}` },
    stop: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }),
  };
}
