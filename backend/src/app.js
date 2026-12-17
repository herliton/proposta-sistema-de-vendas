import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import authRoutes from './routes/auth.js';
import clientesRoutes from './routes/clientes.js';
import vendedoresRoutes from './routes/vendedores.js';
import veiculosRoutes from './routes/veiculos.js';
import propostasRoutes from './routes/propostas.js';
import contratosRoutes from './routes/contratos.js';
import financeiroRoutes from './routes/financeiro.js';
import permissionsRoutes from './routes/permissions.js';
import reportsRoutes from './routes/reports.js';
import creditRecoveryRoutes from './routes/creditRecovery.js';
import sellerClientRegistrationRoutes from './routes/sellerClientRegistration.js';
import fichasRoutes from './routes/fichas.js';
import tabelasFinanciamentoRoutes from './routes/tabelasFinanciamento.js';
import dealsRoutes from './routes/deals.js';
import lojasRoutes from './routes/lojas.js';
import { ratesRoutes, benefitsRoutes } from './routes/financiamento.js';
import equipesRoutes from './routes/equipes.js';
import auditLogsRoutes from './routes/auditLogs.js';
import { prisma } from './config/database.js';
import { vehicleUploadDirectory } from './middleware/vehicleUpload.js';

dotenv.config();

const app = express();
const currentDir = path.dirname(fileURLToPath(import.meta.url));
const allowedOrigins = (process.env.CORS_ORIGINS || (process.env.NODE_ENV === 'production' ? '' : 'http://localhost:5173'))
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

if (process.env.NODE_ENV === 'production' && allowedOrigins.length === 0) {
  throw new Error('CORS_ORIGINS must contain the frontend origin in production.');
}

app.use(cors({
  origin: (origin, callback) => callback(null, !origin || allowedOrigins.includes(origin)),
}));
app.use(express.json());
// A pasta configurada pode conter outros arquivos; só expõe mídias geradas pelo upload (<uuid>.<ext>).
const vehicleMediaName = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpe?g|png|webp|mp4|webm|mov)$/i;
app.use('/uploads/vehicles', (req, res, next) => {
  let name = '';
  try { name = decodeURIComponent(req.path.slice(1)); } catch { return res.status(400).end(); }
  if (!vehicleMediaName.test(name)) return res.status(404).end();
  return next();
}, express.static(vehicleUploadDirectory, { index: false, dotfiles: 'deny' }));
app.use('/uploads', express.static(path.join(currentDir, '..', 'uploads'), { fallthrough: false, index: false }));

app.get('/api/health', async (req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return res.json({ success: true, message: 'API Soluções Financeiras online', data: { status: 'ok', database: 'connected', timestamp: new Date().toISOString() } });
  } catch {
    return res.status(503).json({ success: false, message: 'Banco de dados indisponível', data: { status: 'degraded', database: 'disconnected', timestamp: new Date().toISOString() } });
  }
});

app.use('/api/auth', authRoutes);
app.use('/api/permissions', permissionsRoutes);
app.use('/api/clientes', clientesRoutes);
app.use('/api/vendedores', vendedoresRoutes);
app.use('/api/veiculos', veiculosRoutes);
app.use('/api/propostas', propostasRoutes);
app.use('/api/contratos', contratosRoutes);
app.use('/api/financeiro', financeiroRoutes);
app.use('/api/reports', reportsRoutes);
app.use('/api/credit-recovery', creditRecoveryRoutes);
app.use('/api/seller-client-registration', sellerClientRegistrationRoutes);
app.use('/api/fichas', fichasRoutes);
app.use('/api/tabelas-financiamento', tabelasFinanciamentoRoutes);
app.use('/api/deals', dealsRoutes);
app.use('/api/stores', lojasRoutes);
app.use('/api/financing-rates', ratesRoutes);
app.use('/api/benefits', benefitsRoutes);
app.use('/api/teams', equipesRoutes);
app.use('/api/audit-logs', auditLogsRoutes);

app.use((err, req, res, next) => {
  if (err.status >= 400 && err.status < 500 && err.expose !== undefined) {
    return res.status(err.status).json({ success: false, message: err.status === 404 ? 'Arquivo não encontrado' : err.message });
  }
  console.error(err);

  if (['P2021', 'P2022'].includes(err.code)) {
    return res.status(503).json({ success: false, error: 'DATABASE_NOT_MIGRATED', message: 'O banco de dados está desatualizado. Execute as migrações (npm run db:migrate:deploy) ou o script backend/prisma/manual/financing_benefits_tables.sql.' });
  }

  res.status(500).json({
    success: false,
    message: 'Erro interno do servidor',
    error: err.message,
  });
});

export default app;
