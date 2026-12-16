import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { readFile, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { recoverVehicleFipe, migrationName, MigrationRecoveryError } from './recover-vehicle-fipe.js';

const backendDir = fileURLToPath(new URL('../', import.meta.url));
const cli = createRequire(import.meta.url).resolve('prisma/build/index.js');
const prismaCommand = (args) => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, [cli, ...args], { cwd: backendDir, env: process.env, stdio: 'inherit' });
  child.on('error', reject);
  child.on('exit', (code) => code === 0 ? resolve() : reject(new MigrationRecoveryError('Comando Prisma falhou (código ' + code + ').')));
});
let db;
let locked = false;
try {
  if (!process.env.DATABASE_URL) throw new MigrationRecoveryError('Configure DATABASE_URL antes da implantação.');
  const url = new URL(process.env.DATABASE_URL);
  if (url.protocol !== 'mysql:') throw new MigrationRecoveryError('A recuperação FIPE exige MySQL.');
  // A single connection keeps GET_LOCK and RELEASE_LOCK on the same session.
  url.searchParams.set('connection_limit', '1');
  db = new PrismaClient({ datasources: { db: { url: url.toString() } }, log: [] });
  const [{ acquired }] = await db.$queryRawUnsafe("SELECT GET_LOCK('vfc_fipe_migration_deploy', 60) AS acquired");
  if (Number(acquired) !== 1) throw new MigrationRecoveryError('Outra implantação está usando o banco. Tente novamente depois.');
  locked = true;
  const sql = await readFile(new URL('../prisma/migrations/' + migrationName + '/migration.sql', import.meta.url), 'utf8');
  await recoverVehicleFipe(db, {
    sql,
    resolveApplied: (name) => prismaCommand(['migrate', 'resolve', '--applied', name]),
    backup: async (metadata) => {
      const directory = await mkdtemp(path.join(tmpdir(), 'vfc-fipe-recovery-'));
      const file = path.join(directory, 'schema-before.json');
      await writeFile(file, JSON.stringify(metadata, (_, value) => typeof value === 'bigint' ? value.toString() : value, 2), { mode: 0o600 });
      console.log('Snapshot do histórico e das definições anteriores salvo em ' + file);
    },
  });
  await prismaCommand(['migrate', 'deploy']);
} catch (error) {
  console.error(error instanceof MigrationRecoveryError ? error.message :
    'Falha ao verificar o banco para implantação. Confira a conexão e as permissões; nenhum erro foi ignorado.');
  process.exitCode = 1;
} finally {
  if (locked) await db.$queryRawUnsafe("SELECT RELEASE_LOCK('vfc_fipe_migration_deploy')").catch(() => {});
  if (db) await db.$disconnect();
}
