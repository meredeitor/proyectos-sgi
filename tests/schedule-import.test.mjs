import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseSchedule, buildPlan, bindProject, matchesProject, projectOwners } from '../schedule-core.mjs';
import { commitSchedule, verifyScheduleResult, scheduleRevision } from '../schedule-store.mjs';
globalThis.crypto ??= webcrypto;
const users = [{ id: 'u1', name: 'Ana', email: 'ana@example.test', status: 'active' }];
const project = { id: 'p1', title: 'Proyecto', team: ['Ana'], deliverables: [] };
const fixture = () => ({ schemaVersion: 1, project: { id: 'p1' }, deliverables: [{ title: 'Entrega', owner: 'Ana', due: null, status: 'progress', priority: 'Alta', activities: [{ text: 'Revisar', due: null }] }] });
test('responsables pertenecen al equipo del proyecto y no requieren cuenta', () => {
  const owners = projectOwners({ team: ['Joselyn Paz Loza', ' Ana ', 'Ana'] });
  assert.equal(owners.length, 2);
  const source = fixture(); source.deliverables[0].owner = 'joselyn paz loza';
  assert.deepEqual(buildPlan(source, project, owners).unresolved, []);
  assert.equal(buildPlan(source, project, owners).deliverables[0].owner, 'Joselyn Paz Loza');
  assert.deepEqual(buildPlan(source, project, projectOwners({ team: ['Otra persona'] })).unresolved, ['joselyn paz loza']);
});
test('JSON invalido y estructura invalida', () => {
  for (const raw of ['{', '{}', '[]', '{"schemaVersion":1,"project":{},"deliverables":[]}']) assert.throws(() => parseSchedule(raw));
});
test('cronograma valido y fechas pendientes, sin mutar origen', () => {
  const source = fixture(), before = JSON.stringify(source);
  const plan = buildPlan(source, project, users);
  assert.deepEqual(plan.errors, []); assert.deepEqual(plan.unresolved, []);
  assert.equal(plan.summary.deliverables.created, 1); assert.equal(plan.summary.activities.created, 1);
  assert.equal(plan.deliverables[0].due, ''); assert.equal(JSON.stringify(source), before); assert.equal(project.deliverables.length, 0);
});
test('usuario desconocido, seleccion manual y sin asignar', () => {
  const source = fixture(); source.deliverables[0].owner = 'Desconocido';
  assert.deepEqual(buildPlan(source, project, users).unresolved, ['Desconocido']);
  assert.equal(buildPlan(source, project, users, { Desconocido: 'u1' }).deliverables[0].owner, 'Ana');
  const pending = buildPlan(source, project, users, { Desconocido: '' });
  assert.equal(pending.unresolved.length, 0); assert.equal(pending.deliverables[0].owner, '');
});
test('fechas imposibles, estados y prioridades invalidos', () => {
  const source = fixture(); Object.assign(source.deliverables[0], { due: '2026-02-30', status: 'inventado', priority: 'Urgente' });
  assert.equal(buildPlan(source, project, users).errors.length, 3);
});
test('duplicados y proyecto incorrecto', () => {
  const source = fixture(); source.deliverables.push(structuredClone(source.deliverables[0]));
  source.deliverables[0].activities.push({ text: 'REVISAR' });
  assert.equal(buildPlan(source, project, users).errors.length, 2);
  source.project.id = 'otro'; assert.match(buildPlan(source, project, users).errors[0], /proyecto/);
});
test('repetir importacion no duplica registros', () => {
  const source = fixture(), first = buildPlan(source, project, users);
  const again = buildPlan(source, { ...project, deliverables: first.deliverables }, users);
  assert.equal(again.summary.deliverables.created, 0); assert.equal(again.summary.activities.created, 0);
  assert.equal(again.deliverables.length, 1); assert.equal(again.deliverables[0].activities.length, 1);
});
test('conserva concluidas, historicos, evidencias y campos desconocidos', () => {
  const existing = { ...project, deliverables: [{ id: 'd1', title: 'Entrega', status: 'progress', comments: ['Comentario'], activities: [{ text: 'Revisar', done: true, due: '2025-01-01', evidence: ['foto'] }] }] };
  const plan = buildPlan(fixture(), existing, users, {}, 'update');
  assert.deepEqual(plan.deliverables, existing.deliverables);
  existing.deliverables[0].activities.push({ text: 'Otra', done: false });
  const partial = buildPlan(fixture(), existing, users, {}, 'update');
  assert.deepEqual(partial.deliverables[0].activities[0], existing.deliverables[0].activities[0]);
  assert.deepEqual(partial.deliverables[0].comments, ['Comentario']); assert.equal(partial.deliverables[0].activities.length, 2);
});
test('modo individual requiere seleccion explicita', () => {
  assert.equal(buildPlan(fixture(), project, users, {}, 'select').deliverables.length, 0);
  const selected = buildPlan(fixture(), project, users, {}, 'select', { d0: true, d0a0: true });
  assert.equal(selected.deliverables[0].activities.length, 1);
});
test('Dan Post: 11 entregables, 87 actividades, fechas intermedias y areas propuestas', () => {
  const source = parseSchedule(readFileSync(new URL('../imports/dan-post-cronograma-2026.json', import.meta.url), 'utf8'));
  const p = { id: 'dan', title: source.project.title, deliverables: [] };
  const plan = buildPlan(source, p, [], Object.fromEntries(['Joselyn Paz Loza', 'Viridiana Marín', 'Soraya Rodríguez', 'Montserrat Campos', 'Liliana Marín', 'Saúl Hernández', 'Dolores Segura', 'Vanessa Hernández', 'Área autorizada', 'Desarrollo', 'Alexis Ojeda'].map(name => [name, ''])));
  assert.deepEqual(plan.errors, []); assert.deepEqual(plan.unresolved, []);
  assert.equal(plan.summary.deliverables.created, 11); assert.equal(plan.summary.activities.created, 87);
  assert.equal(plan.deliverables[3].due, ''); assert.match(plan.deliverables[4].description, /Roberto/);
});
function storeMock(profile = { role: 'admin', status: 'active' }) {
  let stored = structuredClone(project), writes = 0;
  return {
    get stored() { return stored; }, get writes() { return writes; },
    options: { user: { email: 'ana@example.test' }, users, projectRef: 'project', profileRef: 'profile', normalize: x => x, timestamp: () => 'now',
      runTransaction: async callback => callback({ get: async ref => ({ exists: () => true, data: () => ref === 'project' ? stored : profile }), update: (ref, patch) => { stored = { ...stored, ...patch }; writes++; } }) },
  };
}
const request = () => ({ project, data: fixture(), mapping: {}, mode: 'new', selected: {}, baseline: '[]' });
test('vinculacion explicita al proyecto destino conserva referencia de origen', () => {
  const source = fixture(); source.project = { title: 'Nombre distinto del archivo', id: 'anterior' };
  assert.equal(matchesProject(source.project, project), false);
  const bound = bindProject(source, project);
  assert.equal(matchesProject(bound.project, project), true);
  assert.equal(source.project.id, 'anterior');
  assert.match(bound.notes, /Nombre distinto del archivo/);
  assert.deepEqual(buildPlan(bound, project, users).errors, []);
});
test('transaccion atomica guarda recibo y rechaza importacion repetida', async () => {
  const mock = storeMock(), req = request();
  await commitSchedule({ ...mock.options, request: req });
  assert.equal(mock.writes, 1); assert.equal(mock.stored.scheduleImports.length, 1);
  await assert.rejects(commitSchedule({ ...mock.options, request: req }), /ya fue aplicada/);
  assert.equal(mock.writes, 1);
});
test('verifica datos y recibo del servidor antes de mostrar exito', async () => {
  const mock = storeMock();
  const result = await commitSchedule({ ...mock.options, request: request() });
  assert.equal(verifyScheduleResult(mock.stored, result), mock.stored);
  assert.throws(() => verifyScheduleResult({ ...mock.stored, deliverables: [] }, result), /resultado esperado/);
  assert.throws(() => verifyScheduleResult({ ...mock.stored, scheduleImports: [] }, result), /resultado esperado/);
  assert.throws(() => verifyScheduleResult(null, result), /resultado esperado/);
  const reordered = JSON.parse(JSON.stringify(mock.stored), (key, value) => value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).reverse()) : value);
  assert.doesNotThrow(() => verifyScheduleResult(reordered, result));
});
test('restricciones de permisos, concurrencia y fallo de conexion no escriben', async () => {
  for (const profile of [{ role: 'admin', status: 'disabled' }, { role: 'leader', status: 'active' }, { role: 'usuario', status: 'active' }]) {
    const mock = storeMock(profile); await assert.rejects(commitSchedule({ ...mock.options, request: request() }), /permiso/); assert.equal(mock.writes, 0);
  }
  const mock = storeMock(), req = request(); req.baseline = '[{}]';
  await assert.rejects(commitSchedule({ ...mock.options, request: req }), /cambio desde/); assert.equal(mock.writes, 0);
  await assert.rejects(commitSchedule({ ...mock.options, request: request(), runTransaction: async () => { throw new Error('offline'); } }), /offline/);
  assert.equal(mock.writes, 0);
});
test('revision estable: registros antiguos sin fecha y distinto orden de propiedades', async () => {
  const legacy = [{ id: 'old', title: 'Entregable anterior', activities: [{ text: 'Anterior', done: false }] }];
  const reordered = [{ activities: [{ done: false, text: 'Anterior' }], title: 'Entregable anterior', id: 'old' }];
  assert.equal(scheduleRevision(legacy), scheduleRevision(reordered));
  const mock = storeMock(); mock.stored.deliverables = legacy;
  const req = request(); req.baseline = scheduleRevision(legacy);
  const normalize = stored => ({ ...stored, deliverables: stored.deliverables.map(d => ({ ...d, createdAt: new Date().toISOString() })) });
  const result = await commitSchedule({ ...mock.options, normalize, request: req });
  assert.equal(result.summary.deliverables.created, 1);
  assert.equal(mock.stored.deliverables.length, 2);
});
test('revision detecta cambios reales de actividades', async () => {
  const mock = storeMock();
  const legacy = [{ id: 'old', title: 'Anterior', activities: [{ text: 'Actividad', done: false }] }];
  const req = request(); req.baseline = scheduleRevision(legacy);
  mock.stored.deliverables = structuredClone(legacy); mock.stored.deliverables[0].activities[0].done = true;
  await assert.rejects(commitSchedule({ ...mock.options, request: req }), /cambio desde/);
  assert.equal(mock.writes, 0);
});
test('prioridad de actividad en importacion, actualizacion y validacion', () => {
  const source = fixture(); source.deliverables[0].activities[0].priority = 'Baja';
  const first = buildPlan(source, project, users);
  assert.equal(first.deliverables[0].activities[0].priority, 'Baja');
  source.deliverables[0].activities[0].priority = 'Alta';
  const updated = buildPlan(source, { ...project, deliverables: first.deliverables }, users, {}, 'update');
  assert.equal(updated.deliverables[0].activities[0].priority, 'Alta');
  source.deliverables[0].activities[0].priority = 'Urgente';
  assert.ok(buildPlan(source, project, users).errors.some(error => error.includes('prioridad')));
});
