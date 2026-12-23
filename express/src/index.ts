import express from 'express';
import { router } from './routes.js';
import { saveAccount } from './client.js';

const app = express();
app.use(router);
app.get('/health', (_req, res) => { res.json({ ok: true }); });
await saveAccount('boot', {});
app.listen(3000);
