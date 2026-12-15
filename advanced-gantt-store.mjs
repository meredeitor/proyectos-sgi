import { applyPlanChanges } from "./advanced-gantt-plan.mjs?v=43";
import { scheduleRevision } from "./schedule-store.mjs?v=40";
export async function saveGanttPlan({ request, user, projectRef, profileRef, runTransaction, timestamp }) {
  const receiptId = crypto.randomUUID();
  return runTransaction(async transaction => {
    const snapshot = await transaction.get(projectRef), profileSnapshot = await transaction.get(profileRef);
    if (!snapshot.exists()) throw Error("El proyecto ya no existe.");
    const stored = snapshot.data(), profile = profileSnapshot.data();
    if (profile?.status !== "active" || !(profile.role === "admin" || profile.role === "leader" && String(stored.leaderEmail || stored.ownerEmail || "").trim().toLowerCase() === String(user.email).trim().toLowerCase())) throw Error("No tienes permiso para reprogramar este proyecto.");
    if (scheduleRevision(stored.deliverables || []) !== request.baseline) throw Error("El proyecto cambio desde que iniciaste el borrador. Descarta los cambios y vuelve a revisar las fechas.");
    const result = applyPlanChanges(stored, request.changes);
    const receipt = { id: receiptId, at: new Date().toISOString(), user: user.email, changes: result.history };
    const payload = { deliverables: result.deliverables, scheduleHistory: [...(stored.scheduleHistory || []), receipt].slice(-30) };
    if (new TextEncoder().encode(JSON.stringify({ ...stored, ...payload })).length > 850000) throw Error("El proyecto se acerca al limite de Firestore.");
    transaction.update(projectRef, { ...payload, updatedAt: timestamp() });
    return { ...result, receipt };
  });
}
export function verifyGanttPlan(stored, result) {
  if (!stored?.scheduleHistory?.some(receipt => receipt.id === result.receipt.id) || scheduleRevision(stored.deliverables) !== scheduleRevision(result.deliverables)) throw Error("El servidor no devolvio las fechas esperadas. Revisa el proyecto antes de repetir el guardado.");
  return stored;
}
