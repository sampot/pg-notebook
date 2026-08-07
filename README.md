# pg-notebook

**Python 筆記本**：Markdown ＋ code cell 的輕量文件；在 [Playgrounds](https://play.samkuo.me/) 經場殼 **Pyodide**（`compute:python`／`env.COMPUTE.runPython`）執行。

- **不是**完整 Jupyter（無 `.ipynb` 權威、無 kernel 協定）。
- 與下方 **Python REPL 共用同一個 Pyodide kernel**（變數互通）。
- 允許套件：`numpy`／`pandas`／`scipy`／`matplotlib`（場殼白名單）。
- 文件持久化：`env.KV`（鍵 `notebook:v1`）；範例種子為根目錄 `notebook.json`。

## 一鍵開

**[一鍵開 SAM](https://play.samkuo.me/?open=sampot%2Fpg-notebook&name=Python%20%E7%AD%86%E8%A8%98%E6%9C%AC)**

```
https://play.samkuo.me/?open=sampot/pg-notebook&name=Python 筆記本
```

開啟後請準入 **`compute:python`**。

## 試玩（本機）

```bash
npx --yes serve .
```

本機可編輯 UI；執行 Python 需在遊樂場內（functions → 場殼 compute）。

## License

MIT
