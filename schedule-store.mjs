import { buildPlan, projectOwners } from "./schedule-core.mjs?v=40";

export async function commitSchedule({ request, user, projectRef, profileRef, runTransaction, normalize, timestamp }) {
  const { project, data, mapping, mode, selected, baseline } = request;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify({ data, mapping, mode, selected })));
  const fingerprint = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
  return runTransaction(async transaction => {
    const snapshot = await transaction.get(projectRef);
    const profileSnapshot = await transaction.get(profileRef);
    const profile = profileSnapshot.data(), stored = snapshot.data();
    if (!snapshot.exists() || profile?.status !== "active" || !(profile.role === "admin" || profile.role === "leader" && String(stored.leaderEmail || "").toLowerCase() === String(user.email).toLowerCase())) throw new Error("Sin permiso para importar en este proyecto.");
    if ((stored.scheduleImports || []).some(entry => entry.fingerprint === fingerprint)) throw new Error("Esta importacion ya fue aplicada.");
    if (scheduleRevision(stored.deliverables || []) !== baseline) throw new Error("El proyecto cambio desde la vista previa. Cierra el asistente y vuelve a validar.");
    const plan = buildPlan(data, { ...stored, id: project.id }, projectOwners(normalize(stored, project.id)), mapping, mode, selected);
    if (plan.errors.length || plan.unresolved.length) throw new Error("La validacion cambio. Vuelve a revisar el cronograma.");
    const receipt = { fingerprint, at: new Date().toISOString(), user: user.email, mode, summary: plan.summary, sourceNotes: String(data.notes || ""), sourceUpdatedAt: String(data.updatedAt || "") };
    const payload = { deliverables: plan.deliverables, scheduleImports: [...(stored.scheduleImports || []), receipt].slice(-50) };
    if (new TextEncoder().encode(JSON.stringify({ ...stored, ...payload })).length > 850000) throw new Error("El proyecto se acerca al limite de documento de Firestore. Divide el cronograma.");
    transaction.update(projectRef, { ...payload, updatedAt: timestamp() });
    return { ...plan, receipt };
  });
}

const stable = value => JSON.stringify(value, (_, item) => item && typeof item === "object" && !Array.isArray(item) ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item);
export const scheduleRevision = deliverables => stable(deliverables);
export function verifyScheduleResult(stored, result) {
  if (!stored || !stored.scheduleImports?.some(entry => entry.fingerprint === result.receipt.fingerprint) || stable(stored.deliverables) !== stable(result.deliverables)) {
    throw new Error("El servidor no devolvio el resultado esperado. Revisa el proyecto antes de volver a importar.");
  }
  return stored;
}
