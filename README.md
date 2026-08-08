# pg-notebook

**Python 筆記本**（以 **nbformat 4／`.ipynb` 相容**為目標）：Markdown＋code cell；在 [Playgrounds](https://play.samkuo.me/) 經場殼 **Pyodide**（`compute:python`）執行。

## 對齊 Jupyter 的部分

| 操作／指令 | 支援 |
| --- | --- |
| 文件格式 | 讀寫 **`.ipynb`**（nbformat 4）；下載／開啟 |
| `Shift+Enter` | 執行並往下一格 |
| `Ctrl/Cmd+Enter` | 執行（停在本格） |
| Esc／Enter | 指令模式／編輯模式 |
| `Y`／`M` | code／markdown |
| `A`／`B` | 上方／下方插入 code cell |
| `In [n]`／`Out[n]` | 有 |
| `%pip install …` | 映射到場殼允許套件 |
| matplotlib 圖 | 執行後擷取 open figures → PNG `display_data`（inline） |
| `%matplotlib` | 無操作（一律 Agg＋自動擷圖） |
| Restart Kernel | 清空共用 Pyodide 全域（與 dock REPL 共用） |
| Run All | 有 |

## 刻意不做（或僅部分）

- 完整 JupyterLab／經典 Notebook 伺服器、ipywidgets、完整 IPython magics
- 站端 Python kernel（一律瀏覽器 Pyodide）
- JavaScript cells（本刀不做）
- 互動後端（Tk／Qt）；僅靜態 PNG

與下方 **Python REPL 共用同一個 Pyodide kernel**（變數互通）。允許套件：`numpy`／`pandas`／`scipy`／`matplotlib`。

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

本機可編輯／匯入 `.ipynb`；執行需在遊樂場內。

## License

MIT
