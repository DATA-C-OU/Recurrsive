import express from 'express';
import { db } from './db.js';

export const audits = express.Router();
audits.get('/audits/by-actor', async (req, res) => {
  const { rows } = await db.query(`select id, action from audits where actor = '${req.query.actor}'`);
  res.json(rows);
});
