# `security.hardcoded-credential`

## TypeScript

As found, in `src/mail.ts`:

```ts
import { createTransport } from 'nodemailer';

export const mail = createTransport({
  host: 'smtp.example.com',
  auth: { user: 'shop', password: 'Vq8#rT2!xLm9pZ4w' },
});
```

As advised:

```ts
import { createTransport } from 'nodemailer';

export const mail = createTransport({
  host: 'smtp.example.com',
  auth: { user: 'shop', password: process.env.SMTP_PASSWORD },
});
```
