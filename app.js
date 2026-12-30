const exampleData = {
  empresa: "Tecnología Aurora",
  activa: true,
  empleados: [
    {
      id: 1,
      nombre: "Lucía Herrera",
      rol: "Diseñadora",
      contacto: {
        email: "lucia@aurora.example",
        ciudad: "Madrid"
      },
      habilidades: ["Figma", "CSS", "Prototipado"]
    },
    {
      id: 2,
      nombre: "Mateo Silva",
      rol: "Desarrollador",
      contacto: {
        email: "mateo@aurora.example",
        ciudad: "Bogotá"
      },
      habilidades: ["JavaScript", "Node.js"]
    }
  ],
  proyectos: [
    {
      nombre: "Portal interno",
      estado: "En progreso",
      participantes: 8
    },
    {
      nombre: "App móvil",
      estado: "Planificado",
      participantes: 5
    }
  ]
};

const PAGE_SIZE = 200;
const LINE_HEIGHT = 22.75;
const workerSource = `
let rootValue;
let sourceText;
const pageSize = ${PAGE_SIZE};

function findSourceRange(path) {
  let position = 0;
  let result = null;
  const stack = [{ type: "root", state: "value", matches: true, depth: 0 }];
  const token = /"(?:\\\\.|[^"\\\\])*"|[^\\s,\\]}:]+/gy;

  function readToken() {
    token.lastIndex = position;
    const match = token.exec(sourceText);
    if (!match) throw new Error("No se pudo localizar el valor en el JSON.");
    position = token.lastIndex;
    return match[0];
  }

  while (stack.length) {
    const frame = stack[stack.length - 1];
    if (frame.state === "done") {
      stack.pop();
      if (frame.selected) result = { start: frame.start, end: position };
      continue;
    }
    while (/\\s/.test(sourceText[position] || "") && position < sourceText.length) position++;
    const char = sourceText[position];

    if (frame.type === "object" && frame.state === "key") {
      if (char === "}") {
        position++;
        frame.state = "done";
      } else {
        frame.keyStart = position;
        frame.key = JSON.parse(readToken());
        frame.state = "colon";
      }
    } else if (frame.state === "colon") {
      position++;
      frame.state = "value";
    } else if (frame.state === "separator") {
      if (char === ",") {
        position++;
        frame.state = frame.type === "object" ? "key" : "value";
      } else {
        position++;
        frame.state = "done";
      }
    } else if (frame.type === "array" && char === "]") {
      position++;
      frame.state = "done";
    } else {
      const depth = frame.type === "root" ? 0 : frame.depth + 1;
      const key = frame.type === "object" ? frame.key : frame.index;
      const matches = frame.matches && (frame.type === "root" || path[frame.depth] === key);
      const selected = matches && depth === path.length;
      const start = frame.type === "object" ? frame.keyStart : position;
      if (matches) result = null;
      if (frame.type === "array") frame.index++;
      frame.state = frame.type === "root" ? "done" : "separator";

      if (char === "{" || char === "[") {
        position++;
        stack.push({
          type: char === "{" ? "object" : "array",
          state: char === "{" ? "key" : "value",
          index: 0, depth, matches, selected, start
        });
      } else {
        readToken();
        if (selected) result = { start, end: position };
      }
    }
  }
  return result;
}

function resolvePath(path) {
  return path.reduce((current, key) => current[key], rootValue);
}

function collectionInfo(value) {
  if (value === null || typeof value !== "object") {
    return { kind: value === null ? "null" : typeof value, value };
  }

  return {
    collection: true,
    kind: Array.isArray(value) ? "array" : "object",
    count: Array.isArray(value) ? value.length : Object.keys(value).length
  };
}

function getColumns(items) {
  const columns = new Set();
  let sampled = 0;
  for (const item of items) {
    if (item && typeof item === "object" && !Array.isArray(item)) {
      Object.keys(item).forEach((key) => columns.add(key));
      if (++sampled >= 1000) break;
    }
  }
  return [...columns];
}

function describeNode(path, offset = 0) {
  const value = resolvePath(path);

  if (value === null || typeof value !== "object") {
    return { kind: "primitive", rows: [{ cells: [collectionInfo(value)] }], total: 1, offset: 0, hasMore: false };
  }

  if (Array.isArray(value)) {
    const columns = value.length > 0 && value.every((item) => item && typeof item === "object" && !Array.isArray(item))
      ? getColumns(value)
      : null;
    const items = value.slice(offset, offset + pageSize);
    const rows = items.map((item, index) => ({
      key: offset + index,
      cells: columns ? columns.map((column) => Object.prototype.hasOwnProperty.call(item, column)
        ? collectionInfo(item[column])
        : { missing: true }) : [collectionInfo(item)]
    }));
    return { kind: "array", columns, rows, total: value.length, offset, hasMore: offset + items.length < value.length };
  }

  const entries = Object.entries(value);
  const rows = entries.slice(offset, offset + pageSize).map(([key, item]) => ({
    key,
    pathKey: key,
    cells: [collectionInfo(item)]
  }));
  return { kind: "object", rows, total: entries.length, offset, hasMore: offset + rows.length < entries.length };
}

self.onmessage = ({ data }) => {
  try {
    if (data.type === "parse") {
      const startedAt = performance.now();
      rootValue = JSON.parse(data.text);
      sourceText = data.text;
      self.postMessage({ type: "ready", requestId: data.requestId, elapsed: performance.now() - startedAt });
      return;
    }

    if (data.type === "source-range") {
      self.postMessage({ type: "source-range", requestId: data.requestId, range: findSourceRange(data.path) });
      return;
    }

    if (data.type === "node") {
      self.postMessage({ type: "node", requestId: data.requestId, path: data.path, data: describeNode(data.path, data.offset) });
    }
  } catch (error) {
    self.postMessage({ type: "error", requestId: data.requestId, message: error.message });
  }
};
`;

const input = document.querySelector("#json-input");
const jsonHighlight = document.querySelector("#json-highlight");
const highlightContent = jsonHighlight.querySelector("pre");
const tableContainer = document.querySelector("#table-container");
const lineNumbers = document.querySelector("#line-numbers");
const status = document.querySelector("#status");
const documentSize = document.querySelector("#document-size");
const errorMessage = document.querySelector("#error-message");
const fileInput = document.querySelector("#file-input");
const buildButton = document.querySelector("#build-button");
const cancelButton = document.querySelector("#cancel-button");
const gridLoader = document.querySelector("#grid-loader");
const loaderDetail = document.querySelector("#loader-detail");
const editorPanel = document.querySelector(".editor-panel");
const viewerPanel = document.querySelector(".viewer-panel");
const workspace = document.querySelector(".workspace");
const panelDivider = document.querySelector("#panel-divider");

const MIN_EDITOR_WIDTH = 310;
const MIN_VIEWER_WIDTH = 420;

let worker = null;
let workerUrl = null;
let requestSequence = 0;
let conversionSequence = 0;
let isBuilding = false;
let pendingRequests = new Map();
let jsonSearchMatches = [];
let jsonSearchIndex = -1;
let gridSearchMatches = [];
let gridSearchIndex = -1;
let builtText = null;
let selectedRange = null;
let selectedRow = null;
let selectionSequence = 0;
let suppressRowSelection = false;

function createElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function setStatus(valid, message) {
  status.className = `status ${valid ? "status-valid" : "status-invalid"}`;
  status.innerHTML = `<span class="status-dot"></span>${valid ? message : "No se pudo procesar"}`;
  errorMessage.hidden = valid;
  errorMessage.textContent = valid ? "" : message;
}

function updateLineNumbers() {
  const firstLine = Math.max(1, Math.floor(input.scrollTop / LINE_HEIGHT) + 1);
  const visibleCount = Math.ceil(input.clientHeight / LINE_HEIGHT) + 2;
  lineNumbers.textContent = Array.from({ length: visibleCount }, (_, index) => firstLine + index).join("\n");
  lineNumbers.scrollTop = input.scrollTop % LINE_HEIGHT;
}

function updateEditorMeta() {
  documentSize.textContent = `${input.value.length.toLocaleString("es")} caracteres`;
  updateLineNumbers();
}

function updateHighlight() {
  const text = input.value;
  const pattern = /"(?:\\.|[^"\\])*"|[{}\[\]]|\b(?:true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
  const escapeHtml = (value) => value.replace(/[&<>]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[char]);
  const parts = [];

  function appendPart(start, end, className = "") {
    if (start === end) return;
    const boundaries = [start];
    if (selectedRange) {
      if (selectedRange.start > start && selectedRange.start < end) boundaries.push(selectedRange.start);
      if (selectedRange.end > start && selectedRange.end < end) boundaries.push(selectedRange.end);
    }
    boundaries.push(end);
    for (let index = 0; index < boundaries.length - 1; index++) {
      const from = boundaries[index];
      const to = boundaries[index + 1];
      const classes = [className];
      if (selectedRange && from >= selectedRange.start && to <= selectedRange.end) classes.push("json-selected");
      const content = escapeHtml(text.slice(from, to));
      parts.push(classes.filter(Boolean).length ? `<span class="${classes.filter(Boolean).join(" ")}">${content}</span>` : content);
    }
  }

  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const start = match.index;
    appendPart(last, start);
    const value = match[0];
    const className = value[0] === '"'
      ? (/^\s*:/.test(text.slice(start + value.length)) ? "json-key" : "json-string")
      : (/^[{}\[\]]$/.test(value) ? "json-bracket" : "json-literal");
    appendPart(start, start + value.length, className);
    last = start + value.length;
  }
  appendPart(last, text.length);
  highlightContent.innerHTML = `${parts.join("")} `;
}

function syncEditorScroll() {
  jsonHighlight.scrollTop = input.scrollTop;
  jsonHighlight.scrollLeft = input.scrollLeft;
  updateLineNumbers();
}

function clearRowSelection() {
  selectionSequence++;
  selectedRange = null;
  if (selectedRow) selectedRow.classList.remove("selected-row");
  selectedRow = null;
}

function showEmptyState(title = "Construye la tabla para comenzar", detail = "El JSON permanece editable sin bloquear el navegador.") {
  const empty = createElement("div", "empty-state");
  const icon = createElement("span", "empty-icon", "{ }");
  const heading = createElement("strong", "", title);
  empty.append(icon, heading, createElement("span", "", detail));
  tableContainer.replaceChildren(empty);
}

function markDirty() {
  clearRowSelection();
  updateHighlight();
  updateEditorMeta();
  updateJsonSearch();
  if (!isBuilding) setStatus(true, "Pendiente de construir");
}

function setBuilding(building) {
  isBuilding = building;
  buildButton.disabled = building;
  cancelButton.hidden = !building;
  gridLoader.hidden = !building;
  document.querySelector(".table-shell").setAttribute("aria-busy", String(building));
}

function stopWorker() {
  if (worker) worker.terminate();
  worker = null;
  if (workerUrl) URL.revokeObjectURL(workerUrl);
  workerUrl = null;
  pendingRequests.forEach(({ reject }) => reject(new Error("Proceso detenido")));
  pendingRequests.clear();
}

function requestWorker(type, payload = {}) {
  return new Promise((resolve, reject) => {
    if (!worker) {
      reject(new Error("No hay una conversión activa"));
      return;
    }
    const requestId = ++requestSequence;
    pendingRequests.set(requestId, { resolve, reject });
    worker.postMessage({ type, requestId, ...payload });
  });
}

function handleWorkerError(message) {
  stopWorker();
  setBuilding(false);
  setStatus(false, message);
  showEmptyState("No se pudo construir la tabla", "Corrige el JSON y vuelve a intentarlo.");
}

function startWorker() {
  stopWorker();
  workerUrl = URL.createObjectURL(new Blob([workerSource], { type: "text/javascript" }));
  worker = new Worker(workerUrl);
  worker.onmessage = ({ data }) => {
    if (!pendingRequests.has(data.requestId)) return;
    const { resolve, reject } = pendingRequests.get(data.requestId);
    pendingRequests.delete(data.requestId);
    if (data.type === "error") reject(new Error(data.message));
    else resolve(data);
  };
  worker.onerror = (event) => handleWorkerError(event.message || "El proceso de conversión falló.");
}

function showCellValue(cell) {
  if (cell.missing) return createElement("span", "primitive type-null", "—");
  if (!cell.collection) {
    const span = createElement("span", `primitive type-${cell.kind}`);
    span.textContent = cell.kind === "null" ? "null" : String(cell.value);
    return span;
  }

  const noun = cell.kind === "array" ? "Array" : "Objeto";
  const unit = cell.kind === "array" ? "elementos" : "propiedades";
  return createElement("span", `collection-badge collection-${cell.kind}`, `${noun} · ${cell.count} ${unit}`);
}

function addExpandableCell(container, cell, path, row, columnCount) {
  const button = createElement("button", "cell-toggle");
  button.type = "button";
  button.setAttribute("aria-expanded", "false");
  const chevron = createElement("span", "chevron");
  chevron.setAttribute("aria-hidden", "true");
  button.append(chevron, showCellValue(cell));
  container.append(button);

  const detailRow = createElement("tr", "detail-row");
  detailRow.hidden = true;
  const detailCell = createElement("td");
  detailCell.colSpan = columnCount;
  const detailContent = createElement("div", "detail-content");
  detailContent.append(createElement("span", "node-loading", "Cargando nivel…"));
  detailCell.append(detailContent);
  detailRow.append(detailCell);
  row.after(detailRow);
  let loaded = false;

  button.addEventListener("click", async () => {
    const shouldExpand = button.getAttribute("aria-expanded") !== "true";
    button.setAttribute("aria-expanded", String(shouldExpand));
    detailRow.hidden = !shouldExpand;
    if (!shouldExpand || loaded) return;

    try {
      const response = await requestWorker("node", { path });
      const table = createElement("div", "nested-table-wrap");
      renderNodeTable(response.data, path, table);
      detailContent.replaceChildren(table);
      loaded = true;
    } catch (error) {
      if (!worker) return;
      detailContent.replaceChildren(createElement("span", "node-error", error.message));
    }
  });
}

function appendRows(node, path, body, columns) {
  const columnCount = node.kind === "array" ? (columns ? columns.length + 1 : 2) : 2;
  node.rows.forEach((item) => {
    const row = body.insertRow();
    const rowPath = node.kind === "object" ? path.concat(item.pathKey)
      : node.kind === "array" ? path.concat(item.key) : path;
    row.addEventListener("click", async (event) => {
      if (suppressRowSelection || event.target.closest("tr") !== row) return;
      if (input.value !== builtText) {
        setStatus(true, "Vuelve a construir la tabla para localizar filas");
        return;
      }
      const sequence = ++selectionSequence;
      try {
        const response = await requestWorker("source-range", { path: rowPath });
        if (sequence !== selectionSequence || input.value !== builtText) return;
        if (!response.range) throw new Error("No se encontró la fila en el JSON.");
        if (selectedRow) selectedRow.classList.remove("selected-row");
        selectedRow = row;
        selectedRow.classList.add("selected-row");
        selectedRange = response.range;
        updateHighlight();
        const line = input.value.slice(0, selectedRange.start).split("\n").length - 1;
        input.scrollTop = Math.max(0, line * LINE_HEIGHT - input.clientHeight / 3);
        input.scrollLeft = 0;
        syncEditorScroll();
      } catch (error) {
        if (sequence === selectionSequence) setStatus(false, error.message);
      }
    });
    if (node.kind === "array") {
      row.insertCell().classList.add("row-index");
      row.lastChild.textContent = String(item.key);
    } else if (node.kind === "object") {
      const keyCell = row.insertCell();
      keyCell.className = "key-column";
      keyCell.textContent = item.key;
    }

    item.cells.forEach((cell, index) => {
      const cellElement = row.insertCell();
      const nextPath = node.kind === "object"
        ? path.concat(item.pathKey)
        : path.concat([item.key, ...(columns ? [columns[index]] : [])]);
      if (cell.collection && cell.count > 0) {
        addExpandableCell(cellElement, cell, nextPath, row, columnCount);
      } else {
        cellElement.append(showCellValue(cell));
      }
    });
  });
}

function renderNodeTable(node, path, target) {
  const wrapper = createElement("div", "table-page");
  const table = createElement("table", "data-table");
  const head = table.appendChild(createElement("thead"));
  const headerRow = head.insertRow();

  if (node.kind === "object") {
    headerRow.append(createElement("th", "key-column", "Propiedad"), createElement("th", "", "Valor"));
  } else if (node.kind === "array") {
    headerRow.appendChild(createElement("th", "row-index", "#"));
    (node.columns || ["Valor"]).forEach((column) => headerRow.appendChild(createElement("th", "", column)));
  } else {
    headerRow.appendChild(createElement("th", "", "Valor"));
  }

  const body = table.appendChild(createElement("tbody"));
  if (node.rows.length === 0) {
    const row = body.insertRow();
    const cell = row.insertCell();
    cell.colSpan = Math.max(1, node.kind === "object" ? 2 : 1 + (node.columns?.length || 1));
    cell.append(createElement("span", "type-null", "Colección vacía"));
  } else {
    appendRows(node, path, body, node.columns);
  }
  wrapper.append(table);

  let currentNode = node;
  if (currentNode.hasMore) {
    const moreButton = createElement("button", "load-more-button", `Mostrar los siguientes ${PAGE_SIZE}`);
    moreButton.type = "button";
    moreButton.addEventListener("click", async () => {
      moreButton.disabled = true;
      moreButton.textContent = "Cargando…";
      try {
        const response = await requestWorker("node", { path, offset: currentNode.offset + currentNode.rows.length });
        appendRows(response.data, path, body, response.data.columns || node.columns);
        currentNode = response.data;
        moreButton.disabled = false;
        moreButton.textContent = `Mostrar los siguientes ${PAGE_SIZE}`;
        if (!currentNode.hasMore) moreButton.remove();
      } catch (error) {
        if (!worker) return;
        moreButton.textContent = `Error: ${error.message}`;
      }
    });
    wrapper.append(moreButton);
  }
  target.replaceChildren(wrapper);
  updateGridSearch();
}

async function buildGrid() {
  if (isBuilding) return;
  const text = input.value;
  if (!text.trim()) {
    setStatus(false, "Escribe o pega un JSON antes de construir la tabla.");
    return;
  }

  const currentConversion = ++conversionSequence;
  builtText = null;
  clearRowSelection();
  updateHighlight();
  setBuilding(true);
  loaderDetail.textContent = "Analizando datos en segundo plano…";
  tableContainer.replaceChildren();
  tableContainer.append(createElement("div", "grid-placeholder", "La tabla anterior está oculta mientras se prepara la nueva conversión."));

  try {
    startWorker();
    await requestWorker("parse", { text });
    if (currentConversion !== conversionSequence) return;
    loaderDetail.textContent = "Creando la primera página…";
    const response = await requestWorker("node", { path: [] });
    renderNodeTable(response.data, [], tableContainer);
    builtText = text;
    setStatus(true, input.value === text ? "Tabla construida" : "Pendiente de construir");
  } catch (error) {
    if (currentConversion !== conversionSequence) return;
    setStatus(false, error.message);
    showEmptyState("No se pudo construir la tabla", "Corrige el JSON y vuelve a intentarlo.");
  } finally {
    if (currentConversion === conversionSequence) setBuilding(false);
  }
}

function cancelBuild() {
  conversionSequence++;
  builtText = null;
  clearRowSelection();
  updateHighlight();
  stopWorker();
  setBuilding(false);
  setStatus(true, "Proceso detenido");
  showEmptyState("Conversión detenida", "Puedes modificar el JSON y volver a construir la tabla.");
}

function setAllDetails(expanded) {
  suppressRowSelection = true;
  try {
    tableContainer.querySelectorAll(".cell-toggle").forEach((button) => {
      if (button.getAttribute("aria-expanded") !== String(expanded)) button.click();
    });
  } finally {
    suppressRowSelection = false;
  }
}

function getPanelWidths() {
  const editor = editorPanel.getBoundingClientRect().width;
  const viewer = viewerPanel.getBoundingClientRect().width;
  const divider = panelDivider.getBoundingClientRect().width;
  return { editor, total: editor + viewer + divider, maxEditor: editor + viewer - MIN_VIEWER_WIDTH };
}

function updateDividerValues() {
  if (!panelDivider.getClientRects().length) return;
  const { editor, maxEditor } = getPanelWidths();
  panelDivider.setAttribute("aria-valuemax", String(Math.round(maxEditor)));
  panelDivider.setAttribute("aria-valuenow", String(Math.round(editor)));
  panelDivider.setAttribute("aria-valuetext", `${Math.round(editor)} píxeles para el editor`);
}

function setEditorWidth(width) {
  const { total, maxEditor } = getPanelWidths();
  const clamped = Math.max(MIN_EDITOR_WIDTH, Math.min(width, maxEditor));
  workspace.style.setProperty("--editor-width", `${clamped / total * 100}%`);
  updateDividerValues();
  syncEditorScroll();
}

let dividerDrag = null;
panelDivider.addEventListener("pointerdown", (event) => {
  if (!event.isPrimary || event.button !== 0) return;
  event.preventDefault();
  panelDivider.focus();
  dividerDrag = { pointerId: event.pointerId, startX: event.clientX, startWidth: getPanelWidths().editor };
  panelDivider.setPointerCapture(event.pointerId);
  document.body.classList.add("is-resizing");
});
panelDivider.addEventListener("pointermove", (event) => {
  if (!dividerDrag || event.pointerId !== dividerDrag.pointerId) return;
  setEditorWidth(dividerDrag.startWidth + event.clientX - dividerDrag.startX);
});
panelDivider.addEventListener("lostpointercapture", () => {
  dividerDrag = null;
  document.body.classList.remove("is-resizing");
});
panelDivider.addEventListener("keydown", (event) => {
  const { editor, maxEditor } = getPanelWidths();
  let width;
  if (event.key === "ArrowLeft") width = editor - 20;
  else if (event.key === "ArrowRight") width = editor + 20;
  else if (event.key === "Home") width = MIN_EDITOR_WIDTH;
  else if (event.key === "End") width = maxEditor;
  else return;
  event.preventDefault();
  setEditorWidth(width);
});

input.addEventListener("input", markDirty);
input.addEventListener("scroll", syncEditorScroll);
input.addEventListener("keydown", (event) => {
  if (event.key !== "Tab") return;
  event.preventDefault();
  input.setRangeText("  ", input.selectionStart, input.selectionEnd, "end");
  markDirty();
});
window.addEventListener("resize", () => {
  updateDividerValues();
  syncEditorScroll();
});
updateDividerValues();

buildButton.addEventListener("click", buildGrid);
cancelButton.addEventListener("click", cancelBuild);
document.querySelector("#expand-button").addEventListener("click", () => setAllDetails(true));
document.querySelector("#collapse-button").addEventListener("click", () => setAllDetails(false));

document.querySelector("#format-button").addEventListener("click", () => {
  try {
    input.value = JSON.stringify(JSON.parse(input.value), null, 2);
    markDirty();
    setStatus(true, "JSON formateado");
  } catch (error) {
    setStatus(false, error.message);
  }
});

document.querySelector("#example-button").addEventListener("click", () => {
  input.value = JSON.stringify(exampleData, null, 2);
  updateHighlight();
  markDirty();
});

function openLocalSearch(kind) {
  const search = document.querySelector(`#${kind}-search`);
  const searchInput = document.querySelector(`#${kind}-search-input`);
  search.hidden = false;
  searchInput.focus();
  searchInput.select();
}

function closeLocalSearch(kind) {
  document.querySelector(`#${kind}-search`).hidden = true;
  if (kind === "json") {
    input.focus();
    input.setSelectionRange(input.selectionEnd, input.selectionEnd);
  } else {
    clearGridSearchHighlights();
    tableContainer.focus();
  }
}

function allJsonMatches(query) {
  if (!query) return [];
  const text = input.value.toLocaleLowerCase("es");
  const needle = query.toLocaleLowerCase("es");
  const matches = [];
  let from = 0;
  while (from <= text.length - needle.length) {
    const index = text.indexOf(needle, from);
    if (index === -1) break;
    matches.push({ start: index, end: index + needle.length });
    from = index + Math.max(1, needle.length);
  }
  return matches;
}

function selectJsonMatch(index) {
  if (jsonSearchMatches.length === 0) return;
  jsonSearchIndex = (index + jsonSearchMatches.length) % jsonSearchMatches.length;
  const match = jsonSearchMatches[jsonSearchIndex];
  input.focus();
  input.setSelectionRange(match.start, match.end);
  const lineBefore = input.value.slice(0, match.start).split("\n").length - 1;
  input.scrollTop = Math.max(0, lineBefore * LINE_HEIGHT - input.clientHeight / 3);
  updateLineNumbers();
  document.querySelector("#json-search-input").focus();
  document.querySelector("#json-search-count").textContent = `${jsonSearchIndex + 1} / ${jsonSearchMatches.length}`;
}

function updateJsonSearch() {
  const searchInput = document.querySelector("#json-search-input");
  if (!searchInput || document.querySelector("#json-search").hidden) return;
  jsonSearchMatches = allJsonMatches(searchInput.value);
  jsonSearchIndex = jsonSearchMatches.length ? 0 : -1;
  document.querySelector("#json-search-count").textContent =
    jsonSearchMatches.length ? `1 / ${jsonSearchMatches.length}` : "0 / 0";
  if (jsonSearchIndex === 0) selectJsonMatch(0);
}

function clearGridSearchHighlights() {
  tableContainer.querySelectorAll(".search-highlight").forEach((mark) => {
    mark.replaceWith(document.createTextNode(mark.textContent));
  });
  tableContainer.normalize();
  gridSearchMatches = [];
  gridSearchIndex = -1;
}

function highlightTextNode(node, query) {
  const lower = node.data.toLocaleLowerCase("es");
  const needle = query.toLocaleLowerCase("es");
  if (!needle || !lower.includes(needle)) return;

  const fragment = document.createDocumentFragment();
  let offset = 0;
  while (offset < node.data.length) {
    const found = lower.indexOf(needle, offset);
    if (found === -1) {
      fragment.append(document.createTextNode(node.data.slice(offset)));
      break;
    }
    fragment.append(document.createTextNode(node.data.slice(offset, found)));
    const mark = createElement("mark", "search-highlight", node.data.slice(found, found + needle.length));
    fragment.append(mark);
    offset = found + needle.length;
  }
  node.replaceWith(fragment);
}

function activateGridMatch(index) {
  gridSearchMatches.forEach((match) => match.classList.remove("is-active"));
  if (gridSearchMatches.length === 0) return;
  gridSearchIndex = (index + gridSearchMatches.length) % gridSearchMatches.length;
  const current = gridSearchMatches[gridSearchIndex];
  current.classList.add("is-active");
  current.scrollIntoView({ block: "nearest", inline: "nearest" });
  document.querySelector("#grid-search-count").textContent = `${gridSearchIndex + 1} / ${gridSearchMatches.length}`;
}

function updateGridSearch() {
  const searchInput = document.querySelector("#grid-search-input");
  if (!searchInput || document.querySelector("#grid-search").hidden || !searchInput.value) {
    clearGridSearchHighlights();
    document.querySelector("#grid-search-count").textContent = "0 / 0";
    return;
  }

  clearGridSearchHighlights();
  const walker = document.createTreeWalker(tableContainer, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.data.trim() || node.parentElement.closest(".local-search")) return NodeFilter.FILTER_REJECT;
      if (node.parentElement.closest(".search-highlight")) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    }
  });
  const textNodes = [];
  while (walker.nextNode()) textNodes.push(walker.currentNode);
  textNodes.forEach((node) => highlightTextNode(node, searchInput.value));
  gridSearchMatches = [...tableContainer.querySelectorAll(".search-highlight")];
  document.querySelector("#grid-search-count").textContent =
    gridSearchMatches.length ? `1 / ${gridSearchMatches.length}` : "0 / 0";
  if (gridSearchMatches.length) activateGridMatch(0);
}

["json", "grid"].forEach((kind) => {
  const searchInput = document.querySelector(`#${kind}-search-input`);
  searchInput.addEventListener("input", kind === "json" ? updateJsonSearch : updateGridSearch);
  searchInput.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeLocalSearch(kind);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (kind === "json") selectJsonMatch(jsonSearchIndex + (event.shiftKey ? -1 : 1));
      else activateGridMatch(gridSearchIndex + (event.shiftKey ? -1 : 1));
    }
  });
  document.querySelector(`[data-search-close="${kind}"]`).addEventListener("click", () => closeLocalSearch(kind));
  document.querySelector(`[data-search-previous="${kind}"]`).addEventListener("click", () => {
    if (kind === "json") selectJsonMatch(jsonSearchIndex - 1);
    else activateGridMatch(gridSearchIndex - 1);
  });
  document.querySelector(`[data-search-next="${kind}"]`).addEventListener("click", () => {
    if (kind === "json") selectJsonMatch(jsonSearchIndex + 1);
    else activateGridMatch(gridSearchIndex + 1);
  });
});

editorPanel.addEventListener("keydown", (event) => {
  if (event.ctrlKey && !event.shiftKey && event.key.toLowerCase() === "f") {
    event.preventDefault();
    openLocalSearch("json");
  }
});

viewerPanel.addEventListener("keydown", (event) => {
  if (event.ctrlKey && !event.shiftKey && event.key.toLowerCase() === "f") {
    event.preventDefault();
    openLocalSearch("grid");
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  if (!document.querySelector("#json-search").hidden) closeLocalSearch("json");
  else if (!document.querySelector("#grid-search").hidden) closeLocalSearch("grid");
});

fileInput.addEventListener("change", async () => {
  const [file] = fileInput.files;
  if (!file) return;
  try {
    input.value = await file.text();
    markDirty();
  } catch {
    setStatus(false, "No se pudo leer el archivo seleccionado.");
  } finally {
    fileInput.value = "";
  }
});

input.value = JSON.stringify(exampleData, null, 2);
updateEditorMeta();
setStatus(true, "Pendiente de construir");
showEmptyState();
