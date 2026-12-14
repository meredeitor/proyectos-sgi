export const key = (value) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/^e\d+\s*[.:-]?\s*/, "").replace(/[^a-z0-9]+/g, " ").trim();
export const projectOwners = project => [...new Set((project.team || []).map(name => String(name).trim()).filter(Boolean))].map(name => ({ id: name, name, status: "active" }));
const states = { planned: "planned", planeado: "planned", pendiente: "planned", progress: "progress", "en proceso": "progress", review: "review", "en revision": "review", "pendiente de confirmar": "review", "entregado con observaciones": "review", done: "done", concluido: "done", completado: "done" };
const priorities = { alta: "Alta", media: "Media", baja: "Baja" };
const plain = (value) => value && typeof value === "object" && !Array.isArray(value);
const dateValid = (value) => value == null || value === "" || (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value);
const append = (old, next) => !next || String(old || "").includes(next) ? old || "" : [old, next].filter(Boolean).join("\n");
export const matchesProject = (source, target) => source.id ? source.id === target.id : Boolean(key(source.title)) && key(source.title) === key(target.title);
export function bindProject(data, target) {
  return { ...data, notes: append(data.notes, `Proyecto de origen del archivo: ${data.project.title || "Sin nombre"}${data.project.id ? ` (${data.project.id})` : ""}. Destino confirmado: ${target.title} (${target.id}).`), project: { ...data.project, id: target.id, title: target.title } };
}
export function parseSchedule(text) {
  const data = JSON.parse(text);
  if (!plain(data) || data.schemaVersion !== 1 || !plain(data.project) || !Array.isArray(data.deliverables) || !data.deliverables.length) throw new Error("Se requiere schemaVersion: 1, project y una lista no vacia de deliverables.");
  if (data.deliverables.length > 200 || data.deliverables.reduce((n, d) => n + (Array.isArray(d?.activities) ? d.activities.length : 0), 0) > 2000) throw new Error("El archivo excede 200 entregables o 2000 actividades.");
  return data;
}
export function buildPlan(data, project, users, mapping = {}, mode = "new", selected = {}) {
  const errors = [], warnings = [], unresolved = new Set(), rows = [];
  if (!matchesProject(data.project, project)) errors.push("El cronograma no corresponde al proyecto seleccionado. Usa su ID o su nombre exacto.");
  const available = users.filter(u => u.status === "active");
  const resolve = (value, path) => {
    if (value == null || value === "") return "";
    if (typeof value !== "string") { errors.push(`${path}: responsable invalido.`); return ""; }
    const matches = available.filter(u => [u.id, u.name, u.email].some(v => key(v) === key(value)));
    if (Object.hasOwn(mapping, value)) {
      if (mapping[value] === "") return "";
      const user = available.find(u => u.id === mapping[value]);
      if (user) return user.name;
    }
    if (matches.length === 1) return matches[0].name;
    unresolved.add(value); return "";
  };
  const validate = (item, path, activity = false) => {
    if (!plain(item)) { errors.push(`${path}: registro invalido.`); return null; }
    const title = activity ? item.text : item.title;
    if (typeof title !== "string" || !title.trim()) errors.push(`${path}: falta ${activity ? "text" : "title"}.`);
    for (const field of ["description", "notes", "id", "code", "owner", "proposedOwner"]) if (item[field] != null && typeof item[field] !== "string") errors.push(`${path}: ${field} debe ser texto.`);
    if (!dateValid(item.due)) errors.push(`${path}: due debe ser AAAA-MM-DD o null.`);
    if (!dateValid(item.originalDue) || !dateValid(item.intermediateDue)) errors.push(`${path}: fecha historica/intermedia invalida.`);
    if (item.dependsOn != null && (!Array.isArray(item.dependsOn) || item.dependsOn.some(v => typeof v !== "string"))) errors.push(`${path}: dependsOn debe ser una lista de codigos.`);
    const dependencies = Array.isArray(item.dependsOn) ? item.dependsOn : [];
    if (dependencies.length) warnings.push(`${path}: dependencias conservadas como referencia; el modelo actual no las ejecuta.`);
    const status = states[key(item.status || "planned")];
    if (!status) errors.push(`${path}: estado no permitido: ${item.status}.`);
    const priority = priorities[key(item.priority || "Media")];
    if (!priority) errors.push(`${path}: prioridad no permitida.`);
    if (activity && item.done != null && typeof item.done !== "boolean") errors.push(`${path}: done debe ser booleano.`);
    if (activity && typeof item.done === "boolean" && item.status && item.done !== (status === "done")) errors.push(`${path}: done y status son contradictorios.`);
    const owner = resolve(item.owner, path);
    const notes = [item.notes, item.proposedOwner && `Responsable propuesto: ${item.proposedOwner}`, item.owner && !owner && `Responsable de origen (sin asignar): ${item.owner}`, item.status && `Estado de origen: ${item.status}`, item.originalDue && `Fecha original: ${item.originalDue}`, item.intermediateDue && `Fecha intermedia (no cierre): ${item.intermediateDue}`, dependencies.length && `Dependencias de referencia: ${dependencies.join(", ")}`].filter(Boolean).join("\n");
    return activity ? { text: String(title || "").trim(), owner, due: item.due || "", done: item.done ?? status === "done", priority, notes } : { title: String(title || "").trim(), owner, due: item.due || "", priority, status, description: append(item.description, notes), tags: [] };
  };
  const result = structuredClone(project.deliverables || []), seen = new Set(), seenIds = new Set(), seenCodes = new Set();
  const summary = { deliverables: { created: 0, updated: 0, skipped: 0 }, activities: { created: 0, updated: 0, skipped: 0 } };
  const allowed = (path, exists) => mode === "select" ? selected[path] === true : !exists || mode === "update";
  const find = (list, source, titleField) => list.filter(v => source.id ? v.id === source.id : (source.code && v.importCode === source.code) || key(v[titleField]) === key(source[titleField]));
  data.deliverables.forEach((source, i) => {
    const path = `d${i}`, candidate = validate(source, path);
    if (!candidate) return;
    if (!Array.isArray(source.activities)) { errors.push(`${path}: activities debe ser una lista.`); return; }
    const duplicate = seen.has(key(candidate.title)); seen.add(key(candidate.title));
    for (const [value, set, label] of [[source.id, seenIds, "id"], [source.code, seenCodes, "code"]]) {
      if (value && set.has(value)) errors.push(`${path}: ${label} de entregable duplicado.`);
      if (value) set.add(value);
    }
    const matches = find(project.deliverables || [], source, "title"), existing = matches[0];
    if (duplicate || matches.length > 1) errors.push(`${path}: entregable duplicado o coincidencia ambigua.`);
    const protectedItem = existing && (existing.status === "done" || existing.activities?.length && existing.activities.every(a => a.done));
    let target = existing ? structuredClone(existing) : { ...candidate, id: source.id || `schedule-${crypto.randomUUID()}`, importCode: source.code || "", createdAt: new Date().toISOString(), activities: [] };
    const change = existing && ["title", "owner", "due", "priority", "status"].some(f => candidate[f] !== existing[f]) || existing && append(existing.description, candidate.description) !== (existing.description || "");
    const take = !duplicate && matches.length <= 1 && !protectedItem && allowed(path, !!existing);
    if (existing && take) target = { ...target, ...candidate, description: append(existing.description, candidate.description), tags: existing.tags || [] };
    rows.push({ path, kind: "deliverable", title: candidate.title, ...candidate, state: duplicate ? "Duplicado" : protectedItem ? "Protegido" : !existing ? "Nuevo" : change ? "Con cambios" : "Existente", applied: take && (!existing || change) });
    const activitySeen = new Set(), activityIds = new Set(), activityCodes = new Set();
    source.activities.forEach((activity, j) => {
      const ap = `${path}a${j}`, next = validate(activity, ap, true);
      if (!next) return;
      const repeated = activitySeen.has(key(next.text)); activitySeen.add(key(next.text));
      for (const [value, set, label] of [[activity.id, activityIds, "id"], [activity.code, activityCodes, "code"]]) {
        if (value && set.has(value)) errors.push(`${ap}: ${label} de actividad duplicado.`);
        if (value) set.add(value);
      }
      const found = find(existing?.activities || [], activity, "text"), prev = found[0];
      if (repeated || found.length > 1) errors.push(`${ap}: actividad duplicada o ambigua.`);
      const changed = prev && ["text", "owner", "due", "done", "priority"].some(f => next[f] !== (f === "priority" ? prev[f] || "Media" : prev[f])) || prev && append(prev.notes, next.notes) !== (prev.notes || "");
      const apply = !repeated && found.length <= 1 && !protectedItem && !prev?.done && (existing || take) && allowed(ap, !!prev);
      rows.push({ path: ap, kind: "activity", title: next.text, ...next, state: repeated ? "Duplicado" : prev?.done || protectedItem ? "Protegido" : !prev ? "Nuevo" : changed ? "Con cambios" : "Existente", applied: apply && (!prev || changed) });
      if (apply && prev && changed) target.activities[existing.activities.indexOf(prev)] = { ...prev, ...next, notes: append(prev.notes, next.notes) };
      if (apply && !prev) target.activities.push({ ...next, importCode: activity.code || "", ...(activity.id ? { id: activity.id } : {}) });
      summary.activities[!apply || prev && !changed ? "skipped" : prev ? "updated" : "created"]++;
    });
    if (!protectedItem && target.activities.length) {
      if (target.activities.every(a => a.done)) target.status = "done";
      else if (target.status === "done") target.status = "review";
      rows.find(r => r.path === path).status = target.status;
    }
    if (existing) result[result.findIndex(v => v.id === existing.id)] = target;
    else if (take) result.push(target);
    summary.deliverables[!take || existing && !change ? "skipped" : existing ? "updated" : "created"]++;
  });
  rows.forEach(row => { if (errors.some(error => error.startsWith(`${row.path}:`))) { row.state = "Con errores"; row.applied = false; } });
  return { deliverables: result, rows, summary, errors, warnings, unresolved: [...unresolved] };
}
