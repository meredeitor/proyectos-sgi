const validDate = date => typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date)) && new Date(date).toISOString().slice(0,10) === date;
export const networkKey = ref => JSON.stringify([ref.deliverableId, ref.activityIndex ?? null]);
export function networkEntries(project) {
  return (project.deliverables || []).flatMap(item => [
    { ref: { deliverableId: item.id }, title: item.title, group: Boolean(item.activities?.length), record: item },
    ...(item.activities || []).map((value, index) => { const activity = typeof value === "string" ? { text: value } : value; return { ref: { deliverableId: item.id, activityIndex: index, ...(activity.id ? { activityId: activity.id } : {}) }, title: activity.text, parent: item.title, group: false, record: activity }; }),
  ]);
}
export function resolvePredecessor(entries, ref) {
  if (!ref || typeof ref.deliverableId !== "string") throw Error("Referencia de predecesora invalida.");
  const found = entries.filter(entry => entry.ref.deliverableId === ref.deliverableId && (ref.activityId != null ? entry.ref.activityId === ref.activityId : ref.activityIndex != null ? entry.ref.activityIndex === ref.activityIndex : entry.ref.activityIndex == null));
  if (found.length !== 1) throw Error("Predecesora inexistente o ambigua. Revisa las referencias.");
  return found[0];
}
export function normalizePredecessors(project, refs = []) {
  if (!Array.isArray(refs) || refs.length > 300) throw Error("La lista de predecesoras es invalida o demasiado grande.");
  const entries = networkEntries(project), seen = new Set();
  return refs.map(ref => {
    if (!ref || typeof ref !== 'object' || Array.isArray(ref)) throw Error('Referencia de predecesora invalida.');
    if (ref.type != null && ref.type !== "FS" || ref.lag != null && ref.lag !== 0) throw Error("Solo se admiten dependencias fin a inicio, sin desfase.");
    const entry = resolvePredecessor(entries, ref), key = networkKey(entry.ref);
    if (entry.group) throw Error("Las dependencias deben unir actividades o entregables sin actividades.");
    if (seen.has(key)) throw Error("Predecesora duplicada.");
    seen.add(key); return entry.ref;
  }).sort((a,b) => networkKey(a).localeCompare(networkKey(b)));
}
export function inspectNetwork(project) {
  const entries = networkEntries(project), errors = [], violations = [], nodes = [], edges = [];
  entries.forEach(entry => {
    const record = entry.record, key = networkKey(entry.ref);
    if (entry.group) {
      if (record.isMilestone || record.predecessors?.length) errors.push(`${entry.title}: una agrupacion no puede ser hito ni tener predecesoras.`);
      return;
    }
    const milestone = record.isMilestone === true;
    const complete = validDate(record.due) && (milestone || validDate(record.plannedStart) && record.plannedStart <= record.due);
    if (milestone && (!validDate(record.due) || record.plannedStart && record.plannedStart !== record.due)) errors.push(`${entry.title}: el hito debe tener una sola fecha.`);
    const duration = complete ? milestone ? 0 : Math.round((Date.parse(record.due)-Date.parse(record.plannedStart))/86400000)+1 : null;
    nodes.push({ key, ref: entry.ref, title: entry.title, milestone, duration, start: milestone ? record.due : record.plannedStart || "", due: record.due || "" });
    try {
      normalizePredecessors(project, record.predecessors || []).forEach(ref => {
        const from = networkKey(ref);
        if (from === key) throw Error("Una tarea no puede depender de si misma.");
        edges.push({ from, to: key });
      });
    } catch (error) { errors.push(`${entry.title}: ${error.message}`); }
  });
  const byKey = new Map(nodes.map(node => [node.key,node]));
  if (byKey.size !== nodes.length) errors.push("Hay identificadores duplicados en el proyecto.");
  const degree = new Map(nodes.map(node => [node.key,0])), successors = new Map(nodes.map(node => [node.key,[]]));
  edges.forEach(edge => {
    if (!byKey.has(edge.from) || !byKey.has(edge.to)) { errors.push("La dependencia hace referencia a una agrupacion o registro inexistente."); return; }
    degree.set(edge.to,degree.get(edge.to)+1);successors.get(edge.from).push(edge.to);
    const from = byKey.get(edge.from), to = byKey.get(edge.to);
    if (from.duration != null && to.duration != null) {
      const firstAllowed = Date.parse(from.due) + (from.milestone ? 0 : 86400000);
      if (Date.parse(to.start) < firstAllowed) violations.push(`${to.title}: inicia antes de que finalice ${from.title}.`);
    }
  });
  const queue = [...degree].filter(([,value])=>!value).map(([key])=>key); let visited=0;
  for (let i=0;i<queue.length;i++) {visited++;for(const next of successors.get(queue[i])||[]) {degree.set(next,degree.get(next)-1);if(!degree.get(next))queue.push(next);}}
  if (visited !== nodes.length) errors.push("Las dependencias forman un ciclo.");
  return { nodes, edges, errors: [...new Set(errors)], violations, incomplete: nodes.filter(node=>node.duration==null).map(node=>node.title) };
}
export function assertValidNetwork(project) {
  const result = inspectNetwork(project);
  if (result.errors.length) throw Error(result.errors.slice(0,3).join("\n"));
  return result;
}
// Reuse jQueryGantt's CPM on a flat network; zero-duration milestones are explicit nodes here.
export function criticalPathWithEngine(network, engine) {
  const reason = network.errors[0] || (network.incomplete.length ? `Falta inicio o fin en ${network.incomplete.length} registros.` : network.violations[0]) || (!network.nodes.length ? "No hay tareas para analizar." : network.nodes.length > 300 ? "La red supera 300 tareas para calculo interactivo." : "");
  if (reason) return { ready:false, reason, rows:[], duration:null };
  try {
    let traversals=0;
    const nodes=network.nodes.map((node,index)=>({ ...node, duration:node.duration, depends:network.edges.some(edge=>edge.to===node.key)?"FS":"", getRow:()=>index+1, isParent:()=>false, isDependent:()=>false, setLatest:engine.setLatest }));
    const byKey=new Map(nodes.map(node=>[node.key,node]));
    const successors=new Map(nodes.map(node=>[node.key,[]]));
    network.edges.forEach(edge=>successors.get(edge.from).push(byKey.get(edge.to)));
    nodes.forEach(node=>{node.getInferiorTasks=()=>{if(++traversals>100000)throw Error("La red es demasiado compleja para calculo interactivo.");return successors.get(node.key);};});
    const result=engine.compute.call({tasks:nodes});
    if (!result) throw Error("No se pudo calcular la ruta critica.");
    return {ready:true,reason:"",duration:Math.max(...nodes.map(node=>node.earlyFinish)),rows:nodes.map(node=>({key:node.key,title:node.title,critical:node.isCritical,slack:node.latestStart-node.earlyStart,earliestStart:node.earlyStart,earliestFinish:node.earlyFinish}))};
  } catch(error) {return {ready:false,reason:error.message,rows:[],duration:null};}
}
