/**
 * Which framework a package is, by its exact name: one map for every path
 * that finds a framework (a manifest's dependencies, a file's imports), so a
 * project lists each framework once and by one name.
 */

const FRAMEWORK_PACKAGES: Readonly<Record<string, string>> = {
  next: 'next', react: 'react', 'react-native': 'react-native', vue: 'vue', svelte: 'svelte', 'solid-js': 'solid',
  '@angular/core': 'angular', nuxt: 'nuxt', astro: 'astro', remix: 'remix', '@remix-run/node': 'remix', '@remix-run/react': 'remix', '@remix-run/dev': 'remix', '@react-router/dev': 'react-router',
  fastify: 'fastify', express: 'express', hono: 'hono', koa: 'koa', '@koa/router': 'koa', 'koa-router': 'koa', '@nestjs/core': 'nestjs', '@nestjs/common': 'nestjs',
  '@sveltejs/kit': 'sveltekit', '@solidjs/start': 'solid-start',
  django: 'django', flask: 'flask', fastapi: 'fastapi', tornado: 'tornado', falcon: 'falcon', pyramid: 'pyramid',
};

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
  return Object.hasOwn(FRAMEWORK_PACKAGES, name) ? FRAMEWORK_PACKAGES[name] : undefined;
}
