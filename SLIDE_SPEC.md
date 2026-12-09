# md-deck 簡報格式與設計規範（Design & Format Specification）

本文件為 `md-deck` 專案的統一簡報製作規範，確保所有簡報在排版比例、視覺風格、目錄結構與跨平台（GitHub Pages / Obsidian）相容性上維持一致品質。

---

## 1. 目錄與檔案結構規範

每份獨立簡報皆以資料夾形式存放於 `decks/` 之下：

```text
decks/
├── index.json                  # 全站簡報目錄清單（必填）
├── _template/                  # 標準空白範本（可複製使用）
│   └── slides.md
└── <deck-id>/                  # 小寫英數字與連字號，例如 ai-workflow
    ├── slides.md               # 簡報主檔（建議固定命名 slides.md）
    └── assets/                 # 該簡報專用圖片與圖表（建議集中放置）
        └── diagram.png
```

### 命名規則
- **`<deck-id>`**：僅使用小寫英文、數字與 `-`（例如 `2026-q1-review`），將直接作為網址參數 `?deck=<deck-id>`。
- **登錄清單**：新增簡報後，於 `decks/index.json` 加入一筆記錄：
  ```json
  {
    "id": "2026-q1-review",
    "title": "2026 Q1 技術回顧",
    "entry": "./decks/2026-q1-review/slides.md"
  }
  ```

---

## 2. Frontmatter 標準設定

每份 `slides.md` 開頭皆應包含 YAML Frontmatter：

```yaml
---
title: 簡報標題（顯示於瀏覽器分頁與講者視圖）
theme: default        # 可選：default | dark | minimal | academic
ratio: 16:9           # 可選：16:9 | 16:10 | 4:3（預設 16:9）
transition: slide     # 可選：slide | fade | none（預設 slide）
---
```

---

## 3. 畫布比例與排版密度規範

### 邏輯畫布與安全邊距
| 比例 (`ratio`) | 邏輯解析度 | 內距 (`padding`) | 基準字級 |
| :--- | :--- | :--- | :--- |
| `16:9`（預設） | `1920 × 1080` | `84px 110px` | `38px` |
| `16:10` | `1920 × 1200` | `84px 110px` | `38px` |
| `4:3` | `1600 × 1200` | `84px 110px` | `38px` |

### 內容密度原則（防止文字溢出）
1. **一頁一重點**：每張投影片聚焦單一核心訊息。
2. **條列上限**：每頁建議 **3～5 點**，每點不超過 **2 行**（約 20～30 字）。
3. **程式碼區塊**：單頁程式碼建議不超過 **12 行**；支援在 fenced code block（```` ``` ````）內使用 `---`，不會誤觸分頁。
4. **圖片高度**：單張圖片最大高度受限於 `680px`，建議搭配簡短說明文字使用。

---

## 4. 語法與版面元件規範

### 分頁與標題層級
- **分頁符號**：使用獨立一行的 `---` 分隔投影片。
- **`# H1`**：僅用於「封面頁」或「章節轉場頁」。
- **`## H2`**：用於一般「內容頁」主標題。
- **`### H3`**：用於次級重點或欄位小標。

### 內建版面輔助類別（HTML Utility Classes）
在保持純 Markdown 可讀性的前提下，可使用以下標準容器進行進階排版：

1. **置中封面 / 金句頁（`.slide-center` + `.lead`）**
   ```html
   <div class="slide-center">

   # 簡報主標題

   <p class="lead">副標題或講者資訊 — 2026-12</p>

   </div>
   ```

2. **雙欄並排（`.cols-2`）**
   ```html
   <div class="cols-2">
   <div>

   ### 左欄標題
   - 重點 A
   - 重點 B

   </div>
   <div>

   ### 右欄標題
   - 重點 C
   - 重點 D

   </div>
   </div>
   ```

3. **重點強調框（`.callout`）**
   ```html
   <div class="callout">

   **核心結論**：一句話總結本頁關鍵洞見。

   </div>
   ```

> **注意**：HTML 容器標籤與內部 Markdown 之間請保留**一個空行**，以確保 `marked` 正確解析內部 Markdown 語法。

### 圖片語法（同時相容 Obsidian）
- **標準 Markdown**：`![圖片說明](assets/diagram.png)`
- **Obsidian WikiLink**：`![[diagram.png]]` 或指定寬度 `![[diagram.png|720]]`

### 講者備忘錄（Speaker Notes）
僅顯示於講者視圖（`P` 鍵），投影畫面自動隱藏：
- 單行 / 多行註解：`<!-- note: 這裡補充講者口語說明 -->`
- 區塊語法：在投影片最末段加上獨立一行 `???`，其後內容皆視為講者備忘錄。

---

## 5. 主題設計系統（Design Tokens）

| 主題 (`theme`) | 背景色 (`--slide-bg`) | 主文字色 | 強調色 (`--slide-accent`) | 字體風格 | 適用情境 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `default` | `#ffffff` | `#1e293b` | `#2563eb`（藍） | 無襯線現代體 | 產品發表、技術分享、一般簡報 |
| `dark` | `#0b1120` | `#e2e8f0` | `#38bdf8`（青藍） | 無襯線現代體 | 開發者大會、暗場投影、Demo 展示 |
| `minimal` | `#fafaf9` | `#292524` | `#ea580c`（暖橘） | 瑞士極簡風 | 設計提案、概念溝通、極簡文字 |
| `academic` | `#fffdf9` | `#1f2937` | `#1e3a5f`（深靛） | 襯線學術體 | 論文報告、教學課程、研究討論 |
