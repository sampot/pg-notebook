/**
 * pg-notebook → env.COMPUTE.runPython（compute:python）＋ env.KV 存 .ipynb。
 */

const NOTEBOOK_KV_KEY = "notebook:ipynb";
const NOTEBOOK_KV_LEGACY = "notebook:v1";
const DEFAULT_NOTEBOOK_PATH = "notebook.ipynb";

const ALLOWED_PACKAGES = new Set([
  "numpy",
  "pandas",
  "scipy",
  "matplotlib",
]);

const KERNEL_RESET_CODE = `
# Best-effort kernel clear (shared Pyodide with dock REPL)
_keep = {
    "__name__", "__doc__", "__package__", "__loader__", "__spec__",
    "__builtins__", "In", "Out", "get_ipython",
}
for _k in list(globals()):
    if _k not in _keep and not _k.startswith("_"):
        del globals()[_k]
del _k, _keep
`.trim();

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

function error(message, status = 400, code = "bad_request") {
  return json({ error: message, code }, status);
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

function apiSubpath(pathname) {
  const marker = "/api";
  const idx = pathname.indexOf(marker);
  if (idx < 0) return pathname || "/";
  return pathname.slice(idx + marker.length) || "/";
}

function computeError(e) {
  const code =
    e && typeof e === "object" && "code" in e ? String(e.code) : "error";
  const status =
    code === "capability_not_granted" ||
    code === "binding_unavailable" ||
    code === "host_unavailable"
      ? 403
      : code === "timeout" || code === "cancelled"
        ? 408
        : code === "too_large" || code === "bad_path"
          ? 400
          : 500;
  return error(e instanceof Error ? e.message : String(e), status, code);
}

function pickPythonRunner(env) {
  if (env?.COMPUTE && typeof env.COMPUTE.runPython === "function") {
    return env.COMPUTE;
  }
  if (env?.HOST && typeof env.HOST.runPython === "function") {
    return env.HOST;
  }
  return null;
}

function requireCompute(env) {
  const compute = pickPythonRunner(env);
  if (!compute) {
    throw Object.assign(
      new Error(
        "Python 執行不可用——請準入 compute:python（同意環境能力後再試）"
      ),
      { code: "binding_unavailable" }
    );
  }
  return compute;
}

function normalizePackages(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (const item of raw) {
    const name = String(item || "")
      .trim()
      .toLowerCase();
    if (!name || seen.has(name)) continue;
    if (!ALLOWED_PACKAGES.has(name)) {
      throw Object.assign(
        new Error(
          `套件「${name}」不在允許清單（numpy／pandas／scipy／matplotlib）`
        ),
        { code: "bad_path" }
      );
    }
    seen.add(name);
    out.push(name);
  }
  return out;
}

function isIpynb(value) {
  return (
    value &&
    typeof value === "object" &&
    Number(value.nbformat) === 4 &&
    Array.isArray(value.cells)
  );
}

function isLegacyV1(value) {
  return (
    value &&
    typeof value === "object" &&
    Number(value.version) === 1 &&
    Array.isArray(value.cells)
  );
}

async function loadDefaultNotebook(env) {
  if (env?.KV && typeof env.KV.get === "function") {
    for (const key of [NOTEBOOK_KV_KEY, NOTEBOOK_KV_LEGACY]) {
      const raw = await env.KV.get(key);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw);
        if (isIpynb(parsed) || isLegacyV1(parsed)) {
          return { doc: parsed, source: "kv", key };
        }
      } catch {
        /* ignore */
      }
    }
  }
  return {
    doc: null,
    source: "default",
    seedHint: DEFAULT_NOTEBOOK_PATH,
  };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = apiSubpath(url.pathname);
    const method = request.method.toUpperCase();

    try {
      if (method === "GET" && (path === "/" || path === "/meta")) {
        const runner = pickPythonRunner(env);
        return json({
          ok: true,
          name: "pg-notebook",
          format: "nbformat4",
          python: Boolean(runner),
          hasCompute: Boolean(env?.COMPUTE),
          hasHost: Boolean(env?.HOST),
          allowedPackages: [...ALLOWED_PACKAGES],
          shortcuts: [
            "Shift+Enter 執行並往下",
            "Ctrl/Cmd+Enter 執行",
            "Esc 離開編輯",
          ],
          magics: ["%pip install …"],
          note: "nbformat 4／.ipynb 相容；與場殼 Python REPL 共用 Pyodide kernel",
        });
      }

      if (method === "GET" && path === "/notebook") {
        const loaded = await loadDefaultNotebook(env);
        return json(loaded);
      }

      if (method === "PUT" && path === "/notebook") {
        const body = await readJson(request);
        const doc = body?.doc ?? body;
        if (!isIpynb(doc) && !isLegacyV1(doc)) {
          return error("無效的筆記本（需 nbformat 4 或 legacy version:1）");
        }
        if (!env?.KV || typeof env.KV.put !== "function") {
          return error("env.KV 不可用，無法持久化", 503, "kv_unavailable");
        }
        const text = JSON.stringify(doc);
        if (text.length > 2_500_000) {
          return error("筆記本過大", 413, "too_large");
        }
        await env.KV.put(NOTEBOOK_KV_KEY, text);
        return json({ ok: true, bytes: text.length, format: "nbformat4" });
      }

      if (method === "POST" && path === "/run") {
        const body = await readJson(request);
        const code = typeof body?.code === "string" ? body.code : "";
        if (!code.trim()) return error("需要非空 code", 400, "bad_path");
        if (code.length > 100_000) {
          return error("程式碼過長（上限 100000 字元）", 400, "too_large");
        }
        let packages;
        try {
          packages = normalizePackages(body?.packages);
        } catch (e) {
          return computeError(e);
        }
        const timeoutMs =
          typeof body?.timeoutMs === "number" && Number.isFinite(body.timeoutMs)
            ? body.timeoutMs
            : undefined;
        const compute = requireCompute(env);
        const result = await compute.runPython({
          code,
          packages: packages.length ? packages : undefined,
          timeoutMs,
        });
        return json({
          ok: true,
          stdout: result?.stdout ?? "",
          stderr: result?.stderr ?? "",
          result: result?.result,
          packages: result?.packages ?? packages,
          pyodideVersion: result?.pyodideVersion,
        });
      }

      if (method === "POST" && path === "/kernel/restart") {
        const compute = requireCompute(env);
        await compute.runPython({ code: KERNEL_RESET_CODE, timeoutMs: 30_000 });
        return json({
          ok: true,
          note: "已嘗試清空使用者全域（與 dock Python REPL 共用同一 kernel）",
        });
      }

      return error("not found", 404, "not_found");
    } catch (e) {
      return computeError(e);
    }
  },
};
