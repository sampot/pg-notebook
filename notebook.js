/**
 * nbformat 4 helpers + migration from legacy pg-notebook v1 JSON.
 * Working model mirrors Jupyter: cells keep cell_type／source／outputs.
 */

export function newId(prefix = "c") {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

export function sourceToString(source) {
  if (typeof source === "string") return source;
  if (Array.isArray(source)) return source.join("");
  return "";
}

export function sourceToLines(source) {
  const text = sourceToString(source);
  if (!text) return [];
  const parts = text.split(/(?<=\n)/u);
  if (parts.length && !parts[parts.length - 1].endsWith("\n") && text.endsWith("\n")) {
    /* already split */
  }
  // Jupyter prefers array of lines ending with \n (except possibly last).
  if (!text.includes("\n")) return [text];
  const lines = [];
  let buf = "";
  for (let i = 0; i < text.length; i++) {
    buf += text[i];
    if (text[i] === "\n") {
      lines.push(buf);
      buf = "";
    }
  }
  if (buf) lines.push(buf);
  return lines.length ? lines : [""];
}

function defaultKernelspec() {
  return {
    display_name: "Python 3 (Pyodide)",
    language: "python",
    name: "python3",
  };
}

function defaultLanguageInfo() {
  return {
    name: "python",
    file_extension: ".py",
    mimetype: "text/x-python",
    pygments_lexer: "ipython3",
  };
}

export function emptyNotebook(title = "未命名筆記本") {
  return {
    nbformat: 4,
    nbformat_minor: 5,
    metadata: {
      kernelspec: defaultKernelspec(),
      language_info: defaultLanguageInfo(),
      sampot: { title },
    },
    cells: [
      {
        id: newId(),
        cell_type: "markdown",
        metadata: {},
        source: [`# ${title}\n`, "\n", "新增 Markdown 或 code cell 開始寫。\n"],
      },
      {
        id: newId(),
        cell_type: "code",
        metadata: {},
        execution_count: null,
        source: [],
        outputs: [],
      },
    ],
  };
}

function normalizeCell(raw) {
  if (!raw || typeof raw !== "object") return null;
  // Legacy v1
  if (raw.kind === "md" || raw.kind === "code") {
    const cell_type = raw.kind === "md" ? "markdown" : "code";
    const id =
      typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : newId();
    const source = sourceToLines(
      typeof raw.source === "string" ? raw.source : ""
    );
    if (cell_type === "code") {
      return {
        id,
        cell_type,
        metadata: {},
        execution_count: null,
        source,
        outputs: [],
      };
    }
    return { id, cell_type, metadata: {}, source };
  }

  const cell_type =
    raw.cell_type === "markdown" || raw.cell_type === "raw"
      ? raw.cell_type
      : "code";
  const id =
    typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : newId();
  const source = sourceToLines(raw.source);
  const metadata =
    raw.metadata && typeof raw.metadata === "object" ? { ...raw.metadata } : {};

  if (cell_type === "code") {
    const outputs = Array.isArray(raw.outputs) ? raw.outputs : [];
    const execution_count =
      typeof raw.execution_count === "number" ? raw.execution_count : null;
    return { id, cell_type, metadata, execution_count, source, outputs };
  }
  return { id, cell_type, metadata, source };
}

/** Accept nbformat 4 or legacy { version:1, title, cells }. */
export function normalizeNotebook(raw) {
  if (!raw || typeof raw !== "object") return emptyNotebook();

  // Legacy v1
  if (Number(raw.version) === 1 && Array.isArray(raw.cells)) {
    const title =
      typeof raw.title === "string" && raw.title.trim()
        ? raw.title.trim()
        : "未命名筆記本";
    const cells = raw.cells.map(normalizeCell).filter(Boolean);
    return {
      nbformat: 4,
      nbformat_minor: 5,
      metadata: {
        kernelspec: defaultKernelspec(),
        language_info: defaultLanguageInfo(),
        sampot: { title },
      },
      cells: cells.length ? cells : emptyNotebook(title).cells,
    };
  }

  const title =
    (raw.metadata?.sampot &&
      typeof raw.metadata.sampot.title === "string" &&
      raw.metadata.sampot.title.trim()) ||
    (typeof raw.metadata?.title === "string" && raw.metadata.title.trim()) ||
    "未命名筆記本";

  const cells = (Array.isArray(raw.cells) ? raw.cells : [])
    .map(normalizeCell)
    .filter(Boolean);

  return {
    nbformat: 4,
    nbformat_minor:
      typeof raw.nbformat_minor === "number" ? raw.nbformat_minor : 5,
    metadata: {
      kernelspec: raw.metadata?.kernelspec || defaultKernelspec(),
      language_info: raw.metadata?.language_info || defaultLanguageInfo(),
      ...(raw.metadata && typeof raw.metadata === "object"
        ? Object.fromEntries(
            Object.entries(raw.metadata).filter(
              ([k]) => k !== "kernelspec" && k !== "language_info"
            )
          )
        : {}),
      sampot: {
        ...(raw.metadata?.sampot && typeof raw.metadata.sampot === "object"
          ? raw.metadata.sampot
          : {}),
        title,
      },
    },
    cells: cells.length ? cells : emptyNotebook(title).cells,
  };
}

export function getTitle(nb) {
  const t = nb?.metadata?.sampot?.title;
  return typeof t === "string" && t.trim() ? t.trim() : "未命名筆記本";
}

export function setTitle(nb, title) {
  const t = String(title || "").trim() || "未命名筆記本";
  if (!nb.metadata) nb.metadata = {};
  if (!nb.metadata.sampot) nb.metadata.sampot = {};
  nb.metadata.sampot.title = t;
  return t;
}

export function cellSource(cell) {
  return sourceToString(cell?.source);
}

export function setCellSource(cell, text) {
  cell.source = sourceToLines(text);
}

export function cloneNotebook(doc) {
  return normalizeNotebook(JSON.parse(JSON.stringify(doc)));
}

export function isIpynb(value) {
  return (
    value &&
    typeof value === "object" &&
    Number(value.nbformat) === 4 &&
    Array.isArray(value.cells)
  );
}

/** Serialize for download / KV (canonical nbformat). */
export function toIpynbJson(nb, pretty = true) {
  const doc = normalizeNotebook(nb);
  const out = {
    nbformat: 4,
    nbformat_minor: doc.nbformat_minor ?? 5,
    metadata: doc.metadata,
    cells: doc.cells.map((c) => {
      if (c.cell_type === "code") {
        return {
          cell_type: "code",
          id: c.id,
          metadata: c.metadata || {},
          execution_count: c.execution_count ?? null,
          source: c.source,
          outputs: Array.isArray(c.outputs) ? c.outputs : [],
        };
      }
      return {
        cell_type: c.cell_type,
        id: c.id,
        metadata: c.metadata || {},
        source: c.source,
      };
    }),
  };
  return pretty ? JSON.stringify(out, null, 1) : JSON.stringify(out);
}

/**
 * Parse Jupyter line magics we support before sending code to Pyodide.
 * @returns {{ code: string, packages: string[], messages: string[] }}
 */
export function stripSupportedMagics(source) {
  const lines = String(source || "").split("\n");
  const kept = [];
  const packages = [];
  const messages = [];
  const seen = new Set();

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith("%pip")) {
      const rest = trimmed.slice(4).trim();
      const m = rest.match(/^install\b(.*)$/iu);
      if (!m) {
        messages.push("用法：%pip install numpy pandas");
        continue;
      }
      const names = m[1]
        .split(/[\s,，]+/u)
        .map((s) => s.trim())
        .filter(Boolean);
      for (const name of names) {
        const key = name.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        packages.push(key);
      }
      continue;
    }
    if (trimmed.startsWith("%matplotlib")) {
      // Figures are captured as PNG after each run (Agg); magic is a no-op.
      continue;
    }
    if (trimmed.startsWith("%%")) {
      messages.push(`不支援 cell magic：${trimmed.split(/\s+/u)[0]}`);
      continue;
    }
    if (trimmed.startsWith("%") && !trimmed.startsWith("%pip")) {
      messages.push(`不支援 magic：${trimmed.split(/\s+/u)[0]}`);
      continue;
    }
    kept.push(line);
  }

  return { code: kept.join("\n"), packages, messages };
}

/** Build nbformat outputs from a runPython result (+ optional PNG base64 list). */
export function outputsFromRunResult(data, execution_count) {
  const outputs = [];
  if (data?.error) {
    outputs.push({
      output_type: "error",
      ename: "Error",
      evalue: String(data.error),
      traceback: [String(data.error)],
    });
    return outputs;
  }
  if (data?.stdout) {
    outputs.push({
      output_type: "stream",
      name: "stdout",
      text: sourceToLines(data.stdout.endsWith("\n") ? data.stdout : `${data.stdout}\n`),
    });
  }
  if (data?.stderr) {
    outputs.push({
      output_type: "stream",
      name: "stderr",
      text: sourceToLines(data.stderr.endsWith("\n") ? data.stderr : `${data.stderr}\n`),
    });
  }
  const images = Array.isArray(data?.images) ? data.images : [];
  for (const b64 of images) {
    if (typeof b64 !== "string" || !b64.trim()) continue;
    outputs.push({
      output_type: "display_data",
      data: {
        "image/png": b64.replace(/\s+/gu, ""),
        "text/plain": sourceToLines("<Figure>\n"),
      },
      metadata: {},
    });
  }
  if (data?.result != null && data.result !== "") {
    outputs.push({
      output_type: "execute_result",
      execution_count: execution_count ?? null,
      data: { "text/plain": sourceToLines(String(data.result)) },
      metadata: {},
    });
  }
  return outputs;
}

/** Whether outputs contain anything to show (text or image). */
export function outputsNonEmpty(outputs) {
  if (!Array.isArray(outputs) || !outputs.length) return false;
  for (const o of outputs) {
    if (!o || typeof o !== "object") continue;
    if (o.output_type === "display_data" && o.data?.["image/png"]) return true;
    if (o.output_type === "stream" && sourceToString(o.text).trim()) return true;
    if (
      (o.output_type === "execute_result" || o.output_type === "display_data") &&
      sourceToString(o.data?.["text/plain"]).trim() &&
      sourceToString(o.data?.["text/plain"]).trim() !== "<Figure>"
    ) {
      return true;
    }
    if (o.output_type === "error") return true;
  }
  return false;
}

export function formatOutputsText(outputs) {
  if (!Array.isArray(outputs) || !outputs.length) return "";
  const parts = [];
  for (const o of outputs) {
    if (!o || typeof o !== "object") continue;
    if (o.output_type === "stream") {
      parts.push(sourceToString(o.text).replace(/\n$/u, ""));
    } else if (o.output_type === "execute_result") {
      const plain = o.data?.["text/plain"];
      parts.push(sourceToString(plain).replace(/\n$/u, ""));
    } else if (o.output_type === "display_data") {
      if (o.data?.["image/png"]) continue;
      const plain = o.data?.["text/plain"];
      const t = sourceToString(plain).replace(/\n$/u, "");
      if (t && t !== "<Figure>") parts.push(t);
    } else if (o.output_type === "error") {
      const tb = Array.isArray(o.traceback) ? o.traceback.join("\n") : "";
      parts.push(tb || `${o.ename || "Error"}: ${o.evalue || ""}`);
    }
  }
  return parts.filter(Boolean).join("\n");
}

/** Render nbformat outputs into a container (text + PNG). */
export function renderOutputsHtml(outputs, outputPre, mediaHost) {
  outputPre.textContent = "";
  mediaHost.replaceChildren();
  if (!Array.isArray(outputs)) return;

  const textBits = [];
  for (const o of outputs) {
    if (!o || typeof o !== "object") continue;
    if (o.output_type === "stream") {
      textBits.push(sourceToString(o.text).replace(/\n$/u, ""));
    } else if (o.output_type === "execute_result") {
      textBits.push(sourceToString(o.data?.["text/plain"]).replace(/\n$/u, ""));
    } else if (o.output_type === "error") {
      const tb = Array.isArray(o.traceback) ? o.traceback.join("\n") : "";
      textBits.push(tb || `${o.ename || "Error"}: ${o.evalue || ""}`);
      outputPre.classList.add("err");
    } else if (o.output_type === "display_data" && o.data?.["image/png"]) {
      const img = document.createElement("img");
      img.className = "plot";
      img.alt = "matplotlib figure";
      img.src = `data:image/png;base64,${String(o.data["image/png"]).replace(/\s+/gu, "")}`;
      mediaHost.appendChild(img);
    }
  }
  const text = textBits.filter(Boolean).join("\n");
  if (text) outputPre.textContent = text;
  else if (!mediaHost.childNodes.length) outputPre.textContent = "";
}
