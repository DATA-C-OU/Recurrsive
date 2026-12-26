# `security.insecure-random-token`

## TypeScript

As found, in `src/invite.ts`:

```ts
export function invite(email: string) {
  const token = Math.random().toString(36).slice(2);
  return { email, link: `https://shop.example.com/join?token=${token}` };
}
```

As advised:

```ts
import { randomBytes } from 'node:crypto';

export function invite(email: string) {
  const token = randomBytes(32).toString('base64url');
  return { email, link: `https://shop.example.com/join?token=${token}` };
}
```
