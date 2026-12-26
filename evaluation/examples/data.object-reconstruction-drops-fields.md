# `data.object-reconstruction-drops-fields`

## TypeScript

As found, in `src/project.ts`:

```ts
export interface Project {
  id: string; name: string; owner: string; language: string; updatedAt: string;
  archived?: boolean;
}

export function withLanguage(project: Project, language: string): Project {
  return {
    id: project.id,
    name: project.name,
    owner: project.owner,
    language,
    updatedAt: new Date().toISOString(),
  };
}
```

As advised:

```ts
export interface Project {
  id: string; name: string; owner: string; language: string; updatedAt: string;
  archived?: boolean;
}

export function withLanguage(project: Project, language: string): Project {
  return { ...project, language, updatedAt: new Date().toISOString() };
}
```
