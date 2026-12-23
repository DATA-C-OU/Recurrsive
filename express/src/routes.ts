import { Router } from 'express';
import { fetchAccount } from './client.js';

export const router = Router();

router.route('/accounts/:id')
  .get(async (req, res) => { res.json(await fetchAccount(req.params.id)); })
  .put((_req, res) => { res.sendStatus(204); })
  .delete((_req, res) => { res.sendStatus(204); });
