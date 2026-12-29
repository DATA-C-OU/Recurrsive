/**
 * @module tools/mcp/resources/per-project
 *
 * What can be read of a project, for every project of the server: a client
 * lists each by the project's name, and completes the project in an address
 * that somebody types. No page has to be told which project it is about by a
 * setting beside it.
 *
 * @packageDocumentation
 */

import { ResourceTemplate, type McpServer } from '@modelcontextprotocol/server';
import { apiGetList, apiResourceError } from '../../api.js';
import { about } from '../../connection.js';
import type { ProjectRecord } from '../../server-types.js';
import { markdownContents } from './markdown.js';
import { PRODUCT } from '#core';

export interface ProjectPage {
  /** The last word of its address, and its name to a client: `timeline`. */
  readonly page: string;
  /** What a person who picks it from a list is told, after the project's name. */
  readonly title: string;
  readonly description: string;
  /** Its Markdown, line by line; what it asks the server is asked about the project. */
  read(): Promise<string[]>;
}

/** Offers a page of every project, at `projects/<its slug>/<page>`. */
export function registerProjectPage(server: McpServer, { page, title, description, read }: ProjectPage): void {
  const projects = async (): Promise<ProjectRecord[]> => (await apiGetList<ProjectRecord>('/api/v1/projects')).items;
  const template = new ResourceTemplate(`${PRODUCT.scheme}projects/{project}/${page}`, {
    // A server that cannot be asked has no projects to list; every other resource is listed all the same, and reading one says why
    list: async () => ({
      resources: (await projects().catch(() => [])).map((p) => ({ uri: `${PRODUCT.scheme}projects/${p.slug}/${page}`, name: `${p.slug}-${page}`, title: `${p.name}: ${title}` })),
    }),
    complete: { project: async (typed) => (await projects().catch(() => [])).map((p) => p.slug).filter((slug) => slug.startsWith(typed)) },
  });
  server.registerResource(`project-${page}`, template, { title, description, mimeType: 'text/markdown' }, (uri, { project }) => about(String(project), async () => {
    try {
      return markdownContents(uri, await read());
    } catch (error) {
      throw apiResourceError(error, uri.href);
    }
  }));
}
