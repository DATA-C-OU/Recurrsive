/** What each analyzer looks for, in the words of the problems it finds: in a line, where a page names them all, and whole, where it is about them. */
export const LOOKS_FOR: Readonly<Record<string, { short: string; whole: string }>> = {
  ai: {
    short: 'Model calls without a timeout or a limit',
    whole: 'Model calls without a timeout or an output cap, answers parsed without a check, retired models, no observability.',
  },
  security: {
    short: 'Request data that reaches SQL, a shell or eval',
    whole: 'Request data followed across functions and files into SQL, a command, evaluated code or an address the server connects to; committed credentials; queries that bypass access control; TLS checks turned off; CI actions that are not pinned.',
  },
  reliability: {
    short: 'Errors swallowed, calls that never time out',
    whole: 'Files that keep needing fixes, fixes that other copies of the code did not get, outbound HTTP without a timeout, errors swallowed in silence, waits and retries that give up without saying so.',
  },
  performance: {
    short: 'Waits in a row, work that holds requests up',
    whole: 'Independent awaits run one by one, and blocking work a request reaches through the call graph.',
  },
  architecture: {
    short: 'Import cycles, code only one person knows',
    whole: 'Complex code that changes often, files that always change together, code one person alone changes, import cycles, functions too complex to change safely, the same function written in several files, exported code nothing uses.',
  },
  dependency: {
    short: 'Packages undeclared, unused or drifting apart',
    whole: 'Imports that are not declared, dependencies nothing imports, version drift, no lockfile; installed versions with known vulnerabilities when you ask for the lookup.',
  },
  docs: {
    short: 'Settings that are written down nowhere',
    whole: 'No README, no security policy, environment variables written down nowhere, settings written down that nothing reads.',
  },
  devex: {
    short: 'No tests, or a pipeline that never runs them',
    whole: 'No CI, no tests, CI that never runs the tests.',
  },
  data: {
    short: 'Migrations that destroy, copies that drop fields',
    whole: 'Destructive schema migrations, copies of an object that drop some of its fields, data that a failed read would erase.',
  },
  ux: {
    short: 'Pictures and clicks that leave people out',
    whole: 'Images without a text alternative, and click handlers a keyboard cannot reach.',
  },
  'api-contract': {
    short: 'Endpoints without checks, drift from OpenAPI',
    whole: 'Write endpoints without validation, a route registered twice, drift from the OpenAPI description.',
  },
};
