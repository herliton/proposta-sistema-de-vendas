import { createHash } from 'node:crypto';

export const migrationName = '20261103150000_vehicle_fipe_fields';
const fields = [
  { name: 'tipoVeiculo', length: 20, nullable: 'NO', defaultValue: 'cars', ddl: "VARCHAR(20) NOT NULL DEFAULT 'cars'" },
  { name: 'combustivel', length: 50, nullable: 'YES', defaultValue: null, ddl: 'VARCHAR(50) NULL' },
  { name: 'mesReferencia', length: 40, nullable: 'YES', defaultValue: null, ddl: 'VARCHAR(40) NULL' },
];
const expectedSql = "ALTER TABLE `Veiculo` ADD COLUMN `tipoVeiculo` VARCHAR(20) NOT NULL DEFAULT 'cars', ADD COLUMN `combustivel` VARCHAR(50) NULL, ADD COLUMN `mesReferencia` VARCHAR(40) NULL;";
const normalizeSql = (value) => value.replace(/\s+/g, ' ').trim();
const digest = (value) => createHash('sha256').update(value).digest('hex');
export class MigrationRecoveryError extends Error {}

export function recoveryPlan(columns) {
  const byName = new Map(columns.map((column) => [column.COLUMN_NAME, column]));
  const identifier = byName.get('id');
  if (!identifier || identifier.DATA_TYPE !== 'int' || identifier.EXTRA !== 'auto_increment') {
    throw new MigrationRecoveryError('A tabela Veiculo não corresponde ao modelo Prisma legado. Recuperação interrompida.');
  }
  for (const field of fields) {
    const column = byName.get(field.name);
    if (column && (column.DATA_TYPE !== 'varchar' ||
      Number(column.CHARACTER_MAXIMUM_LENGTH) !== field.length ||
      column.IS_NULLABLE !== field.nullable ||
      column.COLUMN_DEFAULT !== field.defaultValue || column.EXTRA !== '')) {
      throw new MigrationRecoveryError('Definição incompatível em Veiculo.' + field.name + '. Nenhuma coluna existente será alterada.');
    }
  }
  return fields.filter((field) => !byName.has(field.name))
    .map((field) => 'ALTER TABLE `Veiculo` ADD COLUMN `' + field.name + '` ' + field.ddl);
}

export async function recoverVehicleFipe(db, { sql, resolveApplied, backup, log = console.log }) {
  const historyExists = await db.$queryRawUnsafe(
    "SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='_prisma_migrations'");
  if (!historyExists.length) return false;
  const failed = await db.$queryRawUnsafe(
    'SELECT id, migration_name, checksum, started_at, applied_steps_count, logs FROM _prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL');
  if (!failed.length) return false;
  if (failed.length !== 1 || failed[0].migration_name !== migrationName) {
    throw new MigrationRecoveryError('Há migrations com falha fora da recuperação FIPE autorizada. Verifique o histórico antes de continuar.');
  }
  if (!failed[0].logs || !String(failed[0].logs).trim()) {
    throw new MigrationRecoveryError('A migration pode estar em andamento. Recuperação automática exige um registro de erro.');
  }
  const lfSql = sql.replace(/\r\n/g, '\n');
  const checksums = [sql, lfSql, lfSql.replace(/\n/g, '\r\n')].map(digest);
  if (normalizeSql(sql) !== expectedSql || !checksums.includes(failed[0].checksum)) {
    throw new MigrationRecoveryError('O checksum da migration FIPE diverge do arquivo versionado. Recuperação interrompida.');
  }
  const readColumns = () => db.$queryRawUnsafe(
    "SELECT COLUMN_NAME, DATA_TYPE, CHARACTER_MAXIMUM_LENGTH, IS_NULLABLE, COLUMN_DEFAULT, EXTRA FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='Veiculo'");
  const columns = await readColumns();
  const plan = recoveryPlan(columns);
  await backup({ migration: failed[0], columns, plannedStatements: plan });
  for (const statement of plan) await db.$executeRawUnsafe(statement);
  if (recoveryPlan(await readColumns()).length) {
    throw new MigrationRecoveryError('As três colunas FIPE ainda não estão completas. O histórico não foi resolvido.');
  }
  // resolve changes history only after the expected schema has been verified.
  await resolveApplied(migrationName);
  const stillFailed = await db.$queryRawUnsafe(
    'SELECT id FROM _prisma_migrations WHERE migration_name=? AND finished_at IS NULL AND rolled_back_at IS NULL', migrationName);
  if (stillFailed.length) throw new MigrationRecoveryError('O Prisma ainda registra a migration FIPE com falha.');
  log('Migration FIPE recuperada: três colunas verificadas; dados existentes preservados.');
  return true;
}
