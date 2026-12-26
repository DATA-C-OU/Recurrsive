# `docs.unread-settings`

## Any language

As found, in `.env.example`:

```ini
SMTP_HOST=smtp.example.com
MAIL_SENDER=shop@example.com
```

As advised, in `.env.example`:

```ini
SMTP_HOST=smtp.example.com
MAIL_FROM=shop@example.com
```

As found, in `src/mail.ts`:

```ts
export const mailHost = process.env.SMTP_HOST ?? 'localhost';
export const mailFrom = process.env.MAIL_FROM;
```
