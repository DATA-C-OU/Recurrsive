import express from 'express';
import { quoted } from './filters.js';
import { db } from './db.js';

export const unsafe = express.Router();
unsafe.get('/orders/raw', async (req, res) => {
  const { rows } = await db.query(`select id, state from orders ${quoted(req.query)}`);
  res.json(rows);
});
