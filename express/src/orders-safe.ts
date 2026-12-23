import express from 'express';
import { where } from './filters.js';
import { db } from './db.js';

export const safe = express.Router();
safe.get('/orders', async (req, res) => {
  const { clause, params } = where(req.query);
  const { rows } = await db.query(`select id, state from orders ${clause}`, params);
  res.json(rows);
});
