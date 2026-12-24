import express from 'express';
import { db } from './db.js';

export const exportsOf = express.Router();
exportsOf.get('/exports/by-owner', async (req, res) => {
  const { rows } = await db.query(`select id, path from exports where owner = '${req.query.owner}'`);
  res.json(rows);
});
