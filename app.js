import { initializeApp } from "https://www.gstatic.com/firebasejs/12.15.0/firebase-app.js";
import { createUserWithEmailAndPassword, getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut, updateProfile } from "https://www.gstatic.com/firebasejs/12.15.0/firebase-auth.js";
import { addDoc, collection, deleteDoc, doc, getDoc, getDocs, getFirestore, onSnapshot, orderBy, query, serverTimestamp, setDoc, updateDoc } from "https://www.gstatic.com/firebasejs/12.15.0/firebase-firestore.js";
import { exportDetailedExcel, exportExecutivePdf } from "./reports.js?v=57";
import { deliverableProgress as activityProgress, projectProgress } from "./project-progress.mjs?v=57";
import { runTransaction, getDocFromServer } from "https://www.gstatic.com/firebasejs/12.15.0/firebase-firestore.js";
import { installScheduleImport } from "./schedule-import.js?v=40";
import { commitSchedule, verifyScheduleResult, scheduleRevision } from "./schedule-store.mjs?v=40";
import { projectOwners } from "./schedule-core.mjs?v=40";
import { installAdvancedGantt } from "./advanced-gantt.js?v=47";
import { saveGanttPlan, verifyGanttPlan } from "./advanced-gantt-store.mjs?v=43";

const firebaseConfig = {
  apiKey: "AIzaSyBeC4HJ5l8Z9EdstgguKQOWzVWkxfAncOo",
  authDomain: "proyectos-sgi.firebaseapp.com",
  projectId: "proyectos-sgi",
  storageBucket: "proyectos-sgi.firebasestorage.app",
  messagingSenderId: "860461171847",
  appId: "1:860461171847:web:273c9d4a92aa7e89a26422"
};

const firebaseApp = initializeApp(firebaseConfig);
const auth = getAuth(firebaseApp);
const db = getFirestore(firebaseApp);
const projectsRef = collection(db, "projects");
const usersRef = collection(db, "users");
const appVersion = "59";

const columns = [
  { id: "planned", title: "Planeado", hint: "Entregables definidos" },
  { id: "progress", title: "En proceso", hint: "Actividades en ejecuci\u00f3n" },
  { id: "review", title: "En revisi\u00f3n", hint: "Validaci\u00f3n o aprobaci\u00f3n" },
  { id: "done", title: "Completado", hint: "Entregable terminado" },
];

const state = {
  projects: [],
  users: [],
  currentUser: null,
  currentProfile: null,
  activeProjectId: "",
  search: "",
  filters: { status: "all", priority: "all", owner: "all", risk: "all" },
  view: "table",
  ready: false,
};

let draggedId = null;
let editingTeam = [];
let editingActivities = [];
let unsubscribeProjects = null;
const expandedDeliverables = new Set();
let editingActivity = null;

const $ = (selector) => document.querySelector(selector);
const board = $("#board");
const projectsGrid = $("#projectsGrid");
const columnTemplate = $("#columnTemplate");
const cardTemplate = $("#cardTemplate");
const statusFilter = $("#statusFilter");
const ownerFilter = $("#ownerFilter");
const appVersionBadge = $("#appVersion");
const renderAdvancedGantt = installAdvancedGantt($("#ganttView"), {
  canEdit: canImportSchedule,
  commit: commitAdvancedPlan,
  onSaved: project => {
    if (!state.currentUser) return;
    const index = state.projects.findIndex(entry => entry.id === project.id);
    if (index >= 0) state.projects[index] = project;
    state.activeProjectId = project.id;
    render();
  },
});

async function commitAdvancedPlan(request) {
  const user = state.currentUser;
  if (!user || !canImportSchedule(state.projects.find(project => project.id === request.projectId))) throw Error("No tienes permiso para guardar estas fechas.");
  setSyncStatus("Guardando fechas...", "syncing");
  try {
    const result = await saveGanttPlan({ request, user, projectRef: projectDoc(request.projectId), profileRef: userDoc(user.uid), runTransaction: callback => runTransaction(db, callback), timestamp: serverTimestamp });
    try {
      const snapshot = await getDocFromServer(projectDoc(request.projectId));
      const saved = verifyGanttPlan(snapshot.exists() ? snapshot.data() : null, result);
      setSyncStatus("Sincronizado", "online");
      return normalizeProject(saved, request.projectId);
    } catch (error) {
      const verificationError = new Error(`Firestore acepto las fechas, pero no se pudo verificar el resultado: ${error.message}. Recarga el proyecto antes de repetir el guardado.`);
      verificationError.committed = true;
      throw verificationError;
    }
  } catch (error) { setSyncStatus("Revisar guardado de fechas", "local"); throw error; }
}

const roleLabels = { admin: "Admin", leader: "Lider de Proyecto" };
const statusLabels = { pending: "Pendiente", active: "Activo", disabled: "Bloqueado" };

function setSyncStatus(text, tone = "syncing") {
  const status = $("#syncStatus");
  status.textContent = text;
  status.dataset.tone = tone;
}

function normalizeProject(project, id = project.id) {
  const deliverables = Array.isArray(project.deliverables) ? project.deliverables.map(normalizeDeliverable) : [];
  const storedTeam = normalizeTeam(project.team);
  const derivedTeam = deriveTeam(deliverables);
  return {
    id,
    title: project.title || "Proyecto sin nombre",
    client: project.client || "",
    goal: project.goal || "",
    leaderEmail: normalizeEmail(project.leaderEmail || project.ownerEmail || ""),
    team: storedTeam.length ? storedTeam : derivedTeam,
    createdAt: project.createdAt || new Date().toISOString(),
    deliverables,
    importBaseline: scheduleRevision(project.deliverables || []),
  };
}

function normalizeTeam(items) {
  if (!Array.isArray(items)) return [];
  return [...new Set(items.map((item) => String(item || "").trim()).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, "es"));
}

function deriveTeam(deliverables) {
  return normalizeTeam(deliverables.flatMap((item) => [
    item.owner,
    ...item.activities.map((activity) => activity.owner),
  ]));
}

function normalizeDeliverable(item = {}) {
  const activities = normalizeActivities(item.activities);
  let status = item.status || "planned";
  if (activities.length && activities.every((activity) => activity.done)) status = "done";
  if (status === "done" && activities.some((activity) => !activity.done)) status = "review";
  return {
    ...item,
    id: item.id || crypto.randomUUID(),
    title: item.title || "Entregable sin nombre",
    description: item.description || "",
    owner: item.owner || "",
    due: item.due || "",
    priority: ["Alta", "Media", "Baja"].includes(item.priority) ? item.priority : "Media",
    status: columns.some((column) => column.id === status) ? status : "planned",
    tags: Array.isArray(item.tags) ? item.tags : [],
    activities,
    createdAt: item.createdAt || new Date().toISOString(),
  };
}

function normalizeActivities(items) {
  if (!Array.isArray(items)) return [];
  return items
    .map((item) => {
      if (typeof item === "string") return { text: item.trim(), owner: "", due: "", done: false, priority: "Media" };
      return {
        ...item,
        text: String(item.text || "").trim(),
        owner: String(item.owner || "").trim(),
        due: item.due || "",
        done: Boolean(item.done),
        priority: ["Alta", "Media", "Baja"].includes(item.priority) ? item.priority : "Media",
      };
    })
    .filter((item) => item.text);
}

function activeProject() {
  return state.projects.find((project) => project.id === state.activeProjectId) || null;
}

function projectDoc(id) {
  return doc(db, "projects", id);
}

function userDoc(uid) {
  return doc(db, "users", uid);
}

function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase();
}

function isAdmin() {
  return state.currentProfile?.role === "admin" && state.currentProfile?.status === "active";
}

function isLeader() {
  return state.currentProfile?.role === "leader" && state.currentProfile?.status === "active";
}

function visibleProjects(projects) {
  if (isAdmin()) return projects;
  if (!isLeader()) return [];
  const email = normalizeEmail(state.currentUser?.email);
  return projects.filter((project) => normalizeEmail(project.leaderEmail) === email);
}

function setAuthMessage(selector, text, tone = "error") {
  const node = $(selector);
  if (!node) return;
  node.textContent = text;
  node.dataset.tone = tone;
}

function showAuthMode(mode) {
  $("#loginForm").hidden = mode !== "login";
  $("#registerForm").hidden = mode !== "register";
  $("#pendingAccessPanel").hidden = mode !== "pending";
  $("#authView").hidden = false;
  $("#appShell").hidden = true;
}

function showApp() {
  $("#authView").hidden = true;
  $("#appShell").hidden = false;
  $("#manageUsersButton").hidden = !isAdmin();
  $("#currentUserLabel").textContent = `${roleLabels[state.currentProfile.role] || "Usuario"} · ${state.currentUser.email}`;
}

async function ensureUserProfile(user) {
  const ref = userDoc(user.uid);
  const snapshot = await getDoc(ref);
  if (snapshot.exists()) return { id: user.uid, ...snapshot.data() };
  const profile = {
    name: user.displayName || user.email,
    email: normalizeEmail(user.email),
    role: "leader",
    status: "pending",
    createdAt: new Date().toISOString(),
    updatedAt: serverTimestamp(),
  };
  await setDoc(ref, profile);
  return { id: user.uid, ...profile };
}

async function loadUsers() {
  const snapshot = await getDocs(query(usersRef, orderBy("email", "asc")));
  state.users = snapshot.docs.map((item) => normalizeUser(item.data(), item.id));
}

function normalizeUser(user, id = user.id) {
  return {
    id,
    name: user.name || user.email || "Usuario",
    email: normalizeEmail(user.email),
    role: ["admin", "leader"].includes(user.role) ? user.role : "leader",
    status: ["pending", "active", "disabled"].includes(user.status) ? user.status : "pending",
  };
}

function activeLeaders() {
  return state.users.filter((user) => user.role === "leader" && user.status === "active");
}

async function createProject(data) {
  setSyncStatus("Guardando...", "syncing");
  const ref = await addDoc(projectsRef, { ...data, ownerEmail: normalizeEmail(state.currentUser?.email), deliverables: [], createdAt: new Date().toISOString(), updatedAt: serverTimestamp() });
  state.activeProjectId = ref.id;
  setSyncStatus("Sincronizado", "online");
}

async function updateProject(id, patch) {
  setSyncStatus("Guardando...", "syncing");
  await updateDoc(projectDoc(id), { ...patch, updatedAt: serverTimestamp() });
  setSyncStatus("Sincronizado", "online");
}

async function removeProject(id) {
  setSyncStatus("Eliminando...", "syncing");
  await deleteDoc(projectDoc(id));
  if (state.activeProjectId === id) state.activeProjectId = "";
  setSyncStatus("Sincronizado", "online");
}

async function saveActiveProject() {
  const project = activeProject();
  if (!project) return;
  await saveProjectDeliverables(project);
}

async function saveProjectDeliverables(project) {
  if (!project) return;
  setSyncStatus("Guardando...", "syncing");
  await updateDoc(projectDoc(project.id), { deliverables: project.deliverables, updatedAt: serverTimestamp() });
  setSyncStatus("Sincronizado", "online");
}

function startFirestore() {
  if (unsubscribeProjects) unsubscribeProjects();
  setSyncStatus("Conectando...", "syncing");
  const q = query(projectsRef, orderBy("createdAt", "desc"));
  unsubscribeProjects = onSnapshot(q, (snapshot) => {
    state.projects = visibleProjects(snapshot.docs.map((item) => normalizeProject(item.data(), item.id)));
    if (!state.projects.some((project) => project.id === state.activeProjectId)) {
      state.activeProjectId = state.projects[0]?.id || "";
    }
    state.ready = true;
    setSyncStatus("Sincronizado", "online");
    render();
  }, (error) => {
    console.warn("Firestore no permiti\u00f3 leer proyectos.", error);
    state.ready = false;
    state.projects = [];
    state.activeProjectId = "";
    setSyncStatus("Sin permisos", "local");
    render();
  });
}

function render() {
  renderMyWork();
  renderProjectsGrid();
  renderFilters();
  renderProjectSummary();
  renderMetrics();
  renderBoard();
  renderTable();
  updateViewMode();
  if (state.view === "gantt") renderAdvancedGantt(activeProject());
  updateCrudButtons();
}

function renderMyWork() {
  const metrics = $("#myWorkMetrics");
  const list = $("#myWorkList");
  if (!metrics || !list) return;
  const identities = [state.currentProfile?.name, state.currentProfile?.email, state.currentUser?.displayName, state.currentUser?.email]
    .map((value) => String(value || "").trim().toLowerCase()).filter(Boolean);
  const mine = (owner) => identities.includes(String(owner || "").trim().toLowerCase());
  const entries = [];
  state.projects.forEach((project) => project.deliverables.forEach((item) => {
    if (mine(item.owner) && !isDeliverableDone(item)) entries.push({ type: "Entregable", project, item, activity: null, due: item.due });
    item.activities.forEach((activity, index) => {
      if (mine(activity.owner) && !activity.done) entries.push({ type: "Actividad", project, item, activity, index, due: activity.due || item.due });
    });
  }));
  entries.sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999"));
  const overdue = entries.filter((entry) => entry.due && new Date(`${entry.due}T00:00:00`) < new Date(new Date().setHours(0, 0, 0, 0))).length;
  const soon = entries.filter((entry) => {
    if (!entry.due) return false;
    const days = daysBetween(todayIso(), entry.due);
    return days >= 0 && days <= 7;
  }).length;
  metrics.innerHTML = `
    <article><strong>${entries.length}</strong><span>Pendientes</span></article>
    <article data-tone="danger"><strong>${overdue}</strong><span>Vencidos</span></article>
    <article data-tone="soon"><strong>${soon}</strong><span>Próximos 7 días</span></article>
    <article><strong>${new Set(entries.map((entry) => entry.project.id)).size}</strong><span>Proyectos activos</span></article>`;
  $("#myWorkSummary").textContent = `${entries.length} pendientes · ${overdue} vencidos`;
  if (!entries.length) {
    list.innerHTML = '<p class="my-work-empty">No tienes pendientes asignados con el nombre de tu perfil.</p>';
    return;
  }
  list.innerHTML = entries.slice(0, 8).map((entry) => {
    const title = entry.activity?.text || entry.item.title;
    const risk = entry.due ? dueLabel(entry.due) : { state: "none", label: "Sin fecha" };
    return `<button class="my-work-item" type="button" data-project="${escapeHtml(entry.project.id)}" data-item="${escapeHtml(entry.item.id)}">
      <span class="my-work-kind" data-type="${entry.activity ? "activity" : "deliverable"}">${entry.activity ? "Actividad" : "Entregable"}</span>
      <span class="my-work-copy"><strong>${escapeHtml(title)}</strong><small>${escapeHtml(entry.project.title)} · ${escapeHtml(entry.item.title)}</small></span>
      <time data-due="${escapeHtml(risk.state)}">${escapeHtml(risk.label)}</time>
    </button>`;
  }).join("");
  list.querySelectorAll(".my-work-item").forEach((button) => button.addEventListener("click", () => {
    state.activeProjectId = button.dataset.project;
    state.view = "table";
    render();
    $("#tableView")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }));
}

function dueLabel(value) {
  const days = daysBetween(todayIso(), value);
  if (days < 0) return { state: "overdue", label: `Vencido ${formatDate(value)}` };
  if (days <= 7) return { state: "soon", label: days === 0 ? "Vence hoy" : `En ${days} días` };
  return { state: "healthy", label: formatDate(value) };
}

function renderProjectsGrid() {
  projectsGrid.innerHTML = "";
  if (!state.ready) {
    projectsGrid.innerHTML = '<option value="">Esperando proyectos...</option>';
    projectsGrid.disabled = true;
    return;
  }
  if (!state.projects.length) {
    projectsGrid.innerHTML = '<option value="">Sin proyectos</option>';
    projectsGrid.disabled = true;
    return;
  }
  projectsGrid.disabled = false;
  state.projects.forEach((project) => {
    const option = document.createElement("option");
    option.value = project.id;
    option.textContent = project.title;
    projectsGrid.appendChild(option);
  });
  projectsGrid.value = state.activeProjectId;
}

projectsGrid.addEventListener("change", () => {
  state.activeProjectId = projectsGrid.value;
  state.search = "";
  state.filters = { status: "all", priority: "all", owner: "all", risk: "all" };
  $("#searchInput").value = "";
  render();
});

function renderFilters() {
  statusFilter.innerHTML = '<option value="all">Todos</option>';
  columns.forEach((column) => {
    const option = document.createElement("option");
    option.value = column.id;
    option.textContent = column.title;
    statusFilter.appendChild(option);
  });
  statusFilter.value = state.filters.status;
  $("#priorityFilter").value = state.filters.priority;
  $("#riskFilter").value = state.filters.risk;

  const project = activeProject();
  const owners = project ? normalizeTeam(project.team) : [];
  if (project?.deliverables.some((item) => !item.owner)) owners.push("Sin responsable");
  ownerFilter.innerHTML = '<option value="all">Todos</option>';
  owners.forEach((owner) => {
    const option = document.createElement("option");
    option.value = owner;
    option.textContent = owner;
    ownerFilter.appendChild(option);
  });
  if (!owners.includes(state.filters.owner) && state.filters.owner !== "all") state.filters.owner = "all";
  ownerFilter.value = state.filters.owner;
  const activeFilters = Object.values(state.filters).filter(value => value !== "all").length;
  $("#filterCount").textContent = activeFilters ? String(activeFilters) : "";
}

function renderProjectSummary() {
  const project = activeProject();
  if (!project) {
    $("#projectMeta").textContent = state.ready ? "Crea o selecciona un proyecto para trabajar." : "Esperando permisos de Firestore.";
    $("#projectPercent").textContent = "0%";
    $("#projectProgressBar").style.width = "0%";
    return;
  }
  const stats = projectStats(project);
  $("#projectMeta").textContent = project.client || "Sin cliente o area";
  $("#projectPercent").textContent = `${stats.percent}%`;
  $("#projectProgressBar").style.width = `${stats.percent}%`;
}

function renderMetrics() {
  const project = activeProject();
  const items = project ? filteredDeliverables() : [];
  const allStats = project ? projectStats(project) : { doneActivities: 0, totalActivities: 0 };
  $("#deliverableTotal").textContent = items.length;
  $("#deliverableDone").textContent = items.filter(isDeliverableDone).length;
  $("#activityDone").textContent = `${allStats.doneActivities}/${allStats.totalActivities}`;
  $("#dueRisk").textContent = items.filter((item) => ["overdue", "soon"].includes(dueState(item).state)).length;
}

function renderBoard() {
  board.innerHTML = "";
  columns.forEach((column) => {
    const node = columnTemplate.content.firstElementChild.cloneNode(true);
    node.dataset.status = column.id;
    node.querySelector("h2").textContent = column.title;
    node.querySelector("p").textContent = column.hint;
    node.querySelector(".add-card").disabled = !activeProject();
    node.querySelector(".add-card").addEventListener("click", () => openDeliverableDialog({ status: column.id }));
    node.addEventListener("dragover", (event) => { event.preventDefault(); node.classList.add("drag-over"); });
    node.addEventListener("dragleave", () => node.classList.remove("drag-over"));
    node.addEventListener("drop", async (event) => { event.preventDefault(); await moveDeliverable(column.id); node.classList.remove("drag-over"); });
    const cards = node.querySelector(".cards");
    filteredDeliverables().filter((item) => item.status === column.id).sort(sortDeliverables).forEach((item) => cards.appendChild(renderCard(item)));
    board.appendChild(node);
  });
}

function renderCard(item) {
  const node = cardTemplate.content.firstElementChild.cloneNode(true);
  const progress = activityProgress(item);
  const risk = dueState(item);
  node.dataset.id = item.id;
  node.dataset.due = risk.state;
  node.querySelector("h3").textContent = item.title;
  node.querySelector(".description").textContent = item.description || "Sin descripci\u00f3n";
  const pr = node.querySelector(".priority");
  pr.textContent = item.priority;
  pr.dataset.priority = item.priority;
  const time = node.querySelector("time");
  time.textContent = risk.label;
  time.dataset.due = risk.state;
  node.querySelector(".activity-label").textContent = `${progress.done}/${progress.total} actividades`;
  node.querySelector(".activity-percent").textContent = `${progress.percent}%`;
  node.querySelector(".track span").style.width = `${progress.percent}%`;
  const list = node.querySelector(".activities-preview");
  item.activities.slice(0, 4).forEach((activity) => {
    const li = document.createElement("li");
    li.textContent = activity.owner ? `${activity.text} · ${activity.owner}` : activity.text;
    li.className = activity.done ? "done" : "";
    list.appendChild(li);
  });
  if (item.activities.length > 4) {
    const li = document.createElement("li");
    li.textContent = `+${item.activities.length - 4} m\u00e1s`;
    li.className = "more";
    list.appendChild(li);
  }
  const tags = node.querySelector(".tags");
  item.tags.forEach((tag) => {
    const span = document.createElement("span");
    span.textContent = tag;
    tags.appendChild(span);
  });
  node.querySelector(".owner").textContent = item.owner ? `Resp. ${item.owner}` : "Sin responsable";
  node.querySelector("button").addEventListener("click", () => openDeliverableDialog(item));
  node.addEventListener("dblclick", () => openDeliverableDialog(item));
  node.addEventListener("dragstart", () => { draggedId = item.id; node.classList.add("dragging"); });
  node.addEventListener("dragend", () => node.classList.remove("dragging"));
  return node;
}

function renderTable() {
  const table = $("#tableView");
  if (!table) return;
  const project = activeProject();
  const items = project ? filteredDeliverables() : [];
  if (!project) {
    table.innerHTML = '<p class="empty-state">Selecciona un proyecto para consultar su tabla principal.</p>';
    return;
  }
  if (!items.length) {
    table.innerHTML = '<p class="empty-state">No hay entregables que coincidan con los filtros.</p>';
    return;
  }
  table.innerHTML = groupTableItems(items).map((group) => `
    <section class="table-group" style="--group-color:${group.color}">
      <div class="table-group-title"><h3>${escapeHtml(group.label)}</h3><span>${group.items.length} ${group.items.length === 1 ? "entregable" : "entregables"}</span></div>
      <div class="work-table-wrap"><table class="work-table">
        <thead><tr><th>Entregable</th><th>Responsable</th><th>Avance</th><th>Estado</th><th>Prioridad</th><th>Vencimiento</th><th><span class="sr-only">Acciones</span></th></tr></thead>
        <tbody>${group.items.map(tableRowHtml).join("")}</tbody>
      </table></div>
    </section>`).join("");
  window.lucide.createIcons({ attrs: { "aria-hidden": "true", focusable: "false" } });
  table.querySelectorAll('[data-action="toggle-row"]').forEach((button) => button.addEventListener("click", () => {
    const details = table.querySelectorAll(`[data-details="${CSS.escape(button.dataset.id)}"]`);
    const expanded = button.getAttribute("aria-expanded") === "true";
    button.setAttribute("aria-expanded", String(!expanded));
    button.textContent = expanded ? "+" : "−";
    details.forEach(row => { row.hidden = expanded; });
    const key = `${activeProject().id}:${button.dataset.id}`;
    if (expanded) expandedDeliverables.delete(key); else expandedDeliverables.add(key);
  }));
  table.querySelectorAll('[data-action="edit-row"]').forEach((button) => button.addEventListener("click", () => {
    const item = activeProject()?.deliverables.find((entry) => entry.id === button.dataset.id);
    if (item) openDeliverableDialog(item);
  }));
  table.querySelectorAll('[data-action="inline-edit"]').forEach((control) => control.addEventListener("change", async () => {
    const project = activeProject();
    const item = project?.deliverables.find((entry) => entry.id === control.dataset.id);
    if (!item) return;
    control.disabled = true;
    item[control.dataset.field] = control.value;
    Object.assign(item, normalizeDeliverable(item));
    try {
      await saveProjectDeliverables(project);
      render();
    } catch (error) {
      console.warn("No se pudo guardar la edición directa.", error);
      setSyncStatus("Error al guardar", "local");
      control.disabled = false;
    }
  }));
  table.querySelectorAll('[data-action="edit-activity"]').forEach(button => button.addEventListener("click", () => {
    const project = activeProject();
    const item = project?.deliverables.find(entry => entry.id === button.dataset.id);
    const index = Number(button.dataset.index), activity = item?.activities[index];
    if (!activity || !canImportSchedule(project)) return;
    openActivityEditor(activity, { projectId: project.id, itemId: item.id, index, original: JSON.stringify(activity) });
  }));
  table.querySelectorAll('[data-action="activity-inline"]').forEach(control => control.addEventListener("change", async () => {
    control.disabled = true;
    const field = control.dataset.field;
    try {
      await saveActivityPatch(activeProject().id, control.dataset.id, Number(control.dataset.index), { [field]: field === "done" ? control.value === "done" : control.value });
    } catch (error) { setSyncStatus("Error al guardar actividad", "local"); alert(error.message); render(); }
  }));
}

async function saveActivityPatch(projectId, itemId, index, patch, original) {
  const project = state.projects.find(entry => entry.id === projectId);
  if (!canImportSchedule(project)) throw new Error("No tienes permiso para editar esta actividad.");
  const next = structuredClone(project), item = next.deliverables.find(entry => entry.id === itemId);
  if (!item?.activities[index]) throw new Error("La actividad ya no existe. Recarga el proyecto.");
  if (original && JSON.stringify(item.activities[index]) !== original) throw new Error("La actividad cambio mientras la editabas. Cierra y vuelve a abrir la edicion.");
  item.activities[index] = { ...item.activities[index], ...patch };
  Object.assign(item, normalizeDeliverable(item));
  await saveProjectDeliverables(next);
  next.importBaseline = scheduleRevision(next.deliverables);
  state.projects[state.projects.findIndex(entry => entry.id === projectId)] = next;
  render();
}

function tableRowHtml(item) {
  const progress = activityProgress(item);
  const status = columns.find((column) => column.id === item.status) || columns[0];
  const risk = dueState(item);
  const project = activeProject();
  const owners = normalizeTeam([...(project?.team || []), item.owner]);
  const ownerOptions = ['<option value="">Sin responsable</option>', ...owners.map((owner) => `<option value="${escapeHtml(owner)}" ${owner === item.owner ? "selected" : ""}>${escapeHtml(owner)}</option>`)].join("");
  const statusOptions = columns.map((column) => `<option value="${column.id}" ${column.id === item.status ? "selected" : ""}>${escapeHtml(column.title)}</option>`).join("");
  const priorityOptions = ["Alta", "Media", "Baja"].map((priority) => `<option value="${priority}" ${priority === item.priority ? "selected" : ""}>${priority}</option>`).join("");
  const expanded = expandedDeliverables.has(`${project.id}:${item.id}`);
  const activities = item.activities.map((activity, index) => {
    const options = normalizeTeam([...(project.team || []), activity.owner]);
    const attrs = `data-action="activity-inline" data-id="${escapeHtml(item.id)}" data-index="${index}"`;
    return `<tr class="activity-table-row" data-details="${escapeHtml(item.id)}" ${expanded ? "" : "hidden"}>
      <td><div class="activity-title-cell"><span class="activity-branch" aria-hidden="true">↳</span><span><strong>${escapeHtml(activity.text)}</strong>${activity.notes ? `<small title="${escapeHtml(activity.notes)}">${escapeHtml(activity.notes)}</small>` : ""}</span></div></td>
      <td><div class="inline-owner"><span class="owner-avatar">${escapeHtml(initials(activity.owner))}</span><select class="inline-control" ${attrs} data-field="owner" aria-label="Responsable de actividad ${escapeHtml(activity.text)}"><option value="">Sin responsable</option>${options.map(owner => `<option value="${escapeHtml(owner)}" ${activity.owner === owner ? "selected" : ""}>${escapeHtml(owner)}</option>`).join("")}</select></div></td>
      <td><div class="table-progress"><div class="track"><span style="width:${activity.done ? 100 : 0}%"></span></div><strong>${activity.done ? 100 : 0}%</strong></div></td>
      <td class="status-cell" data-status="${activity.done ? "done" : "planned"}"><select class="inline-control inline-status" ${attrs} data-field="done" aria-label="Estado de actividad ${escapeHtml(activity.text)}"><option value="pending" ${activity.done ? "" : "selected"}>Pendiente</option><option value="done" ${activity.done ? "selected" : ""}>Completada</option></select></td>
      <td><select class="inline-control inline-priority" data-priority="${escapeHtml(activity.priority)}" ${attrs} data-field="priority" aria-label="Prioridad de actividad ${escapeHtml(activity.text)}">${["Alta", "Media", "Baja"].map(priority => `<option value="${priority}" ${priority === activity.priority ? "selected" : ""}>${priority}</option>`).join("")}</select></td>
      <td><div class="inline-date"><input class="inline-control" type="date" value="${escapeHtml(activity.due || "")}" ${attrs} data-field="due" aria-label="Fecha de actividad ${escapeHtml(activity.text)}"></div></td>
      <td><button class="row-edit" type="button" data-action="edit-activity" data-id="${escapeHtml(item.id)}" data-index="${index}" data-tooltip="Editar actividad" aria-label="Editar actividad ${escapeHtml(activity.text)}"><i data-lucide="pencil" aria-hidden="true"></i></button></td>
    </tr>`;
  }).join("");
  return `
    <tr class="deliverable-row" data-status="${escapeHtml(item.status)}">
      <td><div class="deliverable-cell"><button class="row-toggle" type="button" data-action="toggle-row" data-id="${escapeHtml(item.id)}" aria-expanded="${expanded}" ${item.activities.length ? "" : "disabled"}>${expanded ? "−" : "+"}</button><span><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.description || item.tags.join(" · ") || "Sin descripción")}</small></span></div></td>
      <td><div class="inline-owner"><span class="owner-avatar">${escapeHtml(initials(item.owner))}</span><select class="inline-control" data-action="inline-edit" data-field="owner" data-id="${escapeHtml(item.id)}" aria-label="Responsable de ${escapeHtml(item.title)}">${ownerOptions}</select></div></td>
      <td><div class="table-progress"><div class="track"><span style="width:${progress.percent}%"></span></div><strong>${progress.percent}%</strong></div></td>
      <td class="status-cell" data-status="${escapeHtml(item.status)}"><select class="inline-control inline-status" data-action="inline-edit" data-field="status" data-id="${escapeHtml(item.id)}" aria-label="Estado de ${escapeHtml(item.title)}">${statusOptions}</select></td>
      <td><select class="inline-control inline-priority" data-priority="${escapeHtml(item.priority)}" data-action="inline-edit" data-field="priority" data-id="${escapeHtml(item.id)}" aria-label="Prioridad de ${escapeHtml(item.title)}">${priorityOptions}</select></td>
      <td><div class="inline-date"><input class="inline-control" type="date" value="${escapeHtml(item.due)}" data-action="inline-edit" data-field="due" data-id="${escapeHtml(item.id)}" aria-label="Vencimiento de ${escapeHtml(item.title)}"><small data-due="${escapeHtml(risk.state)}">${escapeHtml(risk.label)}</small></div></td>
      <td><button class="row-edit" type="button" data-action="edit-row" data-id="${escapeHtml(item.id)}" data-tooltip="Editar entregable" aria-label="Editar ${escapeHtml(item.title)}"><i data-lucide="pencil" aria-hidden="true"></i></button></td>
    </tr>
    ${activities}`;
}

function groupTableItems(items) {
  const now = new Date();
  const month = now.getMonth();
  const year = now.getFullYear();
  const definitions = [
    { id: "overdue", label: "Vencidos", color: "#e5484d" },
    { id: "current", label: "Este mes", color: "#4f8df7" },
    { id: "next", label: "Próximo mes", color: "#8b5cf6" },
    { id: "later", label: "Próximamente", color: "#13a880" },
    { id: "none", label: "Sin fecha", color: "#98a2b3" },
  ];
  const buckets = Object.fromEntries(definitions.map((definition) => [definition.id, []]));
  items.slice().sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999")).forEach((item) => {
    if (!item.due) return buckets.none.push(item);
    const date = new Date(`${item.due}T00:00:00`);
    const today = new Date(year, month, now.getDate());
    if (!isDeliverableDone(item) && date < today) return buckets.overdue.push(item);
    if (date.getFullYear() === year && date.getMonth() === month) return buckets.current.push(item);
    const next = new Date(year, month + 1, 1);
    if (date.getFullYear() === next.getFullYear() && date.getMonth() === next.getMonth()) return buckets.next.push(item);
    buckets.later.push(item);
  });
  return definitions.filter((definition) => buckets[definition.id].length).map((definition) => ({ ...definition, items: buckets[definition.id] }));
}

function initials(value) {
  return String(value || "?").trim().split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]).join("").toUpperCase();
}


function updateViewMode() {
  $("#tableView").hidden = state.view !== "table";
  $("#board").hidden = state.view !== "kanban";
  $("#ganttView").hidden = state.view !== "gantt";
  $("#tableViewButton").classList.toggle("is-active", state.view === "table");
  $("#kanbanViewButton").classList.toggle("is-active", state.view === "kanban");
  $("#ganttViewButton").classList.toggle("is-active", state.view === "gantt");
  [["table", "tableViewButton"], ["gantt", "ganttViewButton"], ["kanban", "kanbanViewButton"]].forEach(([view, id]) => {
    $(`#${id}`).setAttribute("aria-pressed", String(state.view === view));
  });
}

function setViewMode(view) {
  state.view = view;
  updateViewMode();
  if (view === "gantt") renderAdvancedGantt(activeProject());
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function daysBetween(start, end) {
  const a = new Date(`${start}T00:00:00`);
  const b = new Date(`${end}T00:00:00`);
  return Math.round((b - a) / 86400000);
}

function filteredDeliverables() {
  const project = activeProject();
  if (!project) return [];
  return project.deliverables.filter((item) => {
    const text = [item.title, item.description, item.owner, item.priority, item.tags.join(" "), item.activities.map((a) => `${a.text} ${a.owner || ""} ${a.due || ""}`).join(" ")].join(" ").toLowerCase();
    return (!state.search || text.includes(state.search)) &&
      (state.filters.status === "all" || item.status === state.filters.status) &&
      (state.filters.priority === "all" || item.priority === state.filters.priority) &&
      (state.filters.owner === "all" || (item.owner || "Sin responsable") === state.filters.owner) &&
      (state.filters.risk === "all" || dueState(item).state === state.filters.risk);
  });
}

function updateCrudButtons() {
  const hasProject = Boolean(activeProject());
  $("#editProjectButton").disabled = !hasProject;
  $("#deleteProjectButton").disabled = !hasProject || !isAdmin();
  $("#newDeliverableButton").disabled = !hasProject;
  $("#importScheduleButton").disabled = !hasProject || !canImportSchedule(activeProject());
  $("#pdfReportButton").disabled = !hasProject;
  $("#excelReportButton").disabled = !hasProject;
}

function projectStats(project) {
  const totalDeliverables = project.deliverables.length;
  const doneDeliverables = project.deliverables.filter(isDeliverableDone).length;
  const activities = project.deliverables.flatMap((item) => item.activities);
  const totalActivities = activities.length;
  const doneActivities = activities.filter((activity) => activity.done).length;
  const percent = projectProgress(project.deliverables);
  return { totalDeliverables, doneDeliverables, totalActivities, doneActivities, percent };
}
function isDeliverableDone(item) { return item.status === "done" || (item.activities.length > 0 && item.activities.every((activity) => activity.done)); }
function sortDeliverables(a, b) { return ({ Alta: 0, Media: 1, Baja: 2 }[a.priority] ?? 1) - ({ Alta: 0, Media: 1, Baja: 2 }[b.priority] ?? 1) || (a.due || "9999").localeCompare(b.due || "9999"); }
function dueState(item) {
  if (!item.due) return { state: "none", label: "Sin fecha" };
  if (isDeliverableDone(item)) return { state: "done", label: formatDate(item.due) };
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const due = new Date(`${item.due}T00:00:00`);
  const days = Math.round((due - today) / 86400000);
  if (days < 0) return { state: "overdue", label: `Vencido ${formatDate(item.due)}` };
  if (days <= 7) return { state: "soon", label: days === 0 ? "Vence hoy" : `Vence en ${days} d` };
  return { state: "healthy", label: formatDate(item.due) };
}
function formatDate(value) { return new Date(`${value}T00:00:00`).toLocaleDateString("es-MX", { day: "2-digit", month: "short" }); }
function escapeHtml(value) { return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;"); }

function openProjectDialog(project = null) {
  $("#projectForm").reset();
  $("#projectDialogTitle").textContent = project ? "Editar proyecto" : "Nuevo proyecto";
  $("#projectIdInput").value = project?.id || "";
  $("#projectTitleInput").value = project?.title || "";
  $("#projectClientInput").value = project?.client || "";
  renderLeaderOptions(project?.leaderEmail || normalizeEmail(state.currentUser?.email));
  $("#projectGoalInput").value = project?.goal || "";
  editingTeam = normalizeTeam(project?.team || []);
  clearTeamInput();
  renderTeamEditor();
  $("#projectDialog").showModal();
  $("#projectTitleInput").focus();
}

function renderLeaderOptions(value = "") {
  const select = $("#projectLeaderInput");
  const field = $("#projectLeaderField");
  select.innerHTML = "";
  if (isAdmin()) {
    const leaders = activeLeaders();
    if (!leaders.some((user) => user.email === value) && value) {
      leaders.push({ email: value, name: value });
    }
    leaders.forEach((user) => {
      const option = document.createElement("option");
      option.value = user.email;
      option.textContent = user.name ? `${user.name} (${user.email})` : user.email;
      select.appendChild(option);
    });
    select.disabled = false;
    field.hidden = false;
    select.value = value || leaders[0]?.email || "";
    return;
  }
  const email = normalizeEmail(state.currentUser?.email);
  const option = document.createElement("option");
  option.value = email;
  option.textContent = email;
  select.appendChild(option);
  select.value = email;
  select.disabled = true;
  field.hidden = false;
}

function openActivityEditor(activity, context) {
  editingActivity = context;
  $("#activityEditText").value = activity.text;
  renderTeamOptions($("#activityEditOwner"), activity.owner);
  $("#activityEditDue").value = activity.due || "";
  $("#activityEditStatus").value = activity.done ? "done" : "pending";
  $("#activityEditPriority").value = activity.priority || "Media";
  $("#activityEditNotes").value = activity.notes || "";
  $("#activityEditMessage").textContent = "";
  $("#activityEditDialog").showModal();
  $("#activityEditText").focus();
}

function openDeliverableDialog(item = {}) {
  const normalized = normalizeDeliverable(item);
  $("#deliverableForm").reset();
  $("#deliverableDialogTitle").textContent = item.id ? "Editar entregable" : "Nuevo entregable";
  $("#deliverableId").value = item.id || "";
  $("#deliverableTitleInput").value = item.title || "";
  $("#deliverableDescriptionInput").value = item.description || "";
  renderTeamOptions($("#deliverableOwnerInput"), item.owner || "");
  $("#deliverableDueInput").value = item.due || "";
  $("#deliverablePriorityInput").value = item.priority || "Media";
  $("#deliverableStatusInput").value = item.status || "planned";
  $("#deliverableTagsInput").value = (item.tags || []).join(", ");
  editingActivities = normalized.activities.map((activity) => ({ ...activity }));
  clearActivityInputs();
  renderActivitiesEditor();
  $("#deleteDeliverableButton").hidden = !item.id;
  $("#deliverableDialog").showModal();
  $("#deliverableTitleInput").focus();
}

function clearTeamInput() {
  $("#teamMemberInput").value = "";
}

function renderTeamEditor() {
  const list = $("#teamList");
  list.innerHTML = "";
  if (!editingTeam.length) {
    list.innerHTML = '<p class="team-empty">Sin integrantes capturados</p>';
    return;
  }
  editingTeam.forEach((member, index) => {
    const row = document.createElement("article");
    row.className = "team-row";
    row.innerHTML = `
      <strong>${escapeHtml(member)}</strong>
      <button type="button" class="team-remove" data-action="remove-member" data-index="${index}">Eliminar</button>
    `;
    list.appendChild(row);
  });
}

function addTeamMemberFromInput() {
  const member = $("#teamMemberInput").value.trim();
  if (!member) return;
  editingTeam = normalizeTeam([...editingTeam, member]);
  clearTeamInput();
  renderTeamEditor();
}

function renderTeamOptions(select, value = "") {
  const project = activeProject();
  const options = normalizeTeam([...(project?.team || []), value]);
  select.innerHTML = '<option value="">Sin responsable</option>';
  options.forEach((member) => {
    const option = document.createElement("option");
    option.value = member;
    option.textContent = member;
    select.appendChild(option);
  });
  select.value = options.includes(value) ? value : "";
}

function clearActivityInputs() {
  $("#activityTextInput").value = "";
  renderTeamOptions($("#activityOwnerInput"), "");
  $("#activityDueInput").value = "";
  $("#activityPriorityInput").value = "Media";
}

function renderActivitiesEditor() {
  hideRibbonTooltip();
  const list = $("#activitiesList");
  list.innerHTML = "";
  if (!editingActivities.length) {
    list.innerHTML = '<p class="activity-empty">Sin actividades capturadas</p>';
    return;
  }
  editingActivities.forEach((activity, index) => {
    const row = document.createElement("article");
    row.className = "activity-row";
    row.innerHTML = `
      <label class="activity-check"><input type="checkbox" ${activity.done ? "checked" : ""} data-action="toggle" data-index="${index}" /><span></span></label>
      <div class="activity-copy"><strong>${escapeHtml(activity.text)}</strong><p>${escapeHtml(activity.owner || "Sin responsable")}${activity.due ? ` · ${escapeHtml(formatDate(activity.due))}` : ""}</p></div>
      <div class="activity-row-actions">
        <button type="button" class="activity-edit" aria-label="Editar actividad" data-tooltip="Editar actividad" data-action="edit" data-index="${index}"><i data-lucide="pencil" aria-hidden="true"></i></button>
        <button type="button" class="activity-remove" aria-label="Eliminar actividad" data-tooltip="Eliminar actividad" data-action="remove" data-index="${index}"><i data-lucide="trash-2" aria-hidden="true"></i></button>
      </div>
    `;
    list.appendChild(row);
  });
  window.lucide.createIcons({ attrs: { "aria-hidden": "true", focusable: "false" } });
}

function renderUsersEditor() {
  const list = $("#usersList");
  list.innerHTML = "";
  if (!state.users.length) {
    list.innerHTML = '<p class="empty-state">No hay usuarios registrados.</p>';
    return;
  }
  state.users.forEach((user) => {
    const row = document.createElement("article");
    row.className = "user-row";
    row.dataset.id = user.id;
    row.innerHTML = `
      <div><strong>${escapeHtml(user.name)}</strong><p>${escapeHtml(user.email)}</p></div>
      <label>Rol<select data-field="role"><option value="admin">Admin</option><option value="leader">Líder de Proyecto</option></select></label>
      <label>Status<select data-field="status"><option value="pending">Pendiente</option><option value="active">Activo</option><option value="disabled">Bloqueado</option></select></label>
      <span class="status-pill" data-status="${escapeHtml(user.status)}">${escapeHtml(statusLabels[user.status] || user.status)}</span>
    `;
    row.querySelector('[data-field="role"]').value = user.role;
    row.querySelector('[data-field="status"]').value = user.status;
    list.appendChild(row);
  });
}

async function openUsersDialog() {
  if (!isAdmin()) return;
  await loadUsers();
  renderUsersEditor();
  $("#usersDialog").showModal();
}

function addActivityFromInputs() {
  const text = $("#activityTextInput").value.trim();
  if (!text) return;
  editingActivities.push({
    text,
    owner: $("#activityOwnerInput").value,
    due: $("#activityDueInput").value,
    priority: $("#activityPriorityInput").value,
    done: false,
  });
  clearActivityInputs();
  renderActivitiesEditor();
}
async function moveDeliverable(status) {
  const project = activeProject();
  if (!project) return;
  const item = project.deliverables.find((d) => d.id === draggedId);
  if (!item) return;
  item.status = status;
  await saveActiveProject();
  render();
}

columns.forEach((column) => {
  const option = document.createElement("option");
  option.value = column.id;
  option.textContent = column.title;
  $("#deliverableStatusInput").appendChild(option);
});

$("#newProjectButton").addEventListener("click", () => openProjectDialog());
$("#tableViewButton").addEventListener("click", () => setViewMode("table"));
$("#kanbanViewButton").addEventListener("click", () => setViewMode("kanban"));
$("#ganttViewButton").addEventListener("click", () => setViewMode("gantt"));
$("#editProjectButton").addEventListener("click", () => openProjectDialog(activeProject()));
$("#deleteProjectButton").addEventListener("click", async () => {
  const project = activeProject();
  if (!project || !isAdmin()) return;
  if (!confirm(`Eliminar el proyecto "${project.title}"? Esta acci\u00f3n no se puede deshacer.`)) return;
  await removeProject(project.id);
});
$("#closeProjectDialog").addEventListener("click", () => $("#projectDialog").close());
$("#cancelProjectButton").addEventListener("click", () => $("#projectDialog").close());
$("#addTeamMemberButton").addEventListener("click", addTeamMemberFromInput);
$("#teamMemberInput").addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); addTeamMemberFromInput(); } });
$("#teamList").addEventListener("click", (event) => {
  if (event.target.dataset.action !== "remove-member") return;
  editingTeam.splice(Number(event.target.dataset.index), 1);
  renderTeamEditor();
});
function canImportSchedule(project) {
  return Boolean(project && state.currentUser && (isAdmin() || isLeader() && normalizeEmail(project.leaderEmail) === normalizeEmail(state.currentUser.email)));
}

const openScheduleImport = installScheduleImport({
  getProject: activeProject,
  getUsers: () => projectOwners(activeProject() || {}),
  canEdit: canImportSchedule,
  commit: async (request) => {
    setSyncStatus("Importando...", "syncing");
    try {
      const result = await commitSchedule({
        request, user: state.currentUser,
        projectRef: projectDoc(request.project.id), profileRef: userDoc(state.currentUser.uid),
        runTransaction: callback => runTransaction(db, callback),
        normalize: normalizeProject, timestamp: serverTimestamp,
      });
      let saved;
      try {
        const snapshot = await getDocFromServer(projectDoc(request.project.id));
        saved = verifyScheduleResult(snapshot.exists() ? snapshot.data() : null, result);
      } catch (error) {
        const verificationError = new Error(`Firestore acepto el guardado, pero no se pudo verificar la lectura: ${error.message}. Cierra el asistente y recarga el proyecto antes de repetir la importacion.`);
        verificationError.committed = true;
        throw verificationError;
      }
      const refreshed = normalizeProject(saved, request.project.id);
      const index = state.projects.findIndex(project => project.id === refreshed.id);
      if (index >= 0) state.projects[index] = refreshed;
      else state.projects.push(refreshed);
      state.activeProjectId = refreshed.id;
      state.search = "";
      state.filters = { status: "all", priority: "all", owner: "all", risk: "all" };
      state.view = "table";
      $("#searchInput").value = "";
      render();
      setSyncStatus("Sincronizado", "online");
      return { ...result, savedProject: { title: refreshed.title, deliverables: refreshed.deliverables.length, activities: refreshed.deliverables.reduce((total, item) => total + item.activities.length, 0) } };
    } catch (error) { setSyncStatus("No se importo", "local"); throw error; }
  },
});
$("#importScheduleButton").addEventListener("click", openScheduleImport);
$("#newDeliverableButton").addEventListener("click", () => openDeliverableDialog());
$("#pdfReportButton").addEventListener("click", () => exportExecutivePdf(activeProject(), columns));
$("#excelReportButton").addEventListener("click", () => exportDetailedExcel(activeProject(), columns));
$("#closeDeliverableDialog").addEventListener("click", () => $("#deliverableDialog").close());
$("#cancelDeliverableButton").addEventListener("click", () => $("#deliverableDialog").close());
$("#addActivityButton").addEventListener("click", addActivityFromInputs);
$("#activityTextInput").addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); addActivityFromInputs(); } });
$("#activitiesList").addEventListener("change", (event) => { if (event.target.dataset.action !== "toggle") return; editingActivities[Number(event.target.dataset.index)].done = event.target.checked; renderActivitiesEditor(); });
$("#activitiesList").addEventListener("click", event => {
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  const index = Number(button.dataset.index), activity = editingActivities[index];
  if (!activity) return;
  if (button.dataset.action === "edit") {
    openActivityEditor(activity, { draft: true, index, original: JSON.stringify(activity) });
  } else if (button.dataset.action === "remove") {
    editingActivities.splice(index, 1);
    renderActivitiesEditor();
  }
});
$("#searchInput").addEventListener("input", (e) => { state.search = e.target.value.trim().toLowerCase(); render(); });
["status", "priority", "owner", "risk"].forEach((name) => $(`#${name}Filter`).addEventListener("change", (e) => { state.filters[name] = e.target.value; render(); }));
const desktopFilters = window.matchMedia("(min-width: 761px)");
window.lucide.createIcons({ attrs: { "aria-hidden": "true", focusable: "false" } });
const ribbon = $(".workspace-ribbon");
const ribbonTooltip = document.createElement("div");
ribbonTooltip.id = "ribbonTooltip";
ribbonTooltip.className = "ribbon-tooltip";
ribbonTooltip.setAttribute("role", "tooltip");
ribbonTooltip.hidden = true;
document.body.append(ribbonTooltip);
let tooltipControl;
ribbon.querySelectorAll("button, summary").forEach(control => {
  control.dataset.tooltip = control.title || control.getAttribute("aria-label");
  control.removeAttribute("title");
});
function hideRibbonTooltip() {
  ribbonTooltip.hidden = true;
  tooltipControl?.removeAttribute("aria-describedby");
  tooltipControl = null;
}
function showRibbonTooltip(control) {
  if (!control?.dataset.tooltip) return;
  hideRibbonTooltip();
  tooltipControl = control;
  const tooltipParent = control.closest("dialog") || document.body;
  if (ribbonTooltip.parentElement !== tooltipParent) tooltipParent.append(ribbonTooltip);
  ribbonTooltip.textContent = control.dataset.tooltip;
  ribbonTooltip.hidden = false;
  control.setAttribute("aria-describedby", ribbonTooltip.id);
  const anchor = control.getBoundingClientRect(), tip = ribbonTooltip.getBoundingClientRect();
  ribbonTooltip.style.left = `${Math.max(8, Math.min(anchor.left + (anchor.width - tip.width) / 2, innerWidth - tip.width - 8))}px`;
  ribbonTooltip.style.top = `${anchor.bottom + tip.height + 12 > innerHeight ? Math.max(8, anchor.top - tip.height - 8) : anchor.bottom + 8}px`;
}
[ribbon, $("#activitiesList"), $("#tableView"), $("#signOutButton")].forEach(surface => {
  surface.addEventListener("pointerover", event => showRibbonTooltip(event.target.closest("button, summary")));
  surface.addEventListener("focusin", event => showRibbonTooltip(event.target.closest("button, summary")));
  surface.addEventListener("pointerout", event => {
    if (tooltipControl && !tooltipControl.contains(event.relatedTarget)) hideRibbonTooltip();
  });
  surface.addEventListener("focusout", hideRibbonTooltip);
  surface.addEventListener("pointerdown", hideRibbonTooltip);
});
window.addEventListener("resize", hideRibbonTooltip);
window.addEventListener("scroll", hideRibbonTooltip, true);
const syncFilterLayout = () => { $("#filtersPanel").open = desktopFilters.matches; };
desktopFilters.addEventListener("change", syncFilterLayout);
syncFilterLayout();
document.addEventListener("click", event => {
  if (!desktopFilters.matches && !$("#filtersPanel").contains(event.target)) $("#filtersPanel").open = false;
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape") hideRibbonTooltip();
  if (event.key === "Escape" && !desktopFilters.matches && $("#filtersPanel").open) {
    $("#filtersPanel").open = false;
    $("#filtersPanel summary").focus();
  }
});
$("#clearFiltersButton").addEventListener("click", () => { state.search = ""; state.filters = { status: "all", priority: "all", owner: "all", risk: "all" }; $("#searchInput").value = ""; render(); });

$("#showRegisterButton").addEventListener("click", () => showAuthMode("register"));
$("#showLoginButton").addEventListener("click", () => showAuthMode("login"));
$("#signOutButton").addEventListener("click", () => signOut(auth));
$("#pendingSignOutButton").addEventListener("click", () => signOut(auth));
$("#manageUsersButton").addEventListener("click", openUsersDialog);
$("#closeUsersDialog").addEventListener("click", () => $("#usersDialog").close());
$("#cancelUsersButton").addEventListener("click", () => $("#usersDialog").close());

$("#loginForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  setAuthMessage("#loginMessage", "Entrando...", "info");
  try {
    await signInWithEmailAndPassword(auth, normalizeEmail($("#loginEmailInput").value), $("#loginPasswordInput").value);
    setAuthMessage("#loginMessage", "", "info");
  } catch (error) {
    setAuthMessage("#loginMessage", "No se pudo iniciar sesión. Revisa correo y contraseña.");
  }
});

$("#registerForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  setAuthMessage("#registerMessage", "Creando cuenta...", "info");
  try {
    const name = $("#registerNameInput").value.trim();
    const credential = await createUserWithEmailAndPassword(auth, normalizeEmail($("#registerEmailInput").value), $("#registerPasswordInput").value);
    await updateProfile(credential.user, { displayName: name });
    await setDoc(userDoc(credential.user.uid), {
      name,
      email: normalizeEmail(credential.user.email),
      role: "leader",
      status: "pending",
      createdAt: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    });
    setAuthMessage("#registerMessage", "Cuenta creada. Queda pendiente de aprobación.", "info");
  } catch (error) {
    setAuthMessage("#registerMessage", "No se pudo crear la cuenta. Revisa el correo o contraseña.");
  }
});

$("#usersForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!isAdmin()) return;
  const updates = [...document.querySelectorAll(".user-row")].map((row) => updateDoc(userDoc(row.dataset.id), {
    role: row.querySelector('[data-field="role"]').value,
    status: row.querySelector('[data-field="status"]').value,
    updatedAt: serverTimestamp(),
  }));
  await Promise.all(updates);
  await loadUsers();
  $("#usersDialog").close();
});

$("#projectForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const id = $("#projectIdInput").value;
  const data = { title: $("#projectTitleInput").value.trim(), client: $("#projectClientInput").value.trim(), goal: $("#projectGoalInput").value.trim(), leaderEmail: normalizeEmail($("#projectLeaderInput").value), team: normalizeTeam(editingTeam) };
  if (id) await updateProject(id, data); else await createProject(data);
  $("#projectDialog").close();
});

$("#deliverableForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const project = activeProject();
  if (!project) return;
  const id = $("#deliverableId").value || crypto.randomUUID();
  const item = normalizeDeliverable({
    ...(project.deliverables.find((entry) => entry.id === id) || {}),
    id,
    title: $("#deliverableTitleInput").value.trim(),
    description: $("#deliverableDescriptionInput").value.trim(),
    owner: $("#deliverableOwnerInput").value,
    due: $("#deliverableDueInput").value,
    priority: $("#deliverablePriorityInput").value,
    status: $("#deliverableStatusInput").value,
    tags: $("#deliverableTagsInput").value.split(",").map((t) => t.trim()).filter(Boolean),
    activities: editingActivities.map((activity) => ({ ...activity })), 
  });
  const index = project.deliverables.findIndex((d) => d.id === id);
  if (index >= 0) project.deliverables[index] = item; else project.deliverables.push(item);
  await saveActiveProject();
  $("#deliverableDialog").close();
  render();
});
$("#deleteDeliverableButton").addEventListener("click", async () => {
  const project = activeProject();
  if (!project) return;
  const id = $("#deliverableId").value;
  project.deliverables = project.deliverables.filter((d) => d.id !== id);
  await saveActiveProject();
  $("#deliverableDialog").close();
  render();
});
let activitySaveBusy = false;
$("#closeActivityEdit").onclick = $("#cancelActivityEdit").onclick = () => { if (!activitySaveBusy) $("#activityEditDialog").close(); };
$("#activityEditDialog").addEventListener("cancel", event => { if (activitySaveBusy) event.preventDefault(); });
$("#activityEditDialog").addEventListener("close", () => { editingActivity = null; });
$("#activityEditForm").addEventListener("submit", async event => {
  event.preventDefault();
  if (!editingActivity || activitySaveBusy) return;
  const text = $("#activityEditText").value.trim();
  if (!text) { $("#activityEditMessage").textContent = "Escribe el nombre de la actividad."; return; }
  activitySaveBusy = true;
  const buttons = $("#activityEditForm").querySelectorAll("button");
  buttons.forEach(button => { button.disabled = true; });
  try {
    const patch = {
      text, owner: $("#activityEditOwner").value, due: $("#activityEditDue").value,
      done: $("#activityEditStatus").value === "done", notes: $("#activityEditNotes").value.trim(),
      priority: $("#activityEditPriority").value,
    };
    if (editingActivity.draft) {
      const activity = editingActivities[editingActivity.index];
      if (!activity || JSON.stringify(activity) !== editingActivity.original) throw Error("La actividad cambio. Cierra el editor y vuelve a intentarlo.");
      editingActivities[editingActivity.index] = { ...activity, ...patch };
      renderActivitiesEditor();
    } else {
      await saveActivityPatch(editingActivity.projectId, editingActivity.itemId, editingActivity.index, patch, editingActivity.original);
    }
    $("#activityEditDialog").close();
  } catch (error) { $("#activityEditMessage").textContent = error.message; setSyncStatus("Error al guardar actividad", "local"); }
  finally { activitySaveBusy = false; buttons.forEach(button => { button.disabled = false; }); }
});

if (appVersionBadge) appVersionBadge.textContent = `v${appVersion}`;
if ("serviceWorker" in navigator) window.addEventListener("load", () => navigator.serviceWorker.register("service-worker.js"));

showAuthMode("login");
onAuthStateChanged(auth, async (user) => {
  if (unsubscribeProjects) unsubscribeProjects();
  state.currentUser = user;
  state.currentProfile = null;
  state.projects = [];
  state.activeProjectId = "";
  state.ready = false;
  renderAdvancedGantt(null);
  if (!user) {
    showAuthMode("login");
    return;
  }
  const profile = normalizeUser(await ensureUserProfile(user), user.uid);
  state.currentProfile = profile;
  if (profile.status !== "active") {
    showAuthMode("pending");
    return;
  }
  if (isAdmin()) await loadUsers();
  showApp();
  render();
  startFirestore();
});







