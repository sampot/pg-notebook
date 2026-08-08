import { renderMarkdown } from "./markdown.js";
import {
  cellSource,
  cloneNotebook,
  emptyNotebook,
  getTitle,
  newId,
  normalizeNotebook,
  outputsFromRunResult,
  outputsNonEmpty,
  renderOutputsHtml,
  setCellSource,
  setTitle,
  stripSupportedMagics,
  toIpynbJson,
} from "./notebook.js";

const cellsEl = document.getElementById("cells");
const titleInput = document.getElementById("title-input");
const statusEl = document.getElementById("status");
const hintEl = document.getElementById("hint");
const tpl = document.getElementById("tpl-cell");
const moreMenu = document.getElementById("more-menu");
const btnMore = document.getElementById("btn-more");
const confirmRoot = document.getElementById("confirm");
const confirmTitle = document.getElementById("confirm-title");
const confirmBody = document.getElementById("confirm-body");
const confirmOk = document.getElementById("confirm-ok");
const confirmCancel = document.getElementById("confirm-cancel");
const fileImport = document.getElementById("file-import");

/** @type {ReturnType<typeof normalizeNotebook>} */
let doc = emptyNotebook();
/** @type {Set<string>} */
const mdEdit = new Set();
/** @type {"command" | "edit"} */
let mode = "command";
let selectedId = "";
let dirty = false;
let running = false;
let execCounter = 0;
let saveTimer = 0;
/** @type {null | ((ok: boolean) => void)} */
let confirmResolve = null;

function setStatus(text, kind = "") {
  statusEl.textContent = text || "";
  statusEl.classList.toggle("err", kind === "err");
  statusEl.classList.toggle("ok", kind === "ok");
}

function setHint(text, show = true) {
  if (!text) {
    hintEl.hidden = true;
    hintEl.textContent = "";
    return;
  }
  hintEl.hidden = !show;
  hintEl.textContent = text;
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: {
      "content-type": "application/json",
      ...(options.headers || {}),
    },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || res.statusText || "請求失敗");
    err.code = data.code;
    throw err;
  }
  return data;
}

function askConfirm(title, body) {
  return new Promise((resolve) => {
    confirmResolve = resolve;
    confirmTitle.textContent = title;
    confirmBody.textContent = body;
    confirmRoot.hidden = false;
    confirmOk.focus();
  });
}

function closeConfirm(ok) {
  confirmRoot.hidden = true;
  const r = confirmResolve;
  confirmResolve = null;
  r?.(ok);
}

confirmOk.addEventListener("click", () => closeConfirm(true));
confirmCancel.addEventListener("click", () => closeConfirm(false));
confirmRoot.addEventListener("click", (e) => {
  if (e.target === confirmRoot) closeConfirm(false);
});

function markDirty() {
  dirty = true;
  scheduleSave();
}

function scheduleSave() {
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    void persist(true);
  }, 800);
}

async function persist(silent = false) {
  setTitle(doc, titleInput.value);
  try {
    await api("/api/notebook", {
      method: "PUT",
      body: JSON.stringify({ doc }),
    });
    dirty = false;
    if (!silent) setStatus("已儲存（.ipynb）", "ok");
  } catch (e) {
    if (!silent) {
      setStatus(e instanceof Error ? e.message : String(e), "err");
    }
  }
}

function selectedIndex() {
  return doc.cells.findIndex((c) => c.id === selectedId);
}

function selectCell(id, { focusSource = false } = {}) {
  selectedId = id;
  for (const el of cellsEl.querySelectorAll(".cell")) {
    el.classList.toggle("selected", el.dataset.id === id);
  }
  if (focusSource) {
    mode = "edit";
    const ta = cellsEl.querySelector(`[data-id="${id}"] .source`);
    ta?.focus();
  }
}

function codePrompt(cell) {
  if (cell.cell_type !== "code") return "";
  const n = cell.execution_count;
  return n == null ? "In [ ]:" : `In [${n}]:`;
}

function outPrompt(cell) {
  if (cell.cell_type !== "code") return "";
  const n = cell.execution_count;
  return n == null ? "Out[ ]:" : `Out[${n}]:`;
}

function render() {
  titleInput.value = getTitle(doc);
  cellsEl.replaceChildren();

  doc.cells.forEach((cell) => {
    const node = /** @type {HTMLElement} */ (
      tpl.content.firstElementChild.cloneNode(true)
    );
    node.dataset.id = cell.id;
    node.dataset.kind = cell.cell_type === "markdown" ? "md" : "code";
    node.classList.toggle("selected", cell.id === selectedId);

    const prompt = node.querySelector(".cell-prompt");
    const label = node.querySelector(".cell-label");
    const source = /** @type {HTMLTextAreaElement} */ (
      node.querySelector(".source")
    );
    const mdPreview = /** @type {HTMLElement} */ (
      node.querySelector(".md-preview")
    );
    const outWrap = /** @type {HTMLElement} */ (
      node.querySelector(".output-wrap")
    );
    const outPromptEl = node.querySelector(".out-prompt");
    const output = /** @type {HTMLElement} */ (node.querySelector(".output"));
    const media = /** @type {HTMLElement} */ (
      node.querySelector(".output-media")
    );
    const btnRun = /** @type {HTMLButtonElement} */ (
      node.querySelector(".btn-run")
    );
    const btnType = /** @type {HTMLButtonElement} */ (
      node.querySelector(".btn-type")
    );
    const btnEditMd = /** @type {HTMLButtonElement} */ (
      node.querySelector(".btn-edit-md")
    );
    const btnPreviewMd = /** @type {HTMLButtonElement} */ (
      node.querySelector(".btn-preview-md")
    );

    prompt.textContent = codePrompt(cell);
    label.textContent =
      cell.cell_type === "markdown" ? "Markdown" : "Code";
    source.value = cellSource(cell);

    if (cell.cell_type === "markdown") {
      btnRun.hidden = true;
      const editing = mdEdit.has(cell.id);
      btnEditMd.hidden = editing;
      btnPreviewMd.hidden = !editing;
      source.hidden = !editing;
      mdPreview.hidden = editing;
      if (!editing) {
        mdPreview.innerHTML = renderMarkdown(cellSource(cell));
      }
      outWrap.hidden = true;
    } else {
      btnEditMd.hidden = true;
      btnPreviewMd.hidden = true;
      mdPreview.hidden = true;
      const hasErr = (cell.outputs || []).some((o) => o?.output_type === "error");
      if (outputsNonEmpty(cell.outputs)) {
        outWrap.hidden = false;
        outPromptEl.textContent = outPrompt(cell);
        output.classList.toggle("err", hasErr);
        renderOutputsHtml(cell.outputs, output, media);
      } else {
        outWrap.hidden = true;
        output.textContent = "";
        media.replaceChildren();
      }
    }

    source.addEventListener("input", () => {
      setCellSource(cell, source.value);
      markDirty();
    });
    source.addEventListener("focus", () => {
      mode = "edit";
      selectCell(cell.id);
    });
    source.addEventListener("keydown", (ev) => onSourceKey(ev, cell));

    node.addEventListener("click", (ev) => {
      if (ev.target instanceof HTMLButtonElement) return;
      selectCell(cell.id);
      if (mode === "command") node.focus();
    });

    btnRun.addEventListener("click", () => void runCell(cell.id, { advance: true }));
    btnType.addEventListener("click", () => toggleType(cell.id));
    btnEditMd.addEventListener("click", () => {
      mdEdit.add(cell.id);
      mode = "edit";
      render();
      selectCell(cell.id, { focusSource: true });
    });
    btnPreviewMd.addEventListener("click", () => {
      mdEdit.delete(cell.id);
      mode = "command";
      render();
      selectCell(cell.id);
    });
    node.querySelector(".btn-up")?.addEventListener("click", () => moveCell(cell.id, -1));
    node.querySelector(".btn-down")?.addEventListener("click", () => moveCell(cell.id, 1));
    node.querySelector(".btn-del")?.addEventListener("click", () => void removeCell(cell.id));

    cellsEl.appendChild(node);
  });

  if (!selectedId && doc.cells[0]) selectedId = doc.cells[0].id;
  selectCell(selectedId);
}

function onSourceKey(ev, cell) {
  if (ev.key === "Enter" && (ev.shiftKey || ev.ctrlKey || ev.metaKey)) {
    ev.preventDefault();
    void runCell(cell.id, { advance: ev.shiftKey });
    return;
  }
  if (ev.key === "Escape") {
    ev.preventDefault();
    mode = "command";
    /** @type {HTMLElement} */ (ev.currentTarget).blur();
    const art = cellsEl.querySelector(`[data-id="${cell.id}"]`);
    art?.focus();
  }
}

function moveCell(id, delta) {
  const i = doc.cells.findIndex((c) => c.id === id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= doc.cells.length) return;
  const [item] = doc.cells.splice(i, 1);
  doc.cells.splice(j, 0, item);
  markDirty();
  render();
  selectCell(id);
}

async function removeCell(id) {
  if (doc.cells.length <= 1) {
    setStatus("至少保留一格", "err");
    return;
  }
  const ok = await askConfirm("刪除 cell？", "刪除後無法復原（可重新載入上次儲存）。");
  if (!ok) return;
  const i = doc.cells.findIndex((c) => c.id === id);
  doc.cells = doc.cells.filter((c) => c.id !== id);
  mdEdit.delete(id);
  markDirty();
  const next = doc.cells[Math.min(i, doc.cells.length - 1)];
  selectedId = next?.id || "";
  render();
}

function addCell(cellType, { afterSelected = true } = {}) {
  const cell =
    cellType === "markdown"
      ? {
          id: newId(),
          cell_type: "markdown",
          metadata: {},
          source: ["### \n"],
        }
      : {
          id: newId(),
          cell_type: "code",
          metadata: {},
          execution_count: null,
          source: [],
          outputs: [],
        };
  const i = selectedIndex();
  if (afterSelected && i >= 0) doc.cells.splice(i + 1, 0, cell);
  else doc.cells.push(cell);
  if (cellType === "markdown") mdEdit.add(cell.id);
  markDirty();
  render();
  selectCell(cell.id, { focusSource: true });
}

function toggleType(id) {
  const cell = doc.cells.find((c) => c.id === id);
  if (!cell) return;
  const text = cellSource(cell);
  if (cell.cell_type === "code") {
    Object.assign(cell, {
      cell_type: "markdown",
      metadata: cell.metadata || {},
      source: cell.source,
    });
    delete cell.execution_count;
    delete cell.outputs;
    mdEdit.add(cell.id);
  } else {
    Object.assign(cell, {
      cell_type: "code",
      metadata: cell.metadata || {},
      execution_count: null,
      source: cell.source,
      outputs: [],
    });
    mdEdit.delete(cell.id);
  }
  setCellSource(cell, text);
  markDirty();
  render();
  selectCell(id);
}

async function runCell(id, { quiet = false, advance = false } = {}) {
  const cell = doc.cells.find((c) => c.id === id);
  if (!cell) return true;
  if (cell.cell_type === "markdown") {
    mdEdit.delete(id);
    render();
    if (advance) focusNext(id);
    return true;
  }
  if (cell.cell_type !== "code") return true;

  const raw = cellSource(cell);
  if (!raw.trim()) {
    cell.outputs = [];
    cell.execution_count = null;
    render();
    if (advance) focusNext(id);
    return true;
  }

  const { code, packages, messages } = stripSupportedMagics(raw);
  const node = cellsEl.querySelector(`[data-id="${id}"]`);
  node?.classList.add("running");
  if (!quiet) setStatus("執行中…");

  try {
    if (!code.trim() && packages.length) {
      // magic-only cell: install via empty print after packages
      const data = await api("/api/run", {
        method: "POST",
        body: JSON.stringify({ code: "pass", packages }),
      });
      execCounter += 1;
      cell.execution_count = execCounter;
      cell.outputs = outputsFromRunResult(
        {
          stdout: [...messages, `已請求安裝：${packages.join(", ")}`, data.stdout]
            .filter(Boolean)
            .join("\n"),
          stderr: data.stderr,
          result: data.result,
          images: data.images,
        },
        execCounter
      );
    } else {
      const data = await api("/api/run", {
        method: "POST",
        body: JSON.stringify({
          code: code.trim() ? code : "pass",
          packages: packages.length ? packages : undefined,
        }),
      });
      execCounter += 1;
      cell.execution_count = execCounter;
      const prefix = messages.length ? `${messages.join("\n")}\n` : "";
      cell.outputs = outputsFromRunResult(
        {
          stdout: prefix + (data.stdout || ""),
          stderr: data.stderr,
          result: data.result,
          images: data.images,
        },
        execCounter
      );
    }
    markDirty();
    if (!quiet) {
      setStatus("就緒", "ok");
      setHint("");
    }
    if (advance) focusNext(id);
    else {
      render();
      selectCell(id);
    }
    return true;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const codeErr = e && typeof e === "object" && "code" in e ? e.code : "";
    execCounter += 1;
    cell.execution_count = execCounter;
    cell.outputs = outputsFromRunResult({ error: msg }, execCounter);
    markDirty();
    if (
      codeErr === "binding_unavailable" ||
      codeErr === "capability_not_granted" ||
      /準入|compute:python/u.test(msg)
    ) {
      setHint(
        "需要準入 compute:python。請在場殼同意後再執行；與下方 Python REPL 共用 kernel。"
      );
    }
    if (!quiet) setStatus(msg, "err");
    render();
    selectCell(id);
    return false;
  } finally {
    node?.classList.remove("running");
  }
}

function focusNext(id) {
  const i = doc.cells.findIndex((c) => c.id === id);
  if (i < 0) {
    render();
    return;
  }
  if (i + 1 < doc.cells.length) {
    const next = doc.cells[i + 1];
    render();
    if (next.cell_type === "markdown") {
      mdEdit.add(next.id);
      selectCell(next.id, { focusSource: true });
    } else {
      selectCell(next.id, { focusSource: true });
    }
  } else {
    addCell("code", { afterSelected: true });
  }
}

async function runAll() {
  if (running) return;
  running = true;
  syncChrome();
  setStatus("Run All…");
  try {
    for (const cell of doc.cells) {
      if (cell.cell_type !== "code") continue;
      const ok = await runCell(cell.id, { quiet: true });
      if (!ok) {
        setStatus("已停止（執行失敗）", "err");
        return;
      }
    }
    setStatus("全部執行完成", "ok");
  } finally {
    running = false;
    syncChrome();
    render();
  }
}

function syncChrome() {
  const busy = running;
  document.getElementById("btn-run-all").disabled = busy;
  document.getElementById("btn-add-code").disabled = busy;
  document.getElementById("btn-add-md").disabled = busy;
}

async function loadSeedFile() {
  for (const path of ["./notebook.ipynb", "./notebook.json"]) {
    try {
      const res = await fetch(path, { cache: "no-store" });
      if (!res.ok) continue;
      return normalizeNotebook(await res.json());
    } catch {
      /* try next */
    }
  }
  return null;
}

function syncExecCounterFromDoc() {
  let max = 0;
  for (const c of doc.cells) {
    if (typeof c.execution_count === "number" && c.execution_count > max) {
      max = c.execution_count;
    }
  }
  execCounter = max;
}

async function load() {
  setStatus("載入中…");
  try {
    const meta = await api("/api/meta");
    if (!meta.python) {
      setHint(
        "尚未準入 compute:python——仍可編輯／匯入 .ipynb。請在場殼按「同意準入」。"
      );
    } else {
      setHint(
        "nbformat 4／.ipynb 相容 · 與場殼 Python REPL 共用 Pyodide kernel · 支援 %pip install"
      );
    }

    const payload = await api("/api/notebook");
    let next = payload.doc ? normalizeNotebook(payload.doc) : null;
    let seeded = false;
    if (!next || payload.source === "default") {
      const seed = await loadSeedFile();
      if (seed) {
        next = seed;
        seeded = payload.source === "default" || !payload.doc;
      }
    }
    doc = next || emptyNotebook();
    mdEdit.clear();
    syncExecCounterFromDoc();
    selectedId = doc.cells[0]?.id || "";
    mode = "command";
    render();
    if (seeded) await persist(true);
    else dirty = false;
    setStatus(meta.python ? "就緒" : "就緒（待準入 Python）", "ok");
  } catch (e) {
    const seed = await loadSeedFile();
    doc = seed || emptyNotebook();
    syncExecCounterFromDoc();
    render();
    setStatus(
      e instanceof Error
        ? `${e.message}（已載入本機範例；執行需在遊樂場開啟）`
        : "載入失敗",
      "err"
    );
    setHint(
      "請用 Playgrounds 一鍵開本 SAM，並準入 compute:python。"
    );
  }
}

async function resetToSample() {
  const ok = await askConfirm(
    "還原範例？",
    "會覆蓋目前筆記本（含未儲存變更），並寫回儲存。"
  );
  if (!ok) return;
  const seed = await loadSeedFile();
  doc = seed ? cloneNotebook(seed) : emptyNotebook("範例筆記本");
  mdEdit.clear();
  execCounter = 0;
  selectedId = doc.cells[0]?.id || "";
  render();
  await persist(false);
}

async function restartKernel() {
  const ok = await askConfirm(
    "Restart Kernel？",
    "會清空共用 Pyodide 全域（含下方 Python REPL 的變數），並清除各格 Out。"
  );
  if (!ok) return;
  try {
    await api("/api/kernel/restart", { method: "POST", body: "{}" });
    for (const c of doc.cells) {
      if (c.cell_type === "code") {
        c.execution_count = null;
        c.outputs = [];
      }
    }
    execCounter = 0;
    markDirty();
    render();
    setStatus("Kernel restarted", "ok");
  } catch (e) {
    setStatus(e instanceof Error ? e.message : String(e), "err");
  }
}

function downloadIpynb() {
  setTitle(doc, titleInput.value);
  const blob = new Blob([toIpynbJson(doc)], {
    type: "application/x-ipynb+json",
  });
  const a = document.createElement("a");
  const name = `${getTitle(doc).replace(/[^\w\u4e00-\u9fff.-]+/gu, "_") || "notebook"}.ipynb`;
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
  setStatus(`已下載 ${name}`, "ok");
}

fileImport.addEventListener("change", async () => {
  const file = fileImport.files?.[0];
  fileImport.value = "";
  if (!file) return;
  try {
    const text = await file.text();
    doc = normalizeNotebook(JSON.parse(text));
    mdEdit.clear();
    syncExecCounterFromDoc();
    selectedId = doc.cells[0]?.id || "";
    render();
    await persist(false);
    setStatus(`已開啟 ${file.name}`, "ok");
  } catch (e) {
    setStatus(e instanceof Error ? e.message : "無法讀取 .ipynb", "err");
  }
});

function onCommandKey(ev) {
  if (mode !== "command") return;
  if (ev.target instanceof HTMLInputElement || ev.target instanceof HTMLTextAreaElement) {
    if (ev.target === titleInput) return;
  }
  if (confirmRoot && !confirmRoot.hidden) return;

  const key = ev.key;
  if (key === "Enter") {
    ev.preventDefault();
    const cell = doc.cells.find((c) => c.id === selectedId);
    if (!cell) return;
    if (cell.cell_type === "markdown") mdEdit.add(cell.id);
    render();
    selectCell(selectedId, { focusSource: true });
    return;
  }
  if (key === "j" || key === "ArrowDown") {
    ev.preventDefault();
    const i = selectedIndex();
    if (i >= 0 && i + 1 < doc.cells.length) selectCell(doc.cells[i + 1].id);
    return;
  }
  if (key === "k" || key === "ArrowUp") {
    ev.preventDefault();
    const i = selectedIndex();
    if (i > 0) selectCell(doc.cells[i - 1].id);
    return;
  }
  if (key === "a") {
    ev.preventDefault();
    const i = selectedIndex();
    const cell = {
      id: newId(),
      cell_type: "code",
      metadata: {},
      execution_count: null,
      source: [],
      outputs: [],
    };
    doc.cells.splice(Math.max(0, i), 0, cell);
    markDirty();
    render();
    selectCell(cell.id, { focusSource: true });
    return;
  }
  if (key === "b") {
    ev.preventDefault();
    addCell("code", { afterSelected: true });
    return;
  }
  if (key === "y") {
    ev.preventDefault();
    const cell = doc.cells.find((c) => c.id === selectedId);
    if (cell && cell.cell_type !== "code") toggleType(selectedId);
    return;
  }
  if (key === "m") {
    ev.preventDefault();
    const cell = doc.cells.find((c) => c.id === selectedId);
    if (cell && cell.cell_type !== "markdown") toggleType(selectedId);
    return;
  }
  if (key === "dd" || (key === "d" && ev.repeat)) {
    /* single d handled below with chord — skip */
  }
  if (key === "x" || key === "Delete" || key === "Backspace") {
    if (ev.metaKey || ev.ctrlKey) return;
    ev.preventDefault();
    void removeCell(selectedId);
  }
}

document.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape" && mode === "edit") {
    mode = "command";
    const art = cellsEl.querySelector(`[data-id="${selectedId}"]`);
    /** @type {HTMLElement | null} */ (document.activeElement)?.blur?.();
    art?.focus();
    return;
  }
  if (mode === "command") onCommandKey(ev);
});

btnMore.addEventListener("click", () => {
  const open = moreMenu.hidden;
  moreMenu.hidden = !open;
  btnMore.setAttribute("aria-expanded", open ? "true" : "false");
});

document.getElementById("btn-run-all").addEventListener("click", () => void runAll());
document.getElementById("btn-add-code").addEventListener("click", () => addCell("code"));
document.getElementById("btn-add-md").addEventListener("click", () => addCell("markdown"));
document.getElementById("btn-save").addEventListener("click", () => void persist(false));
document.getElementById("btn-reload").addEventListener("click", () => void load());
document.getElementById("btn-download").addEventListener("click", () => downloadIpynb());
document.getElementById("btn-restart").addEventListener("click", () => void restartKernel());
document.getElementById("btn-reset-doc").addEventListener("click", () => void resetToSample());

titleInput.addEventListener("input", () => {
  setTitle(doc, titleInput.value);
  markDirty();
});
titleInput.addEventListener("change", () => {
  titleInput.value = setTitle(doc, titleInput.value);
  markDirty();
});

void load();
