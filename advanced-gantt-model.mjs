import { inspectNetwork, networkKey } from "./advanced-gantt-network.mjs?v=43";
const validDate = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const taskId = value => "g" + Array.from(String(value)).map(char => char.codePointAt(0).toString(16)).join("_");
const status = { planned: "STATUS_UNDEFINED", progress: "STATUS_ACTIVE", review: "STATUS_WAITING", done: "STATUS_DONE" };
export function buildAdvancedGantt(project, canEdit = false) {
  const unscheduled = [], tasks = [], resources = [], resourceIds = new Map();
  const assignment = owner => {
    if (!owner) return [];
    if (!resourceIds.has(owner)) { const id = `r${resources.length}`; resourceIds.set(owner, id); resources.push({ id, name: owner }); }
    return [{ id: `as${resourceIds.get(owner)}`, resourceId: resourceIds.get(owner), roleId: "owner", effort: 0 }];
  };
  const make = (id, name, code, level, dates, progress, state, owner, summary, metadata = {}) => {
    const sorted = [...dates].sort();
    return { id: taskId(id), name, code, level, start: sorted[0], end: sorted.at(-1), progress, status: state, summary,
      startIsMilestone: !summary && metadata.isMilestone === true, endIsMilestone: !summary && metadata.isMilestone === true, depends: "", canWrite: false, canAdd: false, canDelete: false, canAddIssue: false, collapsed: false, assigs: assignment(owner), ...metadata };
  };
  const allDates = [];
  for (const [index, item] of (project.deliverables || []).entries()) {
    const activities = item.activities || [], dates = [];
    const locked = item.status === "done" || Boolean(activities.length && activities.every(activity => activity.done));
    const due = validDate(item.due) ? item.due : null;
    if (due) { dates.push(due); if (validDate(item.plannedStart) && item.plannedStart <= due) dates.push(item.plannedStart); }
    else unscheduled.push({ kind: "Entregable", title: item.title, parent: "", owner: item.owner || "", priority: item.priority || "Media" });
    const datedActivities = [];
    activities.forEach((activity, activityIndex) => {
      if (!validDate(activity.due)) { unscheduled.push({ kind: "Actividad", title: activity.text, parent: item.title, owner: activity.owner || "", priority: activity.priority || "Media" }); return; }
      const activityDates = [activity.due];
      if (validDate(activity.plannedStart) && activity.plannedStart <= activity.due) activityDates.push(activity.plannedStart);
      dates.push(...activityDates);
      datedActivities.push(make(`${project.id}/${item.id}/activity/${activity.id || activityIndex}`, activity.text, `${index + 1}.${activityIndex + 1}${activity.isMilestone ? " · Hito" : ""}`, 2, activityDates, activity.done ? 100 : 0, activity.done ? "STATUS_DONE" : "STATUS_UNDEFINED", activity.owner, false, { ref: { deliverableId: item.id, activityIndex, ...(activity.id ? { activityId: activity.id } : {}) }, plannedStart: activity.plannedStart || "", plannedDue: activity.due, isMilestone: activity.isMilestone === true, editable: canEdit && !locked && !activity.done }));
    });
    if (!dates.length) continue;
    allDates.push(...dates);
    const percent = activities.length ? Math.round(activities.filter(a => a.done).length / activities.length * 100) : 0;
    tasks.push(make(`${project.id}/${item.id}`, item.title, `E${index + 1}${due ? item.isMilestone ? " · Hito" : "" : " · Resumen"}`, 1, dates, percent, status[item.status] || "STATUS_UNDEFINED", item.owner, datedActivities.length > 0, { ref: { deliverableId: item.id }, plannedStart: item.plannedStart || "", plannedDue: due || "", isMilestone: item.isMilestone === true, editable: canEdit && !locked }), ...datedActivities);
  }
  if (tasks.length) {
    const activities = (project.deliverables || []).flatMap(item => item.activities || []);
    const total = (project.deliverables || []).length, done = (project.deliverables || []).filter(item => item.status === "done" || item.activities?.length && item.activities.every(a => a.done)).length;
    const progress = activities.length ? Math.round(activities.filter(a => a.done).length / activities.length * 100) : total ? Math.round(done / total * 100) : 0;
    tasks.unshift(make(`${project.id}/root`, project.title, "Proyecto", 0, allDates, progress, "STATUS_ACTIVE", "", true));
  }
  const network = inspectNetwork(project), visualIds = new Map(tasks.filter(task=>task.ref).map(task=>[networkKey(task.ref),task.id]));
  network.visualEdges = network.edges.filter(edge=>visualIds.has(edge.from)&&visualIds.has(edge.to)).map(edge=>({from:visualIds.get(edge.from),to:visualIds.get(edge.to)}));
  tasks.forEach(task=>{if(task.ref)task.networkKey=networkKey(task.ref);});
  return { projectId: project.id, title: project.title, tasks, network, unscheduled, resources, roles: [{ id: "owner", name: "Responsable" }], canWrite: false, canAdd: false, canDelete: false, canAddIssue: false, canWriteOnParent: false };
}
