require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const db = require('./db');
const routes = require('./routes');

const required = ['DATABASE_URL','JWT_SECRET','ETL_API_TOKEN'];
for (const key of required) {
  if (!process.env[key]) {
    console.error(`Missing required environment variable: ${key}`);
    process.exit(1);
  }
}

const app = express();
app.disable('x-powered-by');
app.use(helmet());
app.use(cors({ origin: (process.env.CORS_ORIGIN || 'http://localhost:5173').split(',').map(x => x.trim()), credentials: true }));
app.use(express.json({ limit: '1mb' }));
app.use('/api', rateLimit({ windowMs: 60_000, limit: 300, standardHeaders: 'draft-7', legacyHeaders: false }));

app.get('/health', async (_req,res) => {
  try { await db.query('SELECT 1'); res.json({ success:true,api:'healthy',database:'connected' }); }
  catch { res.status(503).json({ success:false,api:'healthy',database:'disconnected' }); }
});
app.use('/api', routes);
app.use((req,res) => res.status(404).json({ success:false,message:'Route not found' }));
app.use((err,_req,res,_next) => {
  console.error(err);
  res.status(err.status || 500).json({ success:false,message:err.status ? err.message : 'Internal server error' });
});

const port = Number(process.env.PORT) || 4000;
const server = app.listen(port, () => console.log(`E-commerce API listening on port ${port}`));
const shutdown = () => server.close(() => db.pool.end(() => process.exit(0)));
process.on('SIGTERM',shutdown);
process.on('SIGINT',shutdown);
