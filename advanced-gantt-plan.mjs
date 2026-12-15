import { assertValidNetwork, normalizePredecessors, networkEntries, resolvePredecessor } from "./advanced-gantt-network.mjs?v=43";
export const validPlanDate = value => value === "" || typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
export const planDuration = (start, due) => start && due && validPlanDate(start) && validPlanDate(due) ? Math.round((Date.parse(due) - Date.parse(start)) / 86400000) + 1 : null;
export function shiftPlanDate(date, days) {
  if (!date || !validPlanDate(date) || !Number.isInteger(days)) throw Error("Fecha o duracion invalida.");
  const shifted = new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10);
  if (!/^\d{4}-/.test(shifted)) throw Error("La fecha queda fuera del rango permitido.");
  return shifted;
}
export const planKey = ref => JSON.stringify([ref.deliverableId, ref.activityIndex ?? null]);
const completed = item => item.status === "done" || Boolean(item.activities?.length && item.activities.every(activity => activity.done));
export function planningRecords(project) {
  return (project.deliverables || []).flatMap(item => [
    { ref: { deliverableId: item.id }, title: item.title, kind: "Entregable", owner: item.owner, locked: completed(item), record: item },
    ...(item.activities || []).map((value, index) => { const activity = typeof value === "string" ? { text: value, owner: "", due: "", done: false } : value; return { ref: { deliverableId: item.id, activityIndex: index, ...(activity.id ? { activityId: activity.id } : {}) }, title: activity.text, parent: item.title, kind: "Actividad", owner: activity.owner, locked: completed(item) || activity.done, record: activity }; }),
  ]);
}
export function validatePlanDates(value) {
  if (!value || typeof value.plannedStart !== "string" || typeof value.due !== "string" || !validPlanDate(value.plannedStart) || !validPlanDate(value.due)) throw Error("Usa fechas validas o deja el campo vacio.");
  if (value.plannedStart && value.due && value.due < value.plannedStart) throw Error("La fecha fin no puede ser anterior al inicio.");
  if (value.isMilestone != null && typeof value.isMilestone !== "boolean") throw Error("El indicador de hito debe ser booleano.");
  if (value.isMilestone && (!value.due || value.plannedStart && value.plannedStart !== value.due)) throw Error("Un hito requiere una fecha unica, sin duracion.");
  const duration = value.isMilestone ? 0 : planDuration(value.plannedStart, value.due);
  if (duration != null && (duration < (value.isMilestone ? 0 : 1) || duration > 36500)) throw Error("La duracion debe estar entre 1 y 36500 dias; los hitos tienen duracion cero.");
  return { plannedStart: value.plannedStart, due: value.due, durationDays: duration };
}
export function planningState(project, record) {
  let predecessors;
  try { predecessors = normalizePredecessors(project, record.predecessors || []); } catch { predecessors = record.predecessors || []; }
  return { plannedStart: record.plannedStart || "", due: record.due || "", durationDays: record.isMilestone ? 0 : planDuration(record.plannedStart, record.due), isMilestone: record.isMilestone === true, predecessors };
}
export function applyPlanChanges(project, changes, { assignIds = true } = {}) {
  if (!Array.isArray(changes) || !changes.length || changes.length > 2200) throw Error("No hay cambios validos para guardar.");
  const result = structuredClone(project), records = planningRecords(result), seen = new Set(), history = [];
  changes.forEach(change => {
    const key = planKey(change.ref || {});
    if (seen.has(key)) throw Error("Hay cambios duplicados para un mismo registro.");
    seen.add(key);
    const entry = records.find(item => planKey(item.ref) === key);
    if (!entry || change.ref.activityId && entry.record.id !== change.ref.activityId) throw Error("El registro cambio o ya no existe. Recarga el proyecto.");
    if (entry.locked) throw Error("No se pueden reprogramar registros concluidos.");
    if (entry.ref.activityIndex != null) {
      const parent = result.deliverables.find(item => item.id === entry.ref.deliverableId);
      if (typeof parent.activities[entry.ref.activityIndex] === "string") parent.activities[entry.ref.activityIndex] = entry.record;
    }
    const merged = { ...entry.record, ...change };
    const next = { ...validatePlanDates(merged), isMilestone: merged.isMilestone === true, predecessors: normalizePredecessors(result, merged.predecessors || []) };
    const before = planningState(result, entry.record);
    if (JSON.stringify(before) === JSON.stringify(next)) return;
    Object.assign(entry.record, next);
    if (assignIds && entry.ref.activityIndex != null && !entry.record.id) entry.record.id = crypto.randomUUID();
    history.push({ ref: { ...entry.ref, ...(entry.record.id && entry.ref.activityIndex != null ? { activityId: entry.record.id } : {}) }, title: entry.title, before, after: next });
  });
  if (!history.length) throw Error("No hay cambios de planificacion para guardar.");
  assertValidNetwork(result);
  const all = networkEntries(result);
  all.forEach(entry => {
    if (!entry.record.predecessors?.length) return;
    entry.record.predecessors = normalizePredecessors(result, entry.record.predecessors).map(ref => {
      const predecessor = resolvePredecessor(all, ref);
      if (assignIds && predecessor.ref.activityIndex != null && !predecessor.record.id) {
        predecessor.record.id = crypto.randomUUID();
        const parent = result.deliverables.find(item => item.id === predecessor.ref.deliverableId);
        parent.activities[predecessor.ref.activityIndex] = predecessor.record;
        predecessor.ref.activityId = predecessor.record.id;
      }
      return assignIds ? { deliverableId: ref.deliverableId, ...(predecessor.ref.activityIndex != null ? { activityId: predecessor.record.id } : {}) } : predecessor.ref;
    });
  });
  history.forEach(change => { const entry = planningRecords(result).find(item=>planKey(item.ref)===planKey(change.ref)); change.after = planningState(result, entry.record); });
  return { deliverables: result.deliverables, history };
}
