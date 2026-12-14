import { parseSchedule, buildPlan, matchesProject, bindProject } from "./schedule-core.mjs?v=40";

const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const download = (name, text) => {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json;charset=utf-8" }));
  const link = document.createElement("a"); link.href = url; link.download = name; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
};
export function installScheduleImport({ getProject, getUsers, canEdit, commit }) {
  const dialog = document.createElement("dialog");
  dialog.id = "scheduleImportDialog";
  dialog.setAttribute("aria-labelledby", "scheduleImportTitle");
  document.body.append(dialog);
  let project, data, plan, raw, busy = false, step = 1, mapping = {}, selected = {}, mode = "new";
  const q = selector => dialog.querySelector(selector);
  const close = () => { if (!busy) dialog.close(); };
  dialog.addEventListener("cancel", e => { if (busy) e.preventDefault(); });
  const summary = p => ["deliverables", "activities"].map((type, i) => `${i ? "Actividades" : "Entregables"}: ${p.summary[type].created} nuevos, ${p.summary[type].updated} actualizados, ${p.summary[type].skipped} omitidos`).join(" · ");
  const recalc = () => { plan = buildPlan(data, project, getUsers(), mapping, mode, selected); };
  function render() {
    dialog.innerHTML = `<div class="schedule-import">
      <div class="dialog-head"><h2 id="scheduleImportTitle">Importar cronograma</h2><button type="button" id="siClose" aria-label="Cerrar">&times;</button></div>
      <p>${esc(project.title)}</p>
      <ol class="import-steps">${["Origen", "Validacion", "Vista previa", "Modalidad", "Confirmacion"].map((name, i) => `<li ${step === i + 1 ? 'aria-current="step"' : ""}>${i + 1}. ${name}</li>`).join("")}</ol>
      <div id="siBody"></div><p id="siMessage" role="status"></p>
      <div class="dialog-actions"><button id="siCancel" class="ghost">Cancelar</button><button id="siBack" class="ghost" ${step === 1 ? "disabled" : ""}>Anterior</button><button id="siNext" class="primary">${step === 5 ? "Confirmar y guardar" : "Continuar"}</button></div>
    </div>`;
    q("#siClose").onclick = close; q("#siCancel").onclick = close;
    q("#siBack").onclick = () => { step--; render(); };
    const body = q("#siBody");
    if (step === 1) {
      body.innerHTML = `<label>Archivo JSON<input id="siFile" type="file" accept=".json,application/json"></label><label>Contenido JSON<textarea id="siJson" rows="12" spellcheck="false"></textarea></label><div class="import-tools"><button id="siTemplate" class="ghost">Descargar plantilla JSON</button><button id="siPrompt" class="ghost">Copiar prompt para IA</button></div>`;
      q("#siJson").value = raw || "";
      q("#siFile").onchange = async e => {
        const file = e.target.files[0]; if (!file) return;
        if (file.size > 1500000) { q("#siMessage").textContent = "El archivo supera 1.5 MB."; return; }
        try { q("#siJson").value = await file.text(); } catch { q("#siMessage").textContent = "No fue posible leer el archivo."; }
      };
      q("#siTemplate").onclick = () => download("plantilla-cronograma.json", JSON.stringify({ schemaVersion: 1, project: { id: project.id, title: project.title }, deliverables: [{ code: "E01", title: "Nombre del entregable", description: "", owner: "", due: null, priority: "Alta", status: "planned", activities: [{ text: "Nombre de la actividad", owner: "", due: null, status: "planned" }] }] }, null, 2));
      q("#siPrompt").onclick = async () => {
        try {
          const response = await fetch("./imports/prompt-cronograma.txt"); if (!response.ok) throw new Error();
          await navigator.clipboard.writeText((await response.text()) + `\nProyecto destino: ${project.title}\nID: ${project.id}\nResponsables del equipo del proyecto: ${getUsers().map(u => u.name).join(", ")}`);
          q("#siMessage").textContent = "Prompt copiado.";
        } catch { q("#siMessage").textContent = "No se pudo copiar. El prompt esta disponible en imports/prompt-cronograma.txt."; }
      };
    } else {
      recalc();
      if (step === 2) {
        body.innerHTML = `<ul class="import-errors">${plan.errors.map(e => `<li>${esc(e)}</li>`).join("")}</ul>${plan.unresolved.map((name, i) => `<label>${esc(name)}<select data-owner="${i}"><option value="?">Seleccionar responsable del equipo</option><option value="">Dejar sin asignar</option>${getUsers().map(u => `<option value="${esc(u.id)}">${esc(u.name)}</option>`).join("")}</select></label>`).join("")}<p>${plan.errors.length} errores · ${plan.unresolved.length} responsables por resolver</p><ul>${[...new Set(plan.warnings)].map(w => `<li>${esc(w)}</li>`).join("")}</ul>`;
        body.querySelectorAll("[data-owner]").forEach(select => { select.onchange = () => { if (select.value !== "?") mapping[plan.unresolved[Number(select.dataset.owner)]] = select.value; }; });
        if (!matchesProject(data.project, project)) {
          body.insertAdjacentHTML("afterbegin", `<div class="import-target"><p><strong>Proyecto del archivo:</strong> ${esc(data.project.title || "Sin nombre")} ${data.project.id ? `(${esc(data.project.id)})` : ""}</p><p><strong>Proyecto seleccionado:</strong> ${esc(project.title)} (${esc(project.id)})</p><label class="import-confirm"><input type="checkbox" id="siTargetConfirm"> Este cronograma corresponde al proyecto seleccionado.</label><button type="button" id="siBindProject" class="ghost">Vincular al proyecto seleccionado</button></div>`);
          q("#siBindProject").onclick = () => {
            if (!q("#siTargetConfirm").checked) { q("#siMessage").textContent = "Confirma que el cronograma corresponde al proyecto seleccionado."; return; }
            data = bindProject(data, project);
            raw = JSON.stringify(data, null, 2);
            render();
          };
        }
      }
      if (step === 3 || step === 4) {
        if (step === 4) {
          body.innerHTML = `<label>Modalidad<select id="siMode"><option value="new">Agregar unicamente nuevos</option><option value="update">Agregar nuevos y actualizar existentes</option><option value="select">Seleccionar cambios individualmente</option></select></label>`;
          q("#siMode").value = mode; q("#siMode").onchange = e => { mode = e.target.value; render(); };
        }
        body.insertAdjacentHTML("beforeend", `<p>${esc(summary(plan))}</p><div class="import-table-wrap"><table class="import-table"><thead><tr><th>Aplicar</th><th>Entregable / actividad</th><th>Descripcion / observaciones</th><th>Responsable</th><th>Fecha compromiso</th><th>Prioridad</th><th>Estado</th><th>Resultado</th></tr></thead><tbody>${plan.rows.map(row => `<tr data-kind="${row.kind}"><td>${step === 4 && mode === "select" ? `<input type="checkbox" data-select="${row.path}" aria-label="Aplicar ${esc(row.title)}" ${selected[row.path] ? "checked" : ""} ${["Protegido", "Duplicado", "Existente"].includes(row.state) ? "disabled" : ""}>` : row.applied ? "Si" : "No"}</td><td>${esc(row.title)}</td><td>${esc(row.description || row.notes)}</td><td>${esc(row.owner || "Sin asignar")}</td><td>${esc(row.due || "Por definir")}</td><td>${esc(row.priority || "—")}</td><td>${esc(row.status || (row.done ? "Completada" : "Pendiente"))}</td><td><span class="import-state" data-state="${esc(row.state)}">${esc(row.state)}</span></td></tr>`).join("")}</tbody></table></div>`);
        body.querySelectorAll("[data-select]").forEach(input => { input.onchange = () => { selected[input.dataset.select] = input.checked; render(); }; });
      }
      if (step === 5) body.innerHTML = `<p>${esc(summary(plan))}</p><label class="import-confirm"><input type="checkbox" id="siConfirm"> Confirmo estos cambios en ${esc(project.title)}.</label>`;
    }
    q("#siNext").onclick = async () => {
      try {
        if (step === 1) { raw = q("#siJson").value; if (raw.length > 1500000) throw new Error("El JSON supera 1.5 MB."); data = parseSchedule(raw); mapping = {}; selected = {}; mode = "new"; }
        if (step >= 2) { recalc(); if (plan.errors.length || plan.unresolved.length) throw new Error("Resuelve los errores y responsables antes de continuar."); }
        if (step < 5) { step++; render(); return; }
        if (!q("#siConfirm").checked) throw new Error("Confirma los cambios antes de guardar.");
        if (!canEdit(project)) throw new Error("Ya no tienes permiso para editar este proyecto.");
        if (!plan.rows.some(r => r.applied)) throw new Error("No hay cambios seleccionados para guardar.");
        busy = true; dialog.querySelectorAll("button, input, select").forEach(el => el.disabled = true);
        q("#siMessage").textContent = "Guardando...";
        const report = await commit({ project, data, mapping, mode, selected, baseline: project.importBaseline });
        busy = false;
        body.innerHTML = `<h3>Importacion completada</h3><p>${esc(summary(report))}</p>${report.savedProject ? `<p>Verificado en servidor: <strong>${esc(report.savedProject.title)}</strong> · ${report.savedProject.deliverables} entregables · ${report.savedProject.activities} actividades en total.</p>` : ""}`;
        q("#siNext").hidden = true; q("#siBack").hidden = true; q("#siCancel").disabled = false; q("#siCancel").textContent = "Cerrar"; q("#siClose").disabled = false;
        q("#siMessage").textContent = "Cambios guardados. Las vistas se actualizaran automaticamente.";
      } catch (error) {
        busy = false; dialog.querySelectorAll("button, input, select").forEach(el => el.disabled = false);
        q("#siMessage").textContent = error.message || "No se pudo guardar. Revisa tu conexion y permisos.";
        q("#siMessage").setAttribute("role", "alert");
        q("#siMessage").scrollIntoView({ block: "nearest" });
        if (error.committed) { q("#siNext").disabled = true; q("#siBack").disabled = true; }
      }
    };
  }
  return () => {
    project = getProject(); if (!project || !canEdit(project)) return;
    project = structuredClone(project); step = 1; raw = ""; data = null; mapping = {}; selected = {}; mode = "new"; busy = false;
    render(); dialog.showModal();
  };
}
