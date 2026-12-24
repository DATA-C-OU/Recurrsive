import express from 'express';
import { db } from './db.js';

export const reports = express.Router();
reports.get('/reports/by-state', async (req, res) => {
  const { rows } = await db.query('select id, total from reports where state = $1', [String(req.query.state)]);
  res.json(rows);
});
