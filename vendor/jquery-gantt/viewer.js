/* Engine mutations stay disabled. Date gestures only propose drafts to the parent application. */
window.escapeGantt = value => String(value || "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
Date.defaultFormat = "dd/MM/yyyy";
Date.firstDayOfWeek = 1;
Date.monthNames = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
Date.monthAbbreviations = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
Date.dayNames = ["Domingo", "Lunes", "Martes", "Miercoles", "Jueves", "Viernes", "Sabado"];
Date.dayAbbreviations = ["Dom", "Lun", "Mar", "Mie", "Jue", "Vie", "Sab"];
// Preserve actual commitment dates, including weekends. This stage does not apply a working-day calendar.
isHoliday = function () { return false; };
workingDaysPerWeek = 7;
var ge;
$(async function () {
  const { criticalPathWithEngine } = await import('../../advanced-gantt-network.mjs?v=43');
  const nativeComputeCriticalPath=GanttMaster.prototype.computeCriticalPath, nativeSetLatest=Task.prototype.setLatest;
  let critical={ready:false,rows:[],reason:'Sin red'},showCritical=false;
  var origin = location.origin, signature, displayed;
  const propose = (type, task, values = {}) => { if (displayed && task.editable) parent.postMessage({ type, projectId: displayed.projectId, token: displayed.token, revision:displayed.revision, taskId: task.id, ...values }, origin); };
  var permissions = { canWrite: false, canAdd: false, canDelete: false, canAddIssue: false, canWriteOnParent: false, canInOutdent: false, canMoveUpDown: false, canSeePopEdit: false, canSeeFullEdit: false, canSeeDep: false, canSeeCriticalPath: false };
  ge = new GanttMaster();
  ge.manageSaveRequired = function () {};
  Object.assign(GanttMaster.messages, { GANTT_WEEK: "Semana", GANTT_WEEK_SHORT: "sem.", GANTT_QUARTER: "Trimestre", GANTT_QUARTER_SHORT: "trim.", GANTT_SEMESTER: "Semestre", GANTT_SEMESTER_SHORT: "semestre" });
  Object.assign(ge.permissions, permissions);
  ge.fillWithEmptyLines = false; ge.shrinkParent = false; ge.set100OnClose = false;
  ge.storeCollapsedTasks = function () {};
  ge.loadCollapsedTasks = function () { return []; };
  Ganttalendar.prototype.storeZoomLevel = function () {};
  Ganttalendar.prototype.getStoredZoomLevel = function () {};
  Ganttalendar.prototype.centerOnToday = function () { const root=this.master.tasks[0];if(root)this.goToMillis((root.start+root.end)/2); };
  Task.prototype.getAssigsString = function () { return this.assigs.map(assignment => escapeGantt(this.master.getResource(assignment.resourceId)?.name || "")).join(", "); };
  const originalRefresh = GridEditor.prototype.refreshTaskRow;
  GridEditor.prototype.refreshTaskRow = function (task) {
    originalRefresh.call(this, task);
    if (!task.summary && !task.plannedStart) task.rowElement.find('[name="start"], [name="duration"]').val("—");
    if(task.isMilestone)task.rowElement.find('[name="duration"]').val(0);
    task.rowElement.find('[name="name"]').attr("title", task.name);
    task.rowElement.find('.plan-task-edit').prop("disabled", !task.editable).off("click.plan").on("click.plan", () => propose("projects:gantt:edit", task));
  };
  function resize() {
    ge.element.height(Math.max(220, window.innerHeight - 44)); ge.resize();
    requestAnimationFrame(() => { if (ge.tasks.length) ge.gantt.centerOnToday(); });
  }
  function fitNetwork(){
    if(!ge.tasks.length)return;
    const root=ge.tasks[0],width=Math.max(80,ge.splitter.secondBox.width()-50),span=Math.max(86400000,root.end-root.start);
    ge.gantt.zoom=ge.gantt.zoomLevels.find(zoom=>ge.gantt.zoomDrawers[zoom].computedScaleX*span<=width)||ge.gantt.zoomLevels.at(-1);
    ge.gantt.gridChanged=true;ge.gantt.redraw();ge.gantt.goToMillis((root.start+root.end)/2);
  }
  ge.init($("#workSpace"));
  ge.splitter.resize(window.innerWidth >= 1000 ? 48 : 42);
  function decorateBars() {
    document.querySelectorAll("#workSpace .taskBox[taskid]").forEach(bar => {
      const task = ge.getTask(bar.getAttribute("taskid"));
      const row=critical.rows.find(row=>row.key===task?.networkKey);
      bar.classList.toggle('critical',Boolean(showCritical&&critical.ready&&row?.critical));
      if(task?.isMilestone){
        bar.classList.add('plan-milestone');bar.setAttribute('width','1');
        if(!bar.querySelector('.plan-milestone-diamond')){const diamond=document.createElementNS('http://www.w3.org/2000/svg','polygon');diamond.setAttribute('class','plan-milestone-diamond');diamond.setAttribute('points','0,2 8,10 0,18 -8,10');bar.appendChild(diamond);}
      }
      if(task?.rowElement)task.rowElement.toggleClass('critical-row',Boolean(showCritical&&critical.ready&&row?.critical));
      if (!task || !task.editable || task.summary) return;
      bar.classList.add("plan-draggable");
      if (task.plannedStart && !task.isMilestone && !bar.querySelector('.plan-resize-grip')) {
        const grip = document.createElementNS("http://www.w3.org/2000/svg", "rect");
        Object.entries({ class: "plan-resize-grip", x: "100%", y: 0, width: 7, height: "100%", transform: "translate(-7,0)", fill: "#344054" }).forEach(([name, value]) => grip.setAttribute(name, value));
        bar.appendChild(grip);
      }
    });
    document.querySelectorAll('#workSpace .linkGroup').forEach(link=>{const from=ge.getTask(link.getAttribute('from')),to=ge.getTask(link.getAttribute('to'));const a=critical.rows.find(row=>row.key===from?.networkKey),b=critical.rows.find(row=>row.key===to?.networkKey);link.classList.toggle('critical',Boolean(showCritical&&critical.ready&&a?.critical&&b?.critical&&a.earliestFinish===b.earliestStart));});
  }
  let decorating = false;
  new MutationObserver(() => { if (!decorating) { decorating = true; requestAnimationFrame(() => { decorating = false; decorateBars(); }); } }).observe(document.getElementById("workSpace"), { childList: true, subtree: true });
  ge.element.on("gantt.redrawCompleted", () => requestAnimationFrame(decorateBars));
  $("#workSpace").on("pointerdown.plan", ".taskBox", function (event) {
    const task = ge.getTask(this.getAttribute("taskid"));
    if (!task?.editable || task.summary || event.originalEvent.button !== 0) return;
    event.preventDefault(); event.stopImmediatePropagation();
    const element = this, startX = event.originalEvent.clientX, pointerId = event.originalEvent.pointerId;
    try { element.setPointerCapture(pointerId); } catch (_) {}
    const resizing = event.target.classList.contains("plan-resize-grip"), originalStyle = element.getAttribute("style"), width = element.getBoundingClientRect().width;
    let delta = 0;
    const restore = () => { if (originalStyle == null) element.removeAttribute("style"); else element.setAttribute("style", originalStyle); try { if (element.hasPointerCapture(pointerId)) element.releasePointerCapture(pointerId); } catch (_) {} window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", finish); window.removeEventListener("pointercancel", cancel); };
    const move = e => { if (e.pointerId !== pointerId) return; delta = Math.round((e.clientX - startX) / (ge.gantt.fx * 86400000)); element.style.opacity = ".6"; if (resizing) element.style.width = Math.max(5, width + delta * ge.gantt.fx * 86400000) + "px"; else element.style.transform = `translateX(${delta * ge.gantt.fx * 86400000}px)`; };
    const shift = (date, days) => { const d = new Date(date + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
    const finish = e => {
      if (e.pointerId !== pointerId) return;
      restore(); if (!delta) return;
      const due = shift(task.plannedDue, delta), plannedStart = task.plannedStart ? resizing ? task.plannedStart : shift(task.plannedStart, delta) : "";
      if (plannedStart && due < plannedStart) return;
      propose("projects:gantt:dates", task, { plannedStart, due });
    };
    const cancel = () => restore();
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", finish); window.addEventListener("pointercancel", cancel);
  });
  resize();
  $("#zoomIn").on("click", () => $("#workSpace").trigger("zoomPlus.gantt"));
  $("#zoomOut").on("click", () => $("#workSpace").trigger("zoomMinus.gantt"));
  $("#expand").on("click", () => $("#workSpace").trigger("expandAll.gantt"));
  $("#collapse").on("click", () => $("#workSpace").trigger("collapseAll.gantt"));
  $('#criticalToggle').on('click',()=>{if(!critical.ready)return;showCritical=!showCritical;$('#criticalToggle').attr('aria-pressed',String(showCritical));decorateBars();});
  $('#fitNetwork').on('click',fitNetwork);
  const fullscreenTarget = window.frameElement?.closest(".advanced-gantt-view") || document.documentElement;
  const fullscreenDocument = fullscreenTarget.ownerDocument;
  const fullscreenButton = document.getElementById("fullscreenToggle");
  function updateFullscreen() {
    const expanded = fullscreenDocument.fullscreenElement === fullscreenTarget || fullscreenTarget.classList.contains("gantt-is-expanded");
    fullscreenButton.textContent = expanded ? "\u2921" : "\u26f6";
    fullscreenButton.title = expanded ? "Salir de pantalla completa" : "Pantalla completa";
    fullscreenButton.setAttribute("aria-label", fullscreenButton.title);
    fullscreenButton.setAttribute("aria-pressed", String(expanded));
    requestAnimationFrame(resize);
  }
  fullscreenButton.addEventListener("click", async () => {
    if (fullscreenDocument.fullscreenElement === fullscreenTarget) {
      await fullscreenDocument.exitFullscreen();
    } else if (fullscreenTarget.classList.contains("gantt-is-expanded")) {
      fullscreenTarget.classList.remove("gantt-is-expanded");
    } else {
      try {
        if (!fullscreenTarget.requestFullscreen) throw Error("Fullscreen unavailable");
        await fullscreenTarget.requestFullscreen();
      } catch {
        fullscreenTarget.classList.add("gantt-is-expanded");
      }
    }
    updateFullscreen();
    fullscreenButton.focus();
  });
  fullscreenDocument.addEventListener("fullscreenchange", updateFullscreen);
  const leaveExpanded = event => {
    if (event.key === "Escape" && fullscreenTarget.classList.contains("gantt-is-expanded")) {
      fullscreenTarget.classList.remove("gantt-is-expanded");
      updateFullscreen();
      fullscreenButton.focus();
    }
  };
  document.addEventListener("keydown", leaveExpanded);
  if (fullscreenDocument !== document) fullscreenDocument.addEventListener("keydown", leaveExpanded);
  window.addEventListener("resize", resize);
  window.addEventListener("message", event => {
    if (event.source !== parent || event.origin !== origin) return;
    if (event.data?.type === "projects:gantt:resize") { resize(); return; }
    if (event.data?.type !== "projects:gantt:data") return;
    try {
      const source = event.data.payload;
      const nextSignature = JSON.stringify(source);
      if (signature === nextSignature) {parent.postMessage({type:'projects:gantt:analysis',projectId:source.projectId,token:source.token,revision:source.revision,result:critical},origin);return;}
      if (!Array.isArray(source.tasks)) throw Error("Formato de tareas invalido");
      document.getElementById("viewerProject").textContent = source.title;
      const data = structuredClone(source);
      displayed = source;
      data.tasks.forEach(task => {
        const parts = task.start.split("-").map(Number), end = task.end.split("-").map(Number);
        task.duration = Math.round((Date.UTC(...[end[0], end[1] - 1, end[2]]) - Date.UTC(...[parts[0], parts[1] - 1, parts[2]])) / 86400000) + 1;
        task.start = new Date(parts[0], parts[1] - 1, parts[2]).getTime();
        task.end = new Date(end[0], end[1] - 1, end[2], 23, 59, 59, 999).getTime();
        Object.assign(task, permissions);
        if(task.isMilestone){task.startIsMilestone=false;task.endIsMilestone=false;}
      });
      Object.assign(data, permissions);
      delete ge.gantt.zoom;
      ge.loadProject(data); ge.checkpoint(); resize();
      ge.links=(source.network?.visualEdges||[]).map(edge=>({from:ge.getTask(edge.from),to:ge.getTask(edge.to),lag:0})).filter(edge=>edge.from&&edge.to);
      ge.gantt.redrawLinks();
      critical=criticalPathWithEngine(source.network,{compute:nativeComputeCriticalPath,setLatest:nativeSetLatest});
      if(!critical.ready)showCritical=false;
      $('#criticalToggle').prop('disabled',!critical.ready).attr('aria-pressed',String(showCritical)).attr('title',critical.ready?'Resaltar ruta critica de la red':critical.reason);
      requestAnimationFrame(decorateBars);
      parent.postMessage({type:'projects:gantt:analysis',projectId:source.projectId,token:source.token,revision:source.revision,result:critical},origin);
      signature = nextSignature;
      if (ge.tasks.length) ge.gantt.element.scrollLeft(0);
      requestAnimationFrame(fitNetwork);
      parent.postMessage({ type: "projects:gantt:loaded", projectId: source.projectId }, origin);
    } catch (error) {
      document.getElementById("viewerError").hidden = false;
      document.getElementById("viewerError").textContent = "No fue posible mostrar el diagrama.";
      parent.postMessage({ type: "projects:gantt:error" }, origin);
      console.error(error);
    }
  });
  parent.postMessage({ type: "projects:gantt:ready" }, origin);
});
