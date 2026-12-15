import { buildAdvancedGantt } from "./advanced-gantt-model.mjs?v=43";
import { applyPlanChanges, planningRecords, planningState, planKey, validatePlanDates, planDuration, shiftPlanDate } from "./advanced-gantt-plan.mjs?v=43";
import { networkEntries, networkKey, normalizePredecessors, resolvePredecessor } from "./advanced-gantt-network.mjs?v=43";
const escape = value => String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
export function installAdvancedGantt(container, { canEdit = () => false, commit, onSaved = () => {} } = {}) {
  const url = new URL("./vendor/jquery-gantt/viewer.html?v=47", location.href), sessions = new Map();
  let frame, ready = false, currentProject, currentModel;
  const editor = document.createElement("dialog"), preview = document.createElement("dialog");
  editor.className = preview.className = "gantt-plan-dialog";
  editor.setAttribute("aria-label", "Editar fechas planificadas"); preview.setAttribute("aria-label", "Confirmar reprogramacion");
  document.body.append(editor, preview);
  const session = () => currentProject && sessions.get(currentProject.id);
  const status = text => { const node = container.querySelector("[role=status]"); if (node) node.textContent = text; };
  const send = () => { if (ready && frame && currentModel) frame.contentWindow.postMessage({ type: "projects:gantt:data", payload: currentModel }, url.origin); };
  const conflicting = s => s.changes.size > 0 && s.base.importBaseline !== currentProject.importBaseline;
  function setChange(ref, values) {
    const s = session();
    if (!s || s.saving || conflicting(s) || !canEdit(currentProject)) throw Error("No se puede modificar este borrador. Revisa permisos o cambios concurrentes.");
    const entry = planningRecords(s.base).find(item => planKey(item.ref) === planKey(ref));
    if (!entry || entry.locked) throw Error("Este registro no se puede reprogramar.");
    const merged = {...entry.record,...s.changes.get(planKey(ref)),...values};
    const value = {...validatePlanDates(merged),isMilestone:merged.isMilestone===true,predecessors:normalizePredecessors(s.base,merged.predecessors||[])}, before=planningState(s.base,entry.record);
    const changes=new Map(s.changes);
    if (JSON.stringify(before)===JSON.stringify(value)) changes.delete(planKey(ref));
    else changes.set(planKey(ref),{ref:entry.ref,...value});
    if(changes.size)applyPlanChanges(s.base,[...changes.values()],{assignIds:false});
    s.changes=changes;s.revision=(s.revision||0)+1;
    render(currentProject);
  }
  function draft(s) { return s.changes.size ? { ...s.base, deliverables: applyPlanChanges(s.base, [...s.changes.values()], { assignIds: false }).deliverables } : s.base; }
  function editDates(ref) {
    const s = session(); if (!s || s.saving || conflicting(s) || !canEdit(currentProject)) return;
    const working=draft(s), entries = planningRecords(working).filter(entry => !entry.locked);
    if (!entries.length) { status("No hay registros pendientes que se puedan reprogramar."); return; }
    editor.innerHTML = `<form><div class="dialog-head"><h2>Planificar tarea</h2><button type="button" data-close aria-label="Cerrar">&times;</button></div><label>Registro<select id="ganttPlanRecord">${entries.map((entry, index) => `<option value="${index}">${escape([entry.kind, entry.parent, entry.title].filter(Boolean).join(" · "))}</option>`).join("")}</select></label><div class="form-grid"><label>Inicio planificado<input type="date" id="ganttPlanStart"></label><label>Fin / fecha compromiso<input type="date" id="ganttPlanDue"></label><label>Duracion (dias calendario)<input type="number" min="1" max="36500" step="1" id="ganttPlanDuration"></label></div><p role="alert" id="ganttPlanError"></p><div class="dialog-actions"><span></span><button type="button" data-close class="ghost">Cancelar</button><button type="submit" class="primary">Aplicar al borrador</button></div></form>`;
    editor.querySelector('#ganttPlanError').insertAdjacentHTML('beforebegin',`<label class="import-confirm"><input type="checkbox" id="ganttPlanMilestone"> Hito (duracion cero)</label><fieldset id="ganttPredecessorsField"><legend>Predecesoras · fin a inicio</legend><input type="search" id="ganttDependencySearch" placeholder="Buscar actividad o entregable"><div id="ganttPredecessors" class="gantt-predecessors"></div></fieldset>`);
    const q = selector => editor.querySelector(selector), selector = q("#ganttPlanRecord"), start = q("#ganttPlanStart"), due = q("#ganttPlanDue"), duration = q("#ganttPlanDuration"), milestone=q('#ganttPlanMilestone');
    let dependencyOptions=[];
    const updateDuration=()=>{if(milestone.checked){start.value=due.value;duration.value=0;}else{const days=planDuration(start.value,due.value);duration.value=days>0?days:'';}start.disabled=milestone.checked;duration.disabled=milestone.checked;};
    const fill = () => {
      const entry=entries[Number(selector.value)], group=Boolean(entry.record.activities?.length);
      start.value=entry.record.plannedStart||'';due.value=entry.record.due||'';milestone.checked=entry.record.isMilestone===true;milestone.disabled=group;q('#ganttPredecessorsField').disabled=group;updateDuration();q('#ganttPlanError').textContent='';
      const all=networkEntries(working),selected=new Set();dependencyOptions=all.filter(candidate=>!candidate.group&&networkKey(candidate.ref)!==planKey(entry.ref));
      (Array.isArray(entry.record.predecessors)?entry.record.predecessors:[]).forEach(ref=>{try{selected.add(networkKey(resolvePredecessor(all,ref).ref));}catch{dependencyOptions.push({ref,title:'Referencia inexistente (desmarcar para quitar)'});selected.add(JSON.stringify(ref));}});
      q('#ganttPredecessors').innerHTML=dependencyOptions.map((candidate,index)=>`<label><input type="checkbox" value="${index}" ${selected.has(networkKey(candidate.ref))||selected.has(JSON.stringify(candidate.ref))?'checked':''}><span>${escape([candidate.parent,candidate.title].filter(Boolean).join(' · '))}</span></label>`).join('')||'<p>No hay otras tareas finales.</p>';
      q('#ganttDependencySearch').value='';
    };
    q('#ganttDependencySearch').oninput=event=>{const search=event.target.value.toLowerCase();q('#ganttPredecessors').querySelectorAll('label').forEach(label=>label.hidden=!label.textContent.toLowerCase().includes(search));};
    milestone.onchange=()=>{if(milestone.checked&&!due.value)due.value=start.value;updateDuration();};
    if (ref) { const index = entries.findIndex(entry => planKey(entry.ref) === planKey(ref)); if (index >= 0) selector.value = String(index); }
    selector.onchange = fill; fill();
    start.oninput = due.oninput = start.onchange = due.onchange = () => {
      if(milestone.checked){updateDuration();q('#ganttPlanError').textContent='';return;}
      const days = planDuration(start.value, due.value);
      duration.value = days > 0 ? days : "";
      q("#ganttPlanError").textContent = days != null && days < 1 ? "La fecha fin no puede ser anterior al inicio." : "";
    };
    duration.onchange = () => {
      try {
        const days = Number(duration.value);
        if (!Number.isInteger(days) || days < 1 || days > 36500) throw Error("Usa una duracion entera entre 1 y 36500 dias.");
        if (start.value) due.value = shiftPlanDate(start.value, days - 1);
        else if (due.value) start.value = shiftPlanDate(due.value, -(days - 1));
        else throw Error("Define inicio o fin antes de calcular la duracion.");
        q("#ganttPlanError").textContent = "";
      } catch (error) { q("#ganttPlanError").textContent = error.message; }
    };
    editor.querySelectorAll("[data-close]").forEach(button => { button.onclick = () => editor.close(); });
    editor.querySelector("form").onsubmit = event => {
      event.preventDefault();
      try {
        if (!milestone.checked&&duration.value && (!Number.isInteger(Number(duration.value)) || Number(duration.value) !== planDuration(start.value, due.value))) throw Error("La duracion no coincide con inicio y fin.");
        const predecessors=[...q('#ganttPredecessors').querySelectorAll('input:checked')].map(input=>dependencyOptions[Number(input.value)].ref);
        setChange(entries[Number(selector.value)].ref, { plannedStart: start.value, due: due.value,isMilestone:milestone.checked,predecessors }); editor.close();
      } catch (error) { q("#ganttPlanError").textContent = error.message; }
    };
    editor.showModal();
  }
  function showPreview() {
    const s = session(); if (!s?.changes.size || conflicting(s) || s.saving || !canEdit(currentProject)) return;
    const result = applyPlanChanges(s.base, [...s.changes.values()], { assignIds: false });
    preview.innerHTML = `<form><div class="dialog-head"><h2>Revisar reprogramacion</h2><button type="button" data-close aria-label="Cerrar">&times;</button></div><p>${escape(s.base.title)} · ${result.history.length} registros</p><div class="gantt-preview-scroll"><table class="import-table"><thead><tr><th>Registro</th><th>Inicio anterior</th><th>Inicio nuevo</th><th>Fin anterior</th><th>Fin nuevo</th><th>Dias nuevos</th></tr></thead><tbody>${result.history.map(entry => `<tr><td>${escape(entry.title)}</td><td>${escape(entry.before.plannedStart || "Por definir")}</td><td>${escape(entry.after.plannedStart || "Por definir")}</td><td>${escape(entry.before.due || "Por definir")}</td><td>${escape(entry.after.due || "Por definir")}</td><td>${entry.after.durationDays ?? "—"}</td></tr>`).join("")}</tbody></table></div><label class="import-confirm"><input type="checkbox" id="ganttPlanConfirm"> Confirmo guardar estos cambios de planificacion en el proyecto.</label><p role="alert" id="ganttSaveError"></p><div class="dialog-actions"><span></span><button type="button" class="ghost" data-close>Volver</button><button type="submit" class="primary">Confirmar y guardar</button></div></form>`;
    const buttons = preview.querySelectorAll("button, input");
    const describe=(project,refs)=>{const all=networkEntries(project);return(refs||[]).map(ref=>{try{return resolvePredecessor(all,ref).title;}catch{return 'Referencia inexistente';}}).join(', ')||'—';};
    preview.querySelector('thead tr').insertAdjacentHTML('beforeend','<th>Hito anterior / nuevo</th><th>Predecesoras anteriores</th><th>Predecesoras nuevas</th>');
    preview.querySelectorAll('tbody tr').forEach((row,index)=>{const entry=result.history[index];row.insertAdjacentHTML('beforeend',`<td>${entry.before.isMilestone?'Si':'No'} / ${entry.after.isMilestone?'Si':'No'}</td><td>${escape(describe(s.base,entry.before.predecessors))}</td><td>${escape(describe({...s.base,deliverables:result.deliverables},entry.after.predecessors))}</td>`);});
    const warnings=buildAdvancedGantt({...s.base,deliverables:result.deliverables}).network.violations;
    if(warnings.length)preview.querySelector('.gantt-preview-scroll').insertAdjacentHTML('afterend',`<ul class="gantt-network-warnings">${warnings.map(warning=>`<li>${escape(warning)}</li>`).join('')}</ul>`);
    preview.querySelector("#ganttPlanConfirm").onchange = () => { preview.querySelector("#ganttSaveError").textContent = ""; };
    preview.querySelectorAll("[data-close]").forEach(button => { button.onclick = () => { if (!s.saving) preview.close(); }; });
    preview.oncancel = event => { if (s.saving) event.preventDefault(); };
    preview.querySelector("form").onsubmit = async event => {
      event.preventDefault();
      if (s.saving || !preview.querySelector("#ganttPlanConfirm").checked) { preview.querySelector("#ganttSaveError").textContent = "Confirma los cambios antes de guardar."; return; }
      if (!canEdit(currentProject) || conflicting(s)) { preview.querySelector("#ganttSaveError").textContent = "El proyecto o tus permisos cambiaron. Vuelve a validar."; return; }
      s.saving = true; buttons.forEach(button => { button.disabled = true; }); render(currentProject);
      try {
        const saved = await commit({ projectId: s.base.id, baseline: s.base.importBaseline, changes: [...s.changes.values()] });
        if (sessions.get(saved.id) !== s) return;
        s.changes.clear(); s.base = structuredClone(saved); s.token = crypto.randomUUID(); s.saving = false;
        preview.close(); onSaved(saved); render(saved); status(`Planificacion guardada y verificada: ${result.history.length} registros.`);
      } catch (error) {
        s.saving = false;
        buttons.forEach(button => { button.disabled = false; });
        preview.querySelector("#ganttSaveError").textContent = error.message;
        if (error.committed) { s.blocked = true; preview.querySelector('button[type="submit"]').disabled = true; }
        render(currentProject);
      }
    };
    preview.showModal();
  }
  window.addEventListener("message", event => {
    if (!frame || event.source !== frame.contentWindow || event.origin !== url.origin) return;
    const message = event.data, s = session();
    if (message?.type === "projects:gantt:ready") { ready = true; send(); }
    if (message?.type === "projects:gantt:error") status("No se pudo dibujar el diagrama.");
    if(message?.type==='projects:gantt:analysis'&&s&&message.token===s.token&&message.projectId===currentProject.id&&message.revision===currentModel.revision){
      const result=message.result,node=container.querySelector('#ganttCriticalResult');
      node.innerHTML=result?.ready?`<p>Duracion minima de la red: <strong>${escape(result.duration)} dias</strong></p><div class="gantt-critical-list">${(result.rows||[]).slice(0,300).map(row=>`<div class="${row.critical?'is-critical':''}"><strong>${escape(row.title)}</strong><span>${row.critical?'Critica':'Holgura: '+escape(row.slack)+' dias'}</span></div>`).join('')}</div>`:`<p>${escape(result?.reason||'No se pudo analizar la red.')}</p>`;
    }
    if (message?.type === "projects:gantt:edit" || message?.type === "projects:gantt:dates") {
      if (!s || message.token !== s.token || message.projectId !== currentProject.id || message.revision!==currentModel.revision || s.blocked) return;
      const task = currentModel.tasks.find(entry => entry.id === message.taskId);
      if (!task?.editable) return;
      try { if (message.type === "projects:gantt:edit") editDates(task.ref); else setChange(task.ref, { plannedStart: message.plannedStart, due: message.due }); }
      catch (error) { status(error.message); send(); }
    }
  });
  function render(project) {
    currentProject = project;
    if (!project) { container.replaceChildren(); sessions.clear(); currentModel = null; frame = null; ready = false; editor.close(); preview.close(); return; }
    let s = sessions.get(project.id);
    if (!s) { s = { base: structuredClone(project), changes: new Map(), token: crypto.randomUUID(), saving: false }; sessions.set(project.id, s); }
    if (!s.changes.size) {if(s.base.importBaseline!==project.importBaseline)s.token=crypto.randomUUID();s.base = structuredClone(project);}
    const allowed = canEdit(project) && !s.saving && !conflicting(s) && !s.blocked;
    currentModel = { ...buildAdvancedGantt(draft(s), allowed), token: s.token, revision:s.revision||0 };
    if (!frame) {
      container.innerHTML = `<div class="advanced-gantt-heading"><h3>Gantt</h3><div class="gantt-draft-actions"><span class="sync-status" id="ganttDraftCount"></span><button class="ghost" id="ganttPlanOpen">Planificar tareas</button><button class="ghost" id="ganttDraftDiscard">Descartar borrador</button><button class="primary" id="ganttDraftReview">Revisar cambios</button></div></div><p role="status"></p><iframe class="advanced-gantt-frame" title="Gantt del proyecto" sandbox="allow-scripts allow-same-origin"></iframe><details class="advanced-unscheduled"><summary>Por programar <span></span></summary><div class="advanced-unscheduled-list"></div></details>`;
      frame = container.querySelector("iframe"); frame.src = url.href;
      container.querySelector('iframe').insertAdjacentHTML('afterend','<details class="gantt-critical-panel"><summary>Ruta critica de la red</summary><div id="ganttCriticalResult"></div></details>');
      container.querySelector("#ganttPlanOpen").onclick = () => editDates();
      container.querySelector("#ganttDraftReview").onclick = showPreview;
      container.querySelector("#ganttDraftDiscard").onclick = () => {
        const active = session(); if (active.saving) return;
        active.changes.clear(); active.base = structuredClone(currentProject); active.token = crypto.randomUUID(); active.blocked = false; render(currentProject);
      };
    }
    const count = s.changes.size;
    container.querySelector("#ganttDraftCount").textContent = count ? `${count} cambios sin guardar` : canEdit(project) ? "Planificacion" : "Solo consulta";
    container.querySelector("#ganttPlanOpen").hidden = !canEdit(project); container.querySelector("#ganttPlanOpen").disabled = !allowed;
    container.querySelector("#ganttDraftReview").hidden = !count; container.querySelector("#ganttDraftReview").disabled = !allowed;
    container.querySelector("#ganttDraftDiscard").hidden = !count; container.querySelector("#ganttDraftDiscard").disabled = s.saving;
    frame.hidden = !currentModel.tasks.length;
    status(s.blocked ? "Guardado aceptado; recarga para verificar antes de continuar." : conflicting(s) ? "El proyecto cambio. Descarta este borrador y vuelve a revisar las fechas." : s.saving ? "Guardando fechas..." : count ? "Borrador pendiente de confirmacion." : currentModel.tasks.length ? "" : "Este proyecto no tiene fechas compromiso definidas.");
    const details = container.querySelector(".advanced-unscheduled"); details.querySelector("summary span").textContent = `(${currentModel.unscheduled.length})`; details.open = !currentModel.tasks.length;
    details.querySelector(".advanced-unscheduled-list").innerHTML = currentModel.unscheduled.length ? currentModel.unscheduled.map(item => `<div><strong>${escape(item.title)}</strong><span>${escape([item.kind, item.parent, item.owner || "Sin responsable", item.priority].filter(Boolean).join(" · "))}</span></div>`).join("") : "<p>No hay registros pendientes de programar.</p>";
    send(); if (ready) frame.contentWindow.postMessage({ type: "projects:gantt:resize" }, url.origin);
  }
  return render;
}
