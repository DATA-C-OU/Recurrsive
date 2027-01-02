/**
 * What changed for whoever uses the product, newest first. A change stands
 * here on the day it reached the main branch, said by what a person can now
 * do; what only its builders notice is in the repository's CHANGELOG.md.
 */

import type { PagePath } from '@/lib/pages';
import { PRODUCT } from '@/lib/product';

export interface Change {
  /** What is new, as short as a heading. It is also the change's address on the page. */
  what: string;
  /** What it means for whoever uses it. Names in backticks are shown as code. */
  says: string;
  /** The page that shows or explains it. */
  see?: PagePath;
}

export const CHANGES: ReadonlyArray<{ on: string; changes: readonly Change[] }> = [
  {
    on: '2027-01-02',
    changes: [
      { what: 'Told of a push by any host', says: 'A push is analyzed at once from GitLab, Bitbucket, Azure DevOps, Gitea and Forgejo too, not from GitHub alone. The settings say what to enter in each, in its own words, and the one your projects are on comes first. A commit that was analyzed already is not analyzed twice.', see: '/docs/getting-started' },
      { what: 'Azure DevOps and Bitbucket too', says: 'On Azure DevOps, what you accept becomes a work item on your project’s board, in the kind and the states your process has. A proven fix is opened as a pull request there, and on Bitbucket. Places in the code open in Azure DevOps at their lines.', see: '/docs/getting-started' },
      { what: 'The audit trail says it in words', says: 'Every change somebody makes is a sentence in the trail: who saved the token for which system, who had a fix written, who opened it for review. Some used to stand there as an address of the API. What an agent only reads no longer stands among the changes.' },
    ],
  },
  {
    on: '2027-01-01',
    changes: [
      { what: 'Worked in GitLab, Jira and Linear too', says: 'What you accept becomes an issue where your team tracks its work, on GitHub, GitLab, Jira or Linear. It is told as the count falls, closed when an analysis verifies the fix, and reopened if it comes back. A proven fix is opened as a merge request on GitLab as it is as a pull request on GitHub. The token is checked as you give it, and what it needs is said beside it.', see: '/docs/getting-started' },
      { what: 'A language model, chosen in the settings', says: `Say whose, paste your key, and its own list shows that the key is taken before anything is kept or paid for: Anthropic, OpenAI, Google, OpenRouter, another that speaks the same protocol, or one that runs on your computer, in Ollama. From then on you can ask in your own words, have findings explained and have fixes written. It took a variable where the server runs. In a terminal it is \`${PRODUCT.command} model\`, and the dashboard on your computer and your coding agent use the same one.`, see: '/docs/getting-started' },
      { what: 'The whole dashboard, on your own computer', says: `\`${PRODUCT.command} open\` in a repository opens it in your browser, analyzed: what to do now, the map, the history, every decision. No account, no Docker, no database, and it answers nobody but your computer. The terminal, your coding agent there and the page share one record, so what you decide in one is what the others show, while they are open. Signed in to your team’s server, the same command goes to the project there.`, see: '/docs/getting-started' },
      { what: 'Said beside the line', says: `In a pull request, each finding a change introduces stands beside its line, with what is wrong and how to fix it. \`${PRODUCT.command} change\` finds what to compare with by itself in GitHub Actions, GitLab CI/CD, Azure Pipelines and Bitbucket, from the usual checkout. Nothing is uploaded, and no paid plan is needed for it.`, see: '/docs/pull-requests' },
      { what: 'Installed with one line', says: `No clone, no build, no package manager: one line in a terminal of Linux, macOS or Windows installs the command line for you alone, and the same line brings it up to date. Where there is no Node.js it brings its own. A server of your own gives the same line, with its address in it, and hands out the version it runs. It serves your coding agent too: \`${PRODUCT.command} mcp\`.`, see: '/docs/getting-started' },
      { what: 'A verdict belongs to its place', says: 'When the same problem turns up in one more file, its explanation is written again, and what the model said of the places you already looked at stays as it was. It reads only what is new.' },
      { what: 'What the model explained stays explained', says: 'An explanation, and the debate behind a verdict, are kept as long as the code they describe says the same. Adding a file, or editing above a line, used to throw them away and ask the model again. Now they stay, and the lines they name move with your code. Checking them takes seconds where it took up to a quarter of an analysis.', see: '/docs/architecture' },
    ],
  },
  {
    on: '2026-12-31',
    changes: [
      { what: 'No more grey buttons', says: 'A form in the dashboard no longer waits with a grey button until you have typed what it wants. Its button can be pressed, and what is missing is said where it is missing: an empty name, a token that is too short, a webhook with no event chosen. What a browser or a tool filled in for you is sent as it stands.' },
      { what: 'Your first project opens when it is ready', says: 'Add the first repository to an empty workspace and the page follows its analysis, then opens the project by itself, as it always said it would. And while any analysis runs, what it is doing is said in plain words: “Reading the code”, “Checking security”.' },
      { what: 'Rules, by the names you know them by', says: 'Each rule’s page is now called by the name the rest of the world uses, then its own: “SQL injection: SQL built from request input”, “Cross-site scripting: HTML injected from dynamic values”. So a search, a shared link and an assistant asked about the problem find the page that shows how it is found and fixed.', see: '/docs/rules' },
      { what: 'A gate your codebase can pass, and that holds it there', says: 'A project that existed before you looked is no longer failed for all it holds. Its first analysis fails on what is critical and holds the rest where it is. From then on the gate fails on what your code adds, at high or above: it names the file, shows that place first, and clears when you fix it. To hold a project to everything it holds, state `fail_on: high` in its configuration.', see: '/docs/getting-started' },
      { what: 'A whole year of history, on busy projects too', says: 'Your server fetches exactly the year the history rules read. On a repository with thousands of commits a month, the rules about hotspots, files that keep needing fixes and code only one person knows now run in full, where one did not run and four ran in part.' },
      { what: 'True of a repository it has never seen', says: 'A project in two languages is held to each language’s own list of packages, where one was told 1,605 times that its Python list lacks its JavaScript packages. Stories, benchmarks and test modules are told by their names in every language, a library’s bundle is left alone, and a value an API’s description calls an example is no credential by its name. In a workspace, what one package makes safe counts where another imports it.', see: '/docs/limits' },
      { what: 'Not declared, and how much it matters', says: 'A package your code imports and its manifest does not declare is high where nothing installs it, and medium where another package of your repository does: there it works today, and breaks on a strict install.', see: '/docs/rules' },
    ],
  },
  {
    on: '2026-12-29',
    changes: [
      { what: 'A first analysis in half the time', says: 'Several files are read at once, as many as your machine has room for: a project of 18,700 files that took five minutes takes two and a half, with the same results. And an analysis writes to the disk only what changed. After an upgrade, a project is read again only where the way files are read has changed.', see: '/docs/deployment' },
      { what: 'Your page survives an upgrade', says: 'While your server restarts, the dashboard keeps the page you are on, says why nothing answers, and goes on by itself when it is back. Before, a reload in that moment sent you to the sign-in page.' },
      { what: 'Search finds the code before its tests', says: 'Where a name is used by the product and by a test of it, the product’s comes first: in the search, for the assistant, for your agent and on the command line.' },
      { what: 'One question, one name, for your agent too', says: 'The tools an agent is given are named by one rule. `what_next`, `check_gate` or `list_findings` ask your server; the same name ending in `_here` works on the directory the agent is in. Its first question analyzes that directory by itself: no path to give, nothing to run before. An agent reads the names anew each time it connects.', see: '/docs/mcp' },
      { what: 'Menus that say where they lead', says: `Every analysis of a project is in one list now, under History: its health, what it found, what it saw of the one before, and the latest against any earlier one. It was spread over four tabs. The menus follow the order of the work, with the settings last, and an entry is called what its page is called, here too. In a terminal, \`${PRODUCT.id} --help\` is grouped by what you are doing, and \`${PRODUCT.command} analyses\` takes the place of two commands.`, see: '/docs/cli-reference' },
      { what: 'At home on a tablet', says: 'Every page of the dashboard and of this site fits its window at every width, from a small phone to a wide screen. In the dashboard, the assistant’s panel steps aside when you follow a link on a window where it would cover the page. And times read the same everywhere: 4 min 47 s, 4 min ago.' },
      { what: 'Large projects on an ordinary machine', says: 'A project of 18,000 files is analyzed in about 2 GB of memory. On your server each analysis is a process of its own: it uses at most half of the machine, it is given none of the server’s secrets while it reads your code, and one that needs more than it may use ends alone and says so, while the server goes on answering.', see: '/docs/deployment' },
      { what: 'A proven fix, opened as a pull request', says: 'An admin turns it on for a project under GitHub. From then on a fix the rules proved has a button: it is opened on a branch of its own that starts from the commit it was proven on, with what was wrong, what was checked and what is left to you. Nothing is opened by itself, nothing is merged, and nothing about security is opened on a public repository.', see: '/docs/getting-started' },
      { what: 'Fixes written the way your project does it', says: 'Before the model writes a fix it is shown where the rest of your code does the same thing, and it can ask to see more: the table your limits are kept in, the helper you validate with. A fix lists the places it was written after. A file that a fix empties is deleted, and one that would leave an import leading nowhere is refused, whether the file was deleted or made up. Where two fixes change the same lines, each names the other.', see: '/docs/getting-started' },
      { what: 'Beside the alternatives', says: `${PRODUCT.name} compared with SonarQube, Semgrep, Snyk Code, GitHub Code Security, CodeRabbit and CodeScene: ten questions asked of each, with the page every answer was read on, and when another tool is the better choice.`, see: '/compare' },
      { what: 'Imports that lead nowhere', says: `\`${PRODUCT.command} change\`, the GitHub Action and a coding agent’s check say when a change leaves an import of a file that is not there, with the file and the import.`, see: '/docs/cli-reference' },
    ],
  },
  {
    on: '2026-12-27',
    changes: [
      { what: 'A new mark, and a site that shows', says: `${PRODUCT.name} has a mark of its own: a card that holds a card that holds a card, each turned a little further, closing in on the one that matters. It is on the dashboard, in reports and here. And this site shows before it tells: the product as it is today, on a desk and on a phone, with each part of an opportunity numbered; a square for every finding and a box for every thing to do; the numbers a rank is made of.`, see: '/product' },
      { what: 'Links that say where they lead', says: 'Send a link to any page of this site, each rule’s own among them, and it arrives with that page’s title, its sentence and a picture. Search engines and assistants are told the same: what the page is, where it stands among the others and, of a rule, its CWE number.', see: '/docs/rules' },
    ],
  },
  {
    on: '2026-12-26',
    changes: [
      { what: 'A fix, written and proven', says: `Press “Write a fix” under the code of a finding. The language model you configured writes the change, and the rules read it on a copy of your project: it is a fix when the finding is gone, nothing new is found and every file still parses. What they refuse is shown as refused, with the reason. You get the change as a patch, with what is left to you; your repository is not touched and nothing of it is run. In a terminal it is \`${PRODUCT.command} fix\`, for a coding agent \`write_fix\`.`, see: '/docs/getting-started' },
      { what: 'Lists that say what is wrong, asked the same way', says: 'Each finding in a list says what is wrong, with its place under it. And above every list, of findings, opportunities, rules, the audit trail and the parts of the system map, the counts are the filter: press “Critical 4” to see those four. The rest is in one panel, what is in force can be taken off by its name, and the page’s address holds it all, to share or come back to.', see: '/docs/getting-started' },
      { what: 'How current a project is, in one place', says: 'Beside the title of every page of a project: when it was analyzed, or that it is being analyzed, is out of date or cannot be reached. Press it for the commit, what the server saw when it last looked, and the button that analyzes it now. Pages are no longer interrupted by what the server settles by itself, and “Do this next” begins with the command where one change settles many findings.', see: '/docs/getting-started' },
      { what: 'What a verified fix still asks of you', says: 'An analysis sees that a password is gone from the code. It cannot see that the password still works. So wherever a fix is explained or called verified, “Check yourself” says what is left for a person: replace the credential, end the tokens given out before, make the test a required check. It is on the opportunity, on the pull request that makes the fix, on the issue as it closes and in your team’s channel.', see: '/docs/rules' },
      { what: 'Passwords in configuration files', says: 'A committed credential is found wherever it is written: in a Compose file, `.env`, YAML, JSON, Terraform or XML, in the pairs of Kubernetes, as the password in a connection string, and between quotes in the code of any language. Placeholders, references to where a secret is kept, hashes and files that are there to be copied are left out. Whatever is found is redacted wherever the file is shown.', see: '/docs/rules' },
      { what: 'Projects stay current by themselves', says: 'Every quarter of an hour the server looks whether a project’s code has moved, at any git host and with nothing to set up there, and analyzes it again. So a fix is verified soon after it lands, with nobody pressing a button; after an upgrade each project shows what the new version finds; and known vulnerabilities are asked about once a day. It waits for everybody’s own analyses, rests after each, and an admin can turn it off, for all projects or for one.', see: '/docs/deployment' },
      { what: 'Every rule, shown', says: `Each of the rules has an example in every language it reads: what it finds, and the same code done as it advises, both checked by the rule itself. It stands on the rule’s own page here, under “How to fix it” on an opportunity, on the dashboard’s Rules page, beside an alert of GitHub’s code scanning, and in the terminal: \`${PRODUCT.command} rules sql injection\`.`, see: '/docs/rules' },
      { what: 'What a page is handed counts as request data', says: 'A page’s `searchParams`, the arguments of a server action, a tRPC or GraphQL input, a router’s hooks and `location.hash` are what whoever called wrote. They are followed through functions and files into SQL, commands, HTML and the addresses a server connects to, as `req.query` is.', see: '/docs/rules' },
      { what: 'Doing what a rule advises settles it', says: 'HTML that was sanitized or escaped on its way into a page is no longer reported, wherever that was done: in place, under a name, in a `useMemo`, or by a function of another file.', see: '/docs/rules' },
    ],
  },
  {
    on: '2026-12-25',
    changes: [
      { what: 'Ask in your own words', says: `On the dashboard’s home, beside every page and with \`${PRODUCT.command} ask\`: a language model looks up what it needs with your own rights, names each thing it looks at, and leads to what it read. It changes nothing by itself: what it proposes waits until you press it. It needs a model’s key on the server, and an admin can turn it off.`, see: '/docs/getting-started' },
      { what: 'A coding agent signs in, with no key to copy', says: 'Give Claude Code, Cursor, VS Code or Codex one address. It opens the dashboard, you say there what it may do, and Agents lists those that act for you, each with a button that ends it.', see: '/docs/mcp' },
      { what: 'One command for many vulnerable packages', says: 'Dozens of findings start with what settles many of them at once: the command that takes every fix your packages allow already, for npm, pnpm, yarn, bun, uv, Poetry, PDM and Go, then the few dependencies that keep the others back. Each finding says which of your own dependencies brings the package in.', see: '/docs/getting-started' },
      { what: 'A fix that missed a copy', says: 'Code gets copied, and a fault in it with it. A new rule reads the fixes of the last year and finds where the same code still stands as it was before one of them, in any language, and shows the two side by side: the place left behind and the one that was fixed.', see: '/docs/rules' },
      { what: 'What needs somebody, said in the team’s channel', says: `Paste the address of a channel in Slack, Microsoft Teams, Google Chat or Discord, and ${PRODUCT.name} says there what somebody has something to do about: an analysis that failed, a fix that came back, something new or growing that is critical or high. Each message opens the page about it. Choose other events, projects or severities when you want to; a system of your own gets every event as JSON. \`${PRODUCT.command} webhooks add\` does the same from a terminal.`, see: '/docs/api-reference' },
      { what: 'The same function, written in several files', says: `A new rule finds functions copied from one file to another, in TypeScript, JavaScript, Python and Go, whatever each copy is called and however it is laid out. What is fixed in one copy stays wrong in the others, and nothing in either says so. \`${PRODUCT.command} change\` tells a coding agent when it has just written another copy.`, see: '/docs/rules' },
      { what: 'How each rule does on your own code', says: 'The list of rules says of each what it found in your projects and what you decided of it: still open, fixed, or rejected as a false positive. Pick “Was rejected as a false positive” to see the rules worth switching off for you, whatever their precision is elsewhere.', see: '/docs/rules' },
      { what: 'Letting people in, and seeing who can get in', says: 'Paste one email address or several, and each person gets a link of their own by which they choose a password: nobody else ever knows it. Whoever forgot theirs gets a link to a new one the same way. The People page says who is signed in and when each last was; open a person to see every browser and API key they can get in with, and end any of them.' },
      { what: 'Settings that nothing reads', says: 'A new rule compares the settings an example such as `.env.example` offers with everything the repository reads, in any language. Whoever sets one that is left over sets it in vain: each is named, with the name the code reads instead when there is one near. It stays silent where something may read a setting without writing its name.', see: '/docs/rules' },
      { what: 'Add several repositories at once', says: `Paste their addresses, one per line: each becomes a project and is analyzed in turn. One that is refused stays in the form with the reason. \`${PRODUCT.command} projects analyze\` takes several projects, or \`--all\`. What waits for its turn is still in line after the server restarts.`, see: '/docs/cli-reference' },
      { what: 'Which project needs you', says: 'The list of projects says whether each passes its gate, what it asks and the one thing to do next, with the project that needs somebody most first. The command line, the API and coding agents give the same answer in the same order.' },
      { what: 'A map of how the project is made', says: `The System map now draws the parts of a project, its packages or the folders of a single one, with what imports above what it imports. Parts that import each other in a circle are said first, with the files that close it. Any part opens into its own map, and each line can be followed to the files behind it. The same map is \`${PRODUCT.command} graph\` in a terminal, and \`map_system\` for a coding agent that is about to change code it does not know.`, see: '/docs/mcp' },
      { what: 'What every API operation answers', says: 'The reference now says each status an operation answers with, every field of what is in it, and the reasons a refusal gives a program in `code`. The OpenAPI document holds the same as schemas, so a client generator writes the types of the answers too. All of it is read from the code that answers, and the server’s tests hold every answer to it.', see: '/docs/api-shapes' },
    ],
  },
  {
    on: '2026-12-24',
    changes: [
      { what: 'Analyze from the page you are on', says: 'Every page of a project says how far its analysis is, and offers the analysis wherever it tells you to run one: in the notice that another version analyzed the project, and on a page that has nothing to show yet. Before a project’s first analysis each such page says so once, with the button, in place of the same empty box two or three times.' },
      { what: 'A history that reads by what happened', says: 'A project analyzed at every push no longer lists the same line dozens of times: analyses that found the same are one event that says how many there were and from when to when. What was verified, what grew and what came back stand out between them.' },
      { what: 'Ask a server for an analysis by the project’s name', says: `After a fix is pushed, the project is analyzed again when it is named: the Analyze button, \`${PRODUCT.command} projects analyze <project> --wait\` in a script (exit code 1 when the analysis fails), \`start_analysis\` for a coding agent, or \`POST /api/v1/analyze?project=<project>\`. From the request to the end, the project’s status is that analysis’s: waiting its turn, fetching the repository, each step, then how it ended.`, see: '/docs/cli-reference' },
      { what: 'Find anything on this site', says: 'Press `/` on any page. The search knows every page and every part of one: a rule by its id, a command by its option, an API operation by its path. It runs in your browser, and what you type is sent nowhere.' },
      { what: 'References printed from the product', says: 'Every API operation with the role it needs and what it takes, every MCP tool with whether it only reads, every command and every rule. A server describes its own API at `/api/docs`, on a page that loads nothing from elsewhere.', see: '/docs/api-reference' },
      { what: 'This site shows the product', says: 'A real result with its code, a fix followed to its check, every rule with how sure it is and why, and a page for what it does not do yet.', see: '/example' },
      { what: 'Every page as Markdown', says: 'For an assistant: put `.md` after a page’s address, or start from the list of them all at `/llms.txt`.' },
      { what: 'Find anything and do anything, from the keyboard', says: 'Ctrl K in the dashboard finds a page, a project, an opportunity, a finding or a line of code, and does what the page that is open can do. `j` and `k` go through a list, `a` accepts, `u` takes a decision back.' },
      { what: 'Decide on several at once, and take it back', says: 'A decision can be undone until the next analysis, from the page, the command line, the API and MCP. An issue it opened is closed again. One made while an analysis runs is kept.' },
      { what: 'Hand an opportunity to your coding agent', says: 'Claude Code or Cursor opens with the places, the fix and the check that closes it. You read the prompt first, and nothing is sent until you send it.' },
      { what: 'What to do now', says: `A project opens on the one thing to do next, with its code and why it comes first; then what came back, what fails the gate and what waits for a decision. \`${PRODUCT.command} next\` says the same in a terminal.`, see: '/docs/cli-reference' },
      { what: 'The code is on the page', says: 'Each place a result points at shows its lines, as they were in the commit that was analyzed. Credentials in them are redacted, and an admin can turn the lines off for a server.', see: '/docs/your-data' },
      { what: 'Light and dark', says: 'The dashboard, this site and the HTML report, light by default and dark or as your device by choice.' },
      { what: 'History at a glance', says: 'A project’s History draws the health index, each dimension whose score moved as a small chart on the same scale, and says the ones that did not move in a sentence, so what happened is on the first screen. Every time of day is written one way.' },
      { what: 'A false positive is judged where it stood', says: 'Rejecting an opportunity as a false positive covers the places it had. When a later analysis finds it in more places, it is open again, first in what to do, and the gate judges it. Setting one aside as not worth doing still covers whatever is added to it, and a single place accepted on purpose is written in the repository.', see: '/docs/getting-started' },
      { what: 'An opportunity by its id', says: `\`${PRODUCT.command} opportunities <id>\` shows that opportunity in full; the first characters of the id are enough.`, see: '/docs/cli-reference' },
      { what: 'Every count that moves is explained', says: `When an analysis finds more places of a problem that was already open, it says so: on the timeline, in what to do next, on its issue, by webhook (\`outcome.grown\`) and, for a critical or high one, in Slack. A part fixed before anyone accepted it counts as progress. A count that moved because a rule or ${PRODUCT.name} itself changed says that, so it is never read as your code getting better or worse. The terminal and MCP name the opportunity each change is about.`, see: '/docs/api-reference' },
      { what: 'A commit that speaks of a fix is not one', says: 'Files that keep needing fixes are counted from commits that repair something. A subject that only mentions a fix ("shown with its code and its fix", "a fixed width") no longer counts as one.', see: '/docs/rules' },
      { what: 'One repository, one project', says: 'A repository asked for with or without `.git`, with a trailing slash or in another letter case is the project it already is, with its history and decisions, and never a second one beside it.' },
      { what: 'A query that goes on from another', says: 'Request data written into a clause added to a query the code was handed (`${base} where name = ...`) is found, in TypeScript, Python and Go.', see: '/docs/rules' },
      { what: 'The place that matters is marked', says: 'Where one finding has several places and they are not all as bad, each says how severe it is: of three shell commands in a file, the one request data reaches. Ranking counts each place at its own severity, and a SARIF export gives each its own level.', see: '/docs/rules' },
      { what: 'A change that opens a way to old code is caught', says: `\`${PRODUCT.command} change\`, the Action and your agent now report a change that adds no new problem of its own and makes an existing one worse: a new route that hands request data to a command that was already there. It is judged by the gate as what it added.`, see: '/docs/getting-started' },
      { what: 'How a request gets there, step by step', says: 'Where request data ends in a query, a command or an address several files on, or a request leads to work that holds the server, each step stands before the place with its line: in the dashboard, the terminal, the reports, over MCP, and in SARIF as a code flow.', see: '/docs/rules' },
      { what: 'A pull request shows the code of what it introduces', says: `In the job’s summary, in \`${PRODUCT.command} change\` and over MCP: what is wrong, the lines the change wrote, with a link to them, and how to fix it.`, see: '/docs/getting-started' },
      { what: 'Problems by the names you know', says: 'Search for SSRF, XSS or CWE-89 and find the rule and what it found. Every rule says what the rest of the world calls it, and a SARIF export carries the CWE tags that code scanning reads.', see: '/docs/rules' },
      { what: 'A check above a route counts', says: 'What a request passes before its handler is read, in Express, Koa, Hono, Fastify and NestJS: a body refused once for the whole application is not reported for each route, and one that nothing checks is, whatever its class is called.', see: '/docs/rules' },
      { what: 'Go is read', says: 'Functions, calls, imports and routes, and request data followed to a query, a command or an address. Each rule says which languages it checks.', see: '/docs/limits' },
      { what: 'Code it cannot read is named', says: 'A file in another language is counted and named as not read. A project of which nothing was read does not pass its gate.' },
      { what: 'Data that a failed read would erase', says: 'A new rule: code that answers a failed read with an empty value and later writes that value over what was stored.', see: '/docs/rules' },
    ],
  },
  {
    on: '2026-12-23',
    changes: [
      { what: 'Request data followed to where it does harm', says: 'Across functions and files, in TypeScript, JavaScript and Python: from a request to a query, a command, an address or code that is evaluated, with each step on the way.', see: '/docs/rules' },
      { what: 'Routes as each framework writes them', says: 'Django, FastAPI, Flask, Nuxt, Astro, Remix, React Router, SvelteKit and SolidStart beside Express, Fastify, NestJS and Next.js, and the script of Vue, Svelte and Astro components.' },
      { what: 'Work that holds an async server', says: 'A blocking call is followed back to the request handler that reaches it, in Python as in TypeScript, and the path is shown.' },
      { what: 'A history that reaches back years', says: 'Every run of a project and what became of each opportunity, by month.' },
      { what: 'What it sends and what it keeps', says: 'Every request the product can make and what turns it on, and everything a server stores, held to the code by a test.', see: '/docs/your-data' },
    ],
  },
  {
    on: '2026-12-12',
    changes: [
      { what: 'What a change does, before it lands', says: `\`${PRODUCT.command} change\`, your agent over MCP and the GitHub Action say what a change introduces, fixes and suppresses against its base. A file a rule could not judge is never counted as fixed.`, see: '/docs/getting-started' },
      { what: 'Opportunities worked in GitHub issues', says: 'An accepted one opens an issue, a verified fix closes it with the evidence, and a regression reopens it. A security or privacy finding is never opened on a public repository.' },
      { what: 'Confidence brought to what was measured', says: 'Findings on three projects the rules had never run on were read against the code by a separate AI reviewer, and each rule judged there now states what was found true.', see: '/docs/rules' },
      { what: 'Known vulnerabilities, when you ask', says: 'The installed versions of your dependencies looked up at osv.dev. It is off until someone turns it on, for a run, a project or a server.' },
      { what: 'Large projects, without waiting', says: 'An analysis runs beside the server, which keeps answering, and a file is read again only when it changed.' },
    ],
  },
  {
    on: '2026-12-08',
    changes: [
      { what: 'One gate everywhere', says: `An open opportunity at or above the project’s threshold fails it; a verified fix or a recorded decision clears it. \`${PRODUCT.command} gate\`, the dashboard, the API and MCP give one answer.` },
      { what: 'What the git history knows', says: 'Complex code that keeps changing, files that always change together, code only one person has touched.' },
      { what: 'A second reading by a language model, if you want one', says: 'With your own key, Claude checks each finding against its code, plans the fix and writes a brief. It never changes a number.' },
      { what: 'Sign-in and who may do what', says: 'SAML single sign-on, roles that deny by default, sessions and API keys that can be revoked, and an audit trail. All of it is open source, as everything here is.' },
      { what: 'Rebuilt on evidence', says: 'One analysis behind every way in: the same commit gives the same list, each entry with its code, its effort by a formula, and an impact only where something measured it. Simulations, forecasts, a plugin marketplace and other features that returned invented data were removed.', see: '/docs/architecture' },
    ],
  },
];
