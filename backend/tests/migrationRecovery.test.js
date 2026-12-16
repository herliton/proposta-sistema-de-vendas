import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { recoverVehicleFipe, recoveryPlan, migrationName } from '../scripts/recover-vehicle-fipe.js';

const sql = readFileSync(new URL('../prisma/migrations/' + migrationName + '/migration.sql', import.meta.url), 'utf8');
const checksum = createHash('sha256').update(sql).digest('hex');
const base = { COLUMN_NAME: 'id', DATA_TYPE: 'int', EXTRA: 'auto_increment' };
const fields = [
  { COLUMN_NAME: 'tipoVeiculo', DATA_TYPE: 'varchar', CHARACTER_MAXIMUM_LENGTH: 20n, IS_NULLABLE: 'NO', COLUMN_DEFAULT: 'cars', EXTRA: '' },
  { COLUMN_NAME: 'combustivel', DATA_TYPE: 'varchar', CHARACTER_MAXIMUM_LENGTH: 50n, IS_NULLABLE: 'YES', COLUMN_DEFAULT: null, EXTRA: '' },
  { COLUMN_NAME: 'mesReferencia', DATA_TYPE: 'varchar', CHARACTER_MAXIMUM_LENGTH: 40n, IS_NULLABLE: 'YES', COLUMN_DEFAULT: null, EXTRA: '' },
];
function fixture({ columns = [base, ...fields], failures = [{ id: 'failed', migration_name: migrationName, checksum, logs: '1060 Duplicate column tipoVeiculo' }], history = true, ddlFailure = false } = {}) {
  let state = structuredClone(columns);
  let failed = structuredClone(failures);
  const writes = [], calls = [];
  let snapshot;
  const db = {
    async $queryRawUnsafe(query) {
      if (query.includes('information_schema.TABLES')) return history ? [{}] : [];
      if (query.includes('information_schema.COLUMNS')) return state;
      return failed;
    },
    async $executeRawUnsafe(statement) {
      writes.push(statement);
      if (ddlFailure) throw Error('DDL recusado');
      const field = fields.find((item) => statement.includes('ADD COLUMN `' + item.COLUMN_NAME + '`'));
      assert.ok(field, 'Somente os campos FIPE podem ser adicionados');
      state.push(field);
    },
  };
  const options = {
    sql,
    backup: async (metadata) => { snapshot = structuredClone(metadata); calls.push('backup'); },
    resolveApplied: async (name) => {
      assert.equal(name, migrationName);
      assert.deepEqual(recoveryPlan(state), []);
      calls.push('resolve');
      failed = [];
    },
    log() {},
  };
  return { db, options, writes, calls, snapshot: () => snapshot };
}

test('colunas compatíveis: resolve depois do snapshot, sem DDL', async () => {
  const f = fixture();
  assert.equal(await recoverVehicleFipe(f.db, f.options), true);
  assert.deepEqual(f.writes, []);
  assert.deepEqual(f.calls, ['backup', 'resolve']);
});
for (let count = 0; count < 3; count++) {
  test('schema parcial com ' + count + ' colunas: completa apenas as ausentes', async () => {
    const f = fixture({ columns: [base, ...fields.slice(0, count)] });
    await recoverVehicleFipe(f.db, f.options);
    assert.equal(f.writes.length, 3 - count);
    assert.equal(f.snapshot().columns.length, count + 1);
    assert.equal(f.calls.at(-1), 'resolve');
  });
}
for (const change of [
  { DATA_TYPE: 'text' }, { CHARACTER_MAXIMUM_LENGTH: 21n },
  { IS_NULLABLE: 'YES' }, { COLUMN_DEFAULT: 'motorcycles' }, { EXTRA: 'STORED GENERATED' },
]) {
  test('schema incompatível ' + Object.keys(change)[0] + ': aborta sem gravações', async () => {
    const f = fixture({ columns: [base, { ...fields[0], ...change }] });
    await assert.rejects(recoverVehicleFipe(f.db, f.options), /Definição incompatível/);
    assert.deepEqual(f.writes, []);
    assert.deepEqual(f.calls, []);
  });
}
test('modelo SVA com UUID não é alterado', () => {
  assert.throws(() => recoveryPlan([{ ...base, DATA_TYPE: 'char' }]), /modelo Prisma legado/);
});
test('outra migration com falha não é resolvida', async () => {
  const f = fixture({ failures: [{ migration_name: 'outra', checksum }] });
  await assert.rejects(recoverVehicleFipe(f.db, f.options), /fora da recuperação/);
  assert.deepEqual(f.calls, []);
});
test('checksum divergente aborta antes de gravar', async () => {
  const f = fixture({ failures: [{ migration_name: migrationName, logs: 'failure', checksum: 'diferente' }] });
  await assert.rejects(recoverVehicleFipe(f.db, f.options), /checksum/);
  assert.deepEqual(f.calls, []);
});
test('SQL alterado não pode ser resolvido', async () => {
  const f = fixture();
  await assert.rejects(recoverVehicleFipe(f.db, { ...f.options, sql: sql + '\nDROP TABLE Veiculo;' }), /checksum/);
  assert.deepEqual(f.calls, []);
});
test('falha no snapshot impede DDL e resolve', async () => {
  const f = fixture({ columns: [base] });
  await assert.rejects(recoverVehicleFipe(f.db, { ...f.options, backup: async () => { throw Error('disco cheio'); } }), /disco cheio/);
  assert.deepEqual(f.writes, []);
  assert.deepEqual(f.calls, []);
});
test('falha no DDL não marca migration como aplicada', async () => {
  const f = fixture({ columns: [base], ddlFailure: true });
  await assert.rejects(recoverVehicleFipe(f.db, f.options), /DDL recusado/);
  assert.deepEqual(f.calls, ['backup']);
});
test('segunda execução não repete a recuperação', async () => {
  const f = fixture();
  await recoverVehicleFipe(f.db, f.options);
  assert.equal(await recoverVehicleFipe(f.db, f.options), false);
  assert.deepEqual(f.calls, ['backup', 'resolve']);
});
test('banco novo não é marcado como aplicado', async () => {
  const f = fixture({ history: false });
  assert.equal(await recoverVehicleFipe(f.db, f.options), false);
  assert.deepEqual(f.calls, []);
});

test('migration ainda em execução não é resolvida', async () => {
  const f = fixture({ failures: [{ migration_name: migrationName, checksum, logs: null }] });
  await assert.rejects(recoverVehicleFipe(f.db, f.options), /pode estar em andamento/);
  assert.deepEqual(f.calls, []);
});