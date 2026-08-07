import { renderMarkdown } from "./markdown.js";
import {
  cloneNotebook,
  emptyNotebook,
  newId,
  normalizeNotebook,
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

/** @type {ReturnType<typeof normalizeNotebook>} */
let doc = emptyNotebook();
/** @type {Map<string, { stdout?: string, stderr?: string, result?: string, error?: string }>} */
const outputs = new Map();
/** @type {Set<string>} md cells in edit mode */
const mdEdit = new Set();
let dirty = false;
let running = false;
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
  doc.title = titleInput.value.trim() || "未命名筆記本";
  try {
    await api("/api/notebook", {
      method: "PUT",
      body: JSON.stringify({ doc }),
    });
    dirty = false;
    if (!silent) setStatus("已儲存", "ok");
  } catch (e) {
    if (!silent) {
      setStatus(e instanceof Error ? e.message : String(e), "err");
    }
  }
}

function formatOutput(out) {
  if (!out) return "";
  if (out.error) return out.error;
  const parts = [];
  if (out.stdout) parts.push(out.stdout.replace(/\n$/u, ""));
  if (out.stderr) parts.push(out.stderr.replace(/\n$/u, ""));
  if (out.result != null && out.result !== "") {
    parts.push(`⟹ ${out.result}`);
  }
  return parts.filter(Boolean).join("\n") || "(無輸出)";
}

function render() {
  titleInput.value = doc.title;
  cellsEl.replaceChildren();

  doc.cells.forEach((cell, index) => {
    const node = /** @type {HTMLElement} */ (
      tpl.content.firstElementChild.cloneNode(true)
    );
    node.dataset.id = cell.id;
    node.dataset.kind = cell.kind;

    const label = node.querySelector(".cell-label");
    const source = /** @type {HTMLTextAreaElement} */ (
      node.querySelector(".source")
    );
    const mdPreview = /** @type {HTMLElement} */ (
      node.querySelector(".md-preview")
    );
    const output = /** @type {HTMLElement} */ (node.querySelector(".output"));
    const btnRun = /** @type {HTMLButtonElement} */ (
      node.querySelector(".btn-run")
    );
    const btnEditMd = /** @type {HTMLButtonElement} */ (
      node.querySelector(".btn-edit-md")
    );
    const btnPreviewMd = /** @type {HTMLButtonElement} */ (
      node.querySelector(".btn-preview-md")
    );

    label.textContent = cell.kind === "md" ? "Markdown" : `Python · ${index + 1}`;
    source.value = cell.source;

    if (cell.kind === "md") {
      btnRun.hidden = true;
      const editing = mdEdit.has(cell.id);
      btnEditMd.hidden = editing;
      btnPreviewMd.hidden = !editing;
      source.hidden = !editing;
      mdPreview.hidden = editing;
      if (!editing) {
        mdPreview.innerHTML = renderMarkdown(cell.source);
      }
    } else {
      btnEditMd.hidden = true;
      btnPreviewMd.hidden = true;
      mdPreview.hidden = true;
      const out = outputs.get(cell.id);
      if (out) {
        output.hidden = false;
        output.textContent = formatOutput(out);
        output.classList.toggle("err", Boolean(out.error));
      } else {
        output.hidden = true;
      }
    }

    source.addEventListener("input", () => {
      cell.source = source.value;
      markDirty();
    });

    btnRun.addEventListener("click", () => void runCell(cell.id));
    btnEditMd.addEventListener("click", () => {
      mdEdit.add(cell.id);
      render();
    });
    btnPreviewMd.addEventListener("click", () => {
      mdEdit.delete(cell.id);
      render();
    });
    node.querySelector(".btn-up")?.addEventListener("click", () => moveCell(cell.id, -1));
    node.querySelector(".btn-down")?.addEventListener("click", () => moveCell(cell.id, 1));
    node.querySelector(".btn-del")?.addEventListener("click", () => void removeCell(cell.id));

    cellsEl.appendChild(node);
  });
}

function moveCell(id, delta) {
  const i = doc.cells.findIndex((c) => c.id === id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= doc.cells.length) return;
  const [item] = doc.cells.splice(i, 1);
  doc.cells.splice(j, 0, item);
  markDirty();
  render();
}

async function removeCell(id) {
  if (doc.cells.length <= 1) {
    setStatus("至少保留一格", "err");
    return;
  }
  const ok = await askConfirm("刪除 cell？", "刪除後無法復原（可重新載入上次儲存）。");
  if (!ok) return;
  doc.cells = doc.cells.filter((c) => c.id !== id);
  outputs.delete(id);
  mdEdit.delete(id);
  markDirty();
  render();
}

function addCell(kind) {
  const cell = {
    id: newId(),
    kind,
    source: kind === "md" ? "### 新段落\n" : "",
  };
  doc.cells.push(cell);
  if (kind === "md") mdEdit.add(cell.id);
  markDirty();
  render();
  const el = cellsEl.querySelector(`[data-id="${cell.id}"] .source`);
  el?.focus();
}

async function runCell(id, { quiet = false } = {}) {
  const cell = doc.cells.find((c) => c.id === id);
  if (!cell || cell.kind !== "code") return true;
  if (!cell.source.trim()) {
    outputs.set(id, { error: "(空 cell)" });
    render();
    return true;
  }

  const node = cellsEl.querySelector(`[data-id="${id}"]`);
  node?.classList.add("running");
  if (!quiet) setStatus("執行中…");

  try {
    const data = await api("/api/run", {
      method: "POST",
      body: JSON.stringify({ code: cell.source }),
    });
    outputs.set(id, {
      stdout: data.stdout,
      stderr: data.stderr,
      result: data.result,
    });
    if (!quiet) {
      setStatus(
        data.pyodideVersion
          ? `就緒 · Pyodide ${data.pyodideVersion}`
          : "就緒",
        "ok"
      );
      setHint("");
    }
    return true;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const code = e && typeof e === "object" && "code" in e ? e.code : "";
    outputs.set(id, { error: msg });
    if (
      code === "binding_unavailable" ||
      code === "capability_not_granted" ||
      /準入|compute:python/u.test(msg)
    ) {
      setHint(
        "需要準入 compute:python。請在場殼同意環境能力後再執行；本筆記本與下方 Python REPL 共用同一個 Pyodide kernel。"
      );
    }
    if (!quiet) setStatus(msg, "err");
    return false;
  } finally {
    node?.classList.remove("running");
    render();
  }
}

async function runAll() {
  if (running) return;
  running = true;
  syncChrome();
  setStatus("全部執行中…");
  try {
    for (const cell of doc.cells) {
      if (cell.kind !== "code") continue;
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
  }
}

function syncChrome() {
  const busy = running;
  document.getElementById("btn-run-all").disabled = busy;
  document.getElementById("btn-add-code").disabled = busy;
  document.getElementById("btn-add-md").disabled = busy;
}

async function loadSeedFile() {
  try {
    const res = await fetch("./notebook.json", { cache: "no-store" });
    if (!res.ok) return null;
    return normalizeNotebook(await res.json());
  } catch {
    return null;
  }
}

async function load() {
  setStatus("載入中…");
  try {
    const meta = await api("/api/meta");
    if (!meta.python) {
      setHint(
        "尚未準入 compute:python——仍可編輯與儲存。請在場殼對話框按「同意準入」；若已同意仍失敗，重新整理後再試。"
      );
    } else {
      setHint("與場殼 Python REPL 共用 Pyodide kernel（變數會互通）。");
    }

    const payload = await api("/api/notebook");
    let next = normalizeNotebook(payload.doc);
    let seeded = false;
    if (payload.source === "default") {
      const seed = await loadSeedFile();
      if (seed) {
        next = seed;
        seeded = true;
      }
    }
    doc = next;
    outputs.clear();
    mdEdit.clear();
    render();
    if (seeded) {
      await persist(true);
    } else {
      dirty = false;
    }
    setStatus(meta.python ? "就緒" : "就緒（待準入 Python）", "ok");
  } catch (e) {
    const seed = await loadSeedFile();
    doc = seed || emptyNotebook();
    render();
    setStatus(
      e instanceof Error
        ? `${e.message}（已載入本機範例；執行需在遊樂場開啟）`
        : "載入失敗",
      "err"
    );
    setHint(
      "請用 Playgrounds 一鍵開本 SAM，並準入 compute:python，才能經場殼執行 Python。"
    );
  }
}

async function resetToSample() {
  const ok = await askConfirm(
    "還原範例？",
    "會覆蓋目前筆記本內容（含未儲存變更），並寫回儲存。"
  );
  if (!ok) return;
  const seed = await loadSeedFile();
  doc = seed ? cloneNotebook(seed) : emptyNotebook("範例筆記本");
  outputs.clear();
  mdEdit.clear();
  render();
  await persist(false);
}

btnMore.addEventListener("click", () => {
  const open = moreMenu.hidden;
  moreMenu.hidden = !open;
  btnMore.setAttribute("aria-expanded", open ? "true" : "false");
});

document.getElementById("btn-run-all").addEventListener("click", () => void runAll());
document.getElementById("btn-add-code").addEventListener("click", () => addCell("code"));
document.getElementById("btn-add-md").addEventListener("click", () => addCell("md"));
document.getElementById("btn-save").addEventListener("click", () => void persist(false));
document.getElementById("btn-reload").addEventListener("click", () => void load());
document.getElementById("btn-reset-doc").addEventListener("click", () => void resetToSample());

titleInput.addEventListener("input", () => {
  doc.title = titleInput.value;
  markDirty();
});

titleInput.addEventListener("change", () => {
  doc.title = titleInput.value.trim() || "未命名筆記本";
  titleInput.value = doc.title;
  markDirty();
});

void load();
