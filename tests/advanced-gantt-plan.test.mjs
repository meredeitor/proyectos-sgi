import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { applyPlanChanges, planDuration, shiftPlanDate, validatePlanDates } from '../advanced-gantt-plan.mjs';
import { saveGanttPlan, verifyGanttPlan } from '../advanced-gantt-store.mjs';
import { scheduleRevision } from '../schedule-store.mjs';
import { buildAdvancedGantt } from '../advanced-gantt-model.mjs';
globalThis.crypto ??= webcrypto;
const fixture = () => ({id:'p',title:'Proyecto',leaderEmail:'ana@example.test',team:['Ana'],deliverables:[{id:'d',title:'Entregable',status:'progress',owner:'Ana',priority:'Alta',due:'2026-12-20',comments:['Conservar'],activities:[{text:'Pendiente',done:false,owner:'Ana',notes:'Nota',evidence:['archivo']},{id:'historica',text:'Terminada',done:true,due:'2026-12-10'}]}]});
const change = () => ({ref:{deliverableId:'d',activityIndex:0},plannedStart:'2026-12-18',due:'2026-12-20'});
test('duracion inclusiva y desplazamiento calendario sin saltar fin de semana',()=>{
  assert.equal(planDuration('2026-12-18','2026-12-20'),3);
  assert.equal(shiftPlanDate('2026-12-18',2),'2026-12-20');
  assert.equal(planDuration('2026-12-20','2026-12-20'),1);
});
test('fechas pendientes, invalidas y orden de fechas',()=>{
  assert.equal(validatePlanDates({plannedStart:'',due:''}).durationDays,null);
  assert.equal(validatePlanDates({plannedStart:'',due:'2026-12-20'}).durationDays,null);
  assert.throws(()=>validatePlanDates({plannedStart:'2026-12-20',due:'2026-12-19'}));
  assert.throws(()=>validatePlanDates({plannedStart:'2026-02-30',due:''}));
});
test('solo cambia fechas, asigna ID estable al guardar y conserva evidencia/avance/historia',()=>{
  const project=fixture(),before=JSON.stringify(project), result=applyPlanChanges(project,[change()]);
  assert.equal(JSON.stringify(project),before);
  const updated=result.deliverables[0].activities[0];
  assert.equal(updated.done,false);assert.equal(updated.owner,'Ana');assert.equal(updated.notes,'Nota');assert.deepEqual(updated.evidence,['archivo']);assert.ok(updated.id);assert.equal(updated.durationDays,3);
  assert.deepEqual(result.deliverables[0].activities[1],project.deliverables[0].activities[1]);
  assert.deepEqual(result.deliverables[0].comments,['Conservar']);assert.equal(result.deliverables[0].due,'2026-12-20');
  assert.equal(result.history[0].before.due,'');
});
test('borrador no crea IDs persistentes ni reprograma concluidas o referencias obsoletas',()=>{
  assert.equal(applyPlanChanges(fixture(),[change()],{assignIds:false}).deliverables[0].activities[0].id,undefined);
  assert.throws(()=>applyPlanChanges(fixture(),[{...change(),ref:{deliverableId:'d',activityIndex:1}}]),/concluidos/);
  const closed=fixture();closed.deliverables[0].status='done';assert.throws(()=>applyPlanChanges(closed,[change()]),/concluidos/);
  assert.throws(()=>applyPlanChanges(fixture(),[{...change(),ref:{deliverableId:'d',activityIndex:0,activityId:'otro'}}]),/cambio/);
  assert.throws(()=>applyPlanChanges(fixture(),[change(),change()]),/duplicados/);
});
test('proyeccion muestra rango planificado, solo pendientes editables y resumen sin mutacion',()=>{
  const result=applyPlanChanges(fixture(),[change()]);
  const model=buildAdvancedGantt({...fixture(),deliverables:result.deliverables},true);
  const task=model.tasks.find(t=>t.name==='Pendiente');assert.equal(task.start,'2026-12-18');assert.equal(task.end,'2026-12-20');assert.equal(task.endIsMilestone,false);assert.equal(task.editable,true);
  assert.equal(model.tasks.find(t=>t.name==='Terminada').editable,false);
  assert.ok(buildAdvancedGantt({...fixture(),deliverables:result.deliverables},false).tasks.every(t=>!t.editable));
});
function mock(profile={role:'admin',status:'active'}) {
  const state={project:fixture(),writes:0};
  const request={projectId:'p',baseline:scheduleRevision(state.project.deliverables),changes:[change()]};
  const options={request,user:{email:'ana@example.test'},projectRef:'project',profileRef:'profile',timestamp:()=> 'now',runTransaction:async callback=>callback({get:async ref=>({exists:()=>true,data:()=>ref==='project'?state.project:profile}),update:(ref,patch)=>{state.writes++;Object.assign(state.project,patch);}})};
  return {state,options};
}
test('transaccion y verificacion guardan fechas e historial en una escritura',async()=>{
  const {state,options}=mock(), result=await saveGanttPlan(options);assert.equal(state.writes,1);assert.equal(state.project.scheduleHistory.length,1);assert.equal(verifyGanttPlan(state.project,result),state.project);
  assert.throws(()=>verifyGanttPlan({...state.project,deliverables:[]},result));
  await assert.rejects(saveGanttPlan(options),/cambio/);assert.equal(state.writes,1);
});
test('concurrencia, permisos y fallo de conexion no guardan borradores',async()=>{
  for(const profile of [{role:'leader',status:'active'},{role:'admin',status:'disabled'}]) {
    const {state,options}=mock(profile);if(profile.role==='leader')options.user.email='otro@example.test';await assert.rejects(saveGanttPlan(options),/permiso/);assert.equal(state.writes,0);
  }
  const {state,options}=mock();state.project.deliverables[0].activities[0].done=true;await assert.rejects(saveGanttPlan(options),/cambio/);assert.equal(state.writes,0);
  await assert.rejects(saveGanttPlan({...options,runTransaction:async()=>{throw Error('Sin conexion');}}),/conexion/);assert.equal(state.writes,0);
});
