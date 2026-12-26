# `security.html-injection`

## TypeScript

As found, in `src/Comment.tsx`:

```tsx
export function Comment({ html }: { html: string }) {
  return <article dangerouslySetInnerHTML={{ __html: html }} />;
}
```

As advised:

```tsx
import DOMPurify from 'isomorphic-dompurify';

export function Comment({ html }: { html: string }) {
  return <article dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(html) }} />;
}
```
