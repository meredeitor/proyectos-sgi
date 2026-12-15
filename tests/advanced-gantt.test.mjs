import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAdvancedGantt } from '../advanced-gantt-model.mjs';
const fixture = () => ({ id: 'p1', title: 'Proyecto', team: ['Ana'], deliverables: [{ id: 'd1', title: 'Entrega', owner: 'Ana', due: '2026-12-20', status: 'progress', activities: [{ text: 'Actividad', owner: 'Luis', due: '2026-12-19', done: true }, { text: 'Sin fecha', due: '', done: false }] }] });
test('jerarquia, responsables y avance sin modificar origen', () => {
  const project = fixture(), before = JSON.stringify(project), result = buildAdvancedGantt(project);
  assert.equal(result.tasks.length, 3); assert.deepEqual(result.tasks.map(t => t.level), [0,1,2]);
  assert.equal(result.tasks[1].progress, 50); assert.equal(result.tasks[2].progress, 100);
  assert.equal(result.resources.length, 2); assert.equal(JSON.stringify(project), before);
  assert.ok(result.tasks.every(t => !t.canWrite && !t.canDelete && !t.depends));
});
test('fecha compromiso no implica hito explicito y fin de semana se conserva', () => {
  const result = buildAdvancedGantt(fixture());
  assert.equal(result.tasks[2].start, '2026-12-19'); assert.equal(result.tasks[2].end, '2026-12-19');
  assert.equal(result.tasks[2].endIsMilestone, false);
  assert.equal(result.tasks[1].start, '2026-12-19'); assert.equal(result.tasks[1].end, '2026-12-20');
});
test('sin fechas no inventa hoy y conserva lista por programar', () => {
  const project=fixture(); project.deliverables[0].due=''; project.deliverables[0].activities[0].due=null;
  const result=buildAdvancedGantt(project); assert.equal(result.tasks.length,0); assert.equal(result.unscheduled.length,3);
});
test('agrupacion sin fecha propia conserva pendiente el entregable', () => {
  const project=fixture(); project.deliverables[0].due='';
  const result=buildAdvancedGantt(project); assert.ok(result.tasks[1].code.includes('Resumen'));
  assert.equal(result.unscheduled.filter(i=>i.kind==='Entregable').length,1);
});
test('identificadores seguros y estables, fechas invalidas fuera del diagrama', () => {
  const project=fixture(); project.deliverables[0].id='id:< >'; project.deliverables[0].due='2026-02-30';
  const result=buildAdvancedGantt(project); assert.ok(result.tasks.every(t=>/^g[0-9a-f_]+$/.test(t.id)));
  assert.deepEqual(result.tasks.map(t=>t.id),buildAdvancedGantt(project).tasks.map(t=>t.id));
  assert.ok(result.unscheduled.some(i=>i.kind==='Entregable'));
});
