/** Notebook document helpers (version 1, Python-only). */

export function newId(prefix = "c") {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

export function emptyNotebook(title = "未命名筆記本") {
  return {
    version: 1,
    title,
    cells: [
      {
        id: newId(),
        kind: "md",
        source: `# ${title}\n\n新增 Markdown 或 Python cell 開始寫。`,
      },
      { id: newId(), kind: "code", source: "" },
    ],
  };
}

export function normalizeNotebook(raw) {
  if (!raw || typeof raw !== "object") return emptyNotebook();
  const title =
    typeof raw.title === "string" && raw.title.trim()
      ? raw.title.trim()
      : "未命名筆記本";
  const cells = Array.isArray(raw.cells) ? raw.cells : [];
  const normalized = cells
    .map((cell) => {
      if (!cell || typeof cell !== "object") return null;
      const kind = cell.kind === "md" ? "md" : "code";
      const id =
        typeof cell.id === "string" && cell.id.trim()
          ? cell.id.trim()
          : newId();
      const source = typeof cell.source === "string" ? cell.source : "";
      return { id, kind, source };
    })
    .filter(Boolean);
  return {
    version: 1,
    title,
    cells: normalized.length ? normalized : emptyNotebook(title).cells,
  };
}

export function cloneNotebook(doc) {
  return normalizeNotebook(JSON.parse(JSON.stringify(doc)));
}
