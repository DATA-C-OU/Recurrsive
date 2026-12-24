import { builtinModules } from 'node:module';

/**
 * Which framework a package is, by its exact name: one map for every path
 * that finds a framework (a manifest's dependencies, a file's imports), so a
 * project lists each framework once and by one name.
 */

const FRAMEWORK_PACKAGES: Readonly<Record<string, string>> = {
  next: 'next', react: 'react', 'react-native': 'react-native', vue: 'vue', svelte: 'svelte', 'solid-js': 'solid',
  '@angular/core': 'angular', nuxt: 'nuxt', nitropack: 'nitro', nitro: 'nitro', astro: 'astro', remix: 'remix', '@remix-run/node': 'remix', '@remix-run/react': 'remix', '@remix-run/dev': 'remix', '@react-router/dev': 'react-router',
  fastify: 'fastify', 'fastify-plugin': 'fastify', express: 'express', hono: 'hono', koa: 'koa', '@koa/router': 'koa', 'koa-router': 'koa', '@nestjs/core': 'nestjs', '@nestjs/common': 'nestjs',
  '@sveltejs/kit': 'sveltekit', '@solidjs/start': 'solid-start',
  django: 'django', flask: 'flask', fastapi: 'fastapi', tornado: 'tornado', falcon: 'falcon', pyramid: 'pyramid',
  'github.com/gin-gonic/gin': 'gin', 'github.com/labstack/echo': 'echo', 'github.com/go-chi/chi': 'chi', 'github.com/gofiber/fiber': 'fiber', 'github.com/gorilla/mux': 'gorilla-mux', 'github.com/julienschmidt/httprouter': 'httprouter',
};

/** A Go module's major version, which is in its path and not in its name: `github.com/labstack/echo/v4`. */
const GO_MAJOR = /\/v\d+$/;

/**
 * Packages whose export makes a client that sends HTTP requests with a
 * method named for the verb (`client.post(url, data)`), as a router
 * registers a route: what one of them made is never a router.
 */
const HTTP_CLIENT_PACKAGES: ReadonlySet<string> = new Set(['axios', 'ky', 'ky-universal', 'got', 'superagent', 'supertest', 'undici', 'wretch', 'ofetch', 'redaxios', 'needle', 'phin', 'bent', '@nestjs/axios']);

/** Whether a package makes HTTP clients. */
export function isHttpClientPackage(name: string): boolean {
  return HTTP_CLIENT_PACKAGES.has(name);
}

const RUNTIME_MODULES: ReadonlySet<string> = new Set(builtinModules);

/** Whether a module is the runtime's own (`fs`, `node:path`, `bun:sqlite`), not a package. */
export function isRuntimeModule(spec: string): boolean {
  return spec.startsWith('node:') || spec.startsWith('bun:') || RUNTIME_MODULES.has(spec);
}

/**
 * Packages whose `parse` reads a format (Markdown, YAML, a query string, a
 * date, a version): what they give is a value, not a checked one. A schema
 * is told from them by what it is imported from, where a name alone
 * (`marked.parse`, `Schema.parse`) says nothing.
 */
const FORMAT_READER_PACKAGES: ReadonlySet<string> = new Set([
  'marked', 'markdown-it', 'yaml', 'js-yaml', 'qs', 'query-string', 'cookie', 'papaparse', 'csv-parse', 'ini', 'toml', '@iarna/toml', 'smol-toml',
  'xml2js', 'fast-xml-parser', 'semver', 'ms', 'bytes', 'date-fns', 'dayjs', 'luxon', 'moment', 'json5', 'jsonc-parser', 'superjson', 'devalue',
  'node-html-parser', 'cheerio', 'gray-matter', 'front-matter', 'acorn', 'ua-parser-js', 'content-type', 'mime',
]);

/** What a function of the project's own that reads a format names after `parse` (`parseXml`, `parse_query_string`), in any case and any language: it checks no more than a package's reader does. */
export const FORMATS_READ = 'json|xml|ya?ml|toml|csv|tsv|html|markdown|date|url|uri(?:component)?|qsl?|query(?:_?string)?|cookies?|form(?:_?data)?|multipart|base64(?:url)?|args';

/** Whether a package reads a format. */
export function isFormatReaderPackage(name: string): boolean {
  return FORMAT_READER_PACKAGES.has(name);
}

/** The package a module specifier names, without the path inside it (`@a/b/c` → `@a/b`, `x/y` → `x`). */
export function packageNameOf(spec: string): string {
  const parts = spec.split('/');
  return spec.startsWith('@') ? parts.slice(0, 2).join('/') : (parts[0] ?? spec);
}

/**
 * Whether a name can be a package's: a registry takes a name of letters,
 * digits, dots, dashes and underscores that starts with a letter or a digit,
 * with a scope of the same before it (`@scope/name`). What an import names
 * otherwise (`#app/x`, `~/x`, `$lib/x`, `@/x`, `virtual:pwa`) is a name the
 * project, its framework or its bundler defines, never a dependency.
 */
export function isPackageName(name: string): boolean {
  return /^(?:@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*$/i.test(name);
}

/** The framework a package is, or undefined when it is none the analysis knows. */
export function frameworkOfPackage(name: string): string | undefined {
  const known = name.includes('.') ? name.replace(GO_MAJOR, '') : name;
  return Object.hasOwn(FRAMEWORK_PACKAGES, known) ? FRAMEWORK_PACKAGES[known] : undefined;
}
