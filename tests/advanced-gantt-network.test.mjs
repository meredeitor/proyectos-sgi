import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import {inspectNetwork,assertValidNetwork,criticalPathWithEngine,resolvePredecessor,networkEntries} from '../advanced-gantt-network.mjs';
import {applyPlanChanges} from '../advanced-gantt-plan.mjs';
import {buildAdvancedGantt} from '../advanced-gantt-model.mjs';
globalThis.crypto??=webcrypto;
const context=vm.createContext({console});
for(const file of ['ganttTask.js','ganttMaster.js'])vm.runInContext(readFileSync(new URL('../vendor/jquery-gantt/'+file,import.meta.url),'utf8'),context);
const engine={compute:context.GanttMaster.prototype.computeCriticalPath,setLatest:context.Task.prototype.setLatest};
const ref=index=>({deliverableId:'d',activityIndex:index});
const fixture=()=>({id:'p',title:'Red',deliverables:[{id:'d',title:'Entrega',status:'progress',activities:[
  {id:'a',text:'A',plannedStart:'2026-12-01',due:'2026-12-02',done:false},
  {id:'b',text:'B',plannedStart:'2026-12-03',due:'2026-12-05',predecessors:[{deliverableId:'d',activityId:'a'}],done:false},
  {id:'c',text:'C',plannedStart:'2026-12-03',due:'2026-12-03',predecessors:[{deliverableId:'d',activityId:'a'}],done:false},
  {id:'h',text:'Hito',isMilestone:true,plannedStart:'2026-12-06',due:'2026-12-06',predecessors:[{deliverableId:'d',activityId:'b'},{deliverableId:'d',activityId:'c'}],done:false},
]}]});
test('CPM original sobre bifurcacion e hito cero, con holgura',()=>{
  const result=criticalPathWithEngine(inspectNetwork(fixture()),engine);assert.equal(result.ready,true);assert.equal(result.duration,5);
  assert.equal(result.rows.find(row=>row.title==='C').slack,2);
  assert.deepEqual(result.rows.filter(row=>row.critical).map(row=>row.title),['A','B','Hito']);
});
test('ciclos, autorreferencias, duplicados, agrupaciones y referencias inexistentes',()=>{
  for(const predecessors of [[ref(0)],[ref(1),ref(1)],[{deliverableId:'d'}],[{deliverableId:'otro'}]]){
    const project=fixture();project.deliverables[0].activities[0].predecessors=predecessors;assert.throws(()=>assertValidNetwork(project));
  }
  const project=fixture();project.deliverables[0].activities[0].predecessors=[ref(1)];assert.match(inspectNetwork(project).errors.join(),/ciclo/);
});
test('no presenta ruta critica con fechas faltantes o dependencia incumplida',()=>{
  const project=fixture();project.deliverables[0].activities[0].plannedStart='';assert.equal(criticalPathWithEngine(inspectNetwork(project),engine).ready,false);
  const bad=fixture();bad.deliverables[0].activities[1].plannedStart='2026-12-02';assert.ok(inspectNetwork(bad).violations.length);assert.equal(criticalPathWithEngine(inspectNetwork(bad),engine).ready,false);
});
test('guardar referencias por ID resiste reordenamiento y preserva concluidas',()=>{
  const project=fixture();const activities=project.deliverables[0].activities;activities[0].id=undefined;activities[0].done=true;activities[1].predecessors=[];activities[2].predecessors=[];activities[3].predecessors=[];
  const original=JSON.stringify(project);
  const result=applyPlanChanges(project,[{ref:ref(1),plannedStart:'2026-12-03',due:'2026-12-05',predecessors:[ref(0)]}]);
  assert.equal(JSON.stringify(project),original);
  assert.ok(result.deliverables[0].activities[0].id);assert.equal(result.deliverables[0].activities[0].done,true);
  const dependency=result.deliverables[0].activities[1].predecessors[0];assert.ok(dependency.activityId);assert.equal(dependency.activityIndex,undefined);
  const reordered={...project,deliverables:result.deliverables};reordered.deliverables[0].activities.reverse();assert.equal(resolvePredecessor(networkEntries(reordered),dependency).title,'A');
});
test('hitos explicitos, duracion cero, historial y proteccion de concluidas',()=>{
  const project=fixture();const result=applyPlanChanges(project,[{ref:ref(2),plannedStart:'2026-12-03',due:'2026-12-03',isMilestone:true}]);
  assert.equal(result.deliverables[0].activities[2].durationDays,0);assert.equal(result.history[0].after.isMilestone,true);
  const model=buildAdvancedGantt({...project,deliverables:result.deliverables});assert.equal(model.tasks.find(task=>task.name==='C').endIsMilestone,true);assert.ok(model.network.visualEdges.length);
  assert.throws(()=>applyPlanChanges(project,[{ref:ref(1),plannedStart:'2026-12-03',due:'2026-12-05',isMilestone:true}]),/hito/);
  assert.throws(()=>applyPlanChanges(project,[{ref:{deliverableId:'d'},plannedStart:'',due:'2026-12-06',isMilestone:true}]),/agrupacion/);
  project.deliverables[0].activities[1].done=true;assert.throws(()=>applyPlanChanges(project,[{ref:ref(1),plannedStart:'2026-12-03',due:'2026-12-05',predecessors:[]}]),/concluidos/);
});
test('borrador valida ciclo completo antes de mutar datos y no asigna IDs',()=>{
  const project=fixture();assert.throws(()=>applyPlanChanges(project,[{ref:ref(0),plannedStart:'2026-12-01',due:'2026-12-02',predecessors:[ref(1)]}],{assignIds:false}),/ciclo/);
  const changes=[{ref:ref(1),plannedStart:'2026-12-03',due:'2026-12-05',predecessors:[]}];assert.equal(applyPlanChanges(project,changes,{assignIds:false}).deliverables[0].activities[1].predecessors.length,0);
});
