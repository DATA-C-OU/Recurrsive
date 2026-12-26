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

## Configuration

As found, in `compose.yml`:

```yaml
services:
  api:
    build: .
    environment:
      DATABASE_URL: postgres://shop:Vq8-rT2xLm9pZ4w@db:5432/shop
    depends_on: [db]
  db:
    image: postgres:17.6
    environment:
      POSTGRES_USER: shop
      POSTGRES_PASSWORD: Vq8-rT2xLm9pZ4w
```

As advised:

```yaml
services:
  api:
    build: .
    environment:
      DATABASE_URL: postgres://shop:${DB_PASSWORD:?}@db:5432/shop
    depends_on: [db]
  db:
    image: postgres:17.6
    environment:
      POSTGRES_USER: shop
      POSTGRES_PASSWORD: ${DB_PASSWORD:?}
```
