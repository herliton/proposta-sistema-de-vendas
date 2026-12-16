import test from 'node:test';
import assert from 'node:assert/strict';
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const enabled = process.env.VFC_MYSQL_RECOVERY_TEST === '1';
test('MySQL: banco novo, P3009, schema parcial, preservação de dados e reexecução', { skip: !enabled, timeout: 180000 }, async () => {
  const url = new URL(process.env.DATABASE_URL);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'Teste permitido apenas no MySQL local');
  const name = 'vfc_recovery_test_' + Date.now();
  assert.match(name, /^vfc_recovery_test_[0-9]+$/);
  const admin = new PrismaClient({ log: [] });
  let fixture, created = false;
  const backend = fileURLToPath(new URL('../', import.meta.url));
  const run = () => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['scripts/deploy-database.js'], {
      cwd: backend, env: { ...process.env, DATABASE_URL: url.toString() }, stdio: 'inherit',
    });
    child.on('error', reject);
    child.on('exit', (code) => code === 0 ? resolve() : reject(Error('Deploy falhou: ' + code)));
  });
  const markFailed = async () => {
    assert.equal(await fixture.$executeRawUnsafe(
      "UPDATE _prisma_migrations SET finished_at=NULL, logs='1060 Duplicate column tipoVeiculo' WHERE migration_name=? AND finished_at IS NOT NULL AND rolled_back_at IS NULL",
      '20261103150000_vehicle_fipe_fields'), 1);
  };
  const noFailed = async () => {
    const [{ total }] = await fixture.$queryRawUnsafe(
      'SELECT COUNT(*) AS total FROM _prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL');
    assert.equal(Number(total), 0);
  };
  try {
    await admin.$executeRawUnsafe('CREATE DATABASE `' + name + '` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
    created = true;
    url.pathname = '/' + name;
    fixture = new PrismaClient({ datasources: { db: { url: url.toString() } }, log: [] });
    await run();
    await noFailed();
    await fixture.$executeRawUnsafe("INSERT INTO Veiculo (marca,modelo,ano,lojaId,updatedAt,fotoFrente,combustivel) SELECT 'Fixture','Recovery',2020,id,CURRENT_TIMESTAMP(3),'/uploads/fixture.jpg','Gasolina' FROM Loja ORDER BY id LIMIT 1");
    const rowsBefore = await fixture.$queryRawUnsafe('SELECT id,marca,modelo,fotoFrente,combustivel FROM Veiculo');
    assert.equal(rowsBefore.length, 1);
    await markFailed();
    await run();
    await noFailed();
    assert.deepEqual(await fixture.$queryRawUnsafe('SELECT id,marca,modelo,fotoFrente,combustivel FROM Veiculo'), rowsBefore);
    const countHistory = async () => Number((await fixture.$queryRawUnsafe('SELECT COUNT(*) AS total FROM _prisma_migrations'))[0].total);
    const historyBefore = await countHistory();
    await run();
    assert.equal(await countHistory(), historyBefore);
    // Destructive fixture setup is confined to the newly created temporary database.
    await fixture.$executeRawUnsafe('ALTER TABLE Veiculo DROP COLUMN mesReferencia');
    await markFailed();
    await run();
    await noFailed();
    assert.deepEqual(await fixture.$queryRawUnsafe('SELECT id,marca,modelo,fotoFrente,combustivel FROM Veiculo'), rowsBefore);
    const columns = await fixture.$queryRawUnsafe("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='Veiculo' AND COLUMN_NAME IN ('tipoVeiculo','combustivel','mesReferencia')");
    assert.equal(columns.length, 3);
  } finally {
    if (fixture) await fixture.$disconnect();
    if (created) {
      assert.match(name, /^vfc_recovery_test_[0-9]+$/);
      await admin.$executeRawUnsafe('DROP DATABASE `' + name + '`');
    }
    await admin.$disconnect();
  }
});
