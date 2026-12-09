---
title: md-deck 簡報系統範例
theme: default
ratio: 16:9
transition: slide
---

# md-deck

**100% Client-side 零後端純靜態 Markdown 簡報**

- 推上 GitHub Pages 即開即用
- 支援目錄式多份簡報管理（`?deck=名稱` 直連）
- 支援 Obsidian 資料夾圖片與 `![[WikiLink]]`
- 完整支援簡報筆、講者視圖、單一 HTML 匯出與 PDF 列印

<!-- note: 歡迎使用 md-deck！按 P 可開啟雙螢幕講者視圖，按 F5 或 F 進入全螢幕。 -->

---

## 三種載入方式 + 目錄式簡報

1. **Repo 目錄式簡報**：將簡報放入 `decks/<名稱>/slides.md` 並登錄於 `decks/index.json`，即可透過 `?deck=<名稱>` 直接播放
2. **單一 `.md` 檔案**：點擊「開啟檔案」或直接拖曳進視窗（Chrome/Edge 支援存檔同步）
3. **整個資料夾**：點擊「開啟資料夾」或拖曳資料夾，自動建立本地圖片 `BlobURL` 對應表
4. **即時編輯器**：直接在左側編輯區輸入 Markdown，右側舞台即時預覽

???
這段是用 `???` 語法撰寫的講者備忘錄。
在投影畫面上不會顯示，只有講者視圖看得到！

---

## 語法與程式碼高亮

支援標準 GitHub Flavored Markdown 與 `highlight.js` 語法高亮：

```javascript
// 支援在程式碼區塊內使用 --- 而不誤觸分頁
function present(slides) {
  return slides.map((s, i) => `Slide ${i + 1}: ${s.title}`);
}
```

> 提示：也支援 Obsidian 圖片語法 `![[diagram.png]]` 或 `![[diagram.png|600]]`！

---

## 簡報筆與鍵盤快捷鍵

| 功能 | 對應按鍵 | 備註 |
| :--- | :--- | :--- |
| 下一頁 | `→`, `↓`, `Space`, `PageDown`, `Enter` | 相容所有簡報筆 |
| 上一頁 | `←`, `↑`, `PageUp`, `Backspace` | 相容所有簡報筆 |
| 全螢幕 | `F`, `F5` | 攔截 `F5` 防止重整 |
| 黑屏遮罩 | `B`, `.` | 相容簡報筆黑屏鍵 |
| 總覽 / 講者視圖 | `G` / `P` | 縮圖跳頁與雙螢幕同步 |

---

## 進階功能與離線部署

- **雙螢幕講者視圖 (`P`)**：透過 `BroadcastChannel` 即時同步當前頁、下一頁預覽、筆記與計時器
- **匯出單一 HTML**：將投影片、主題 CSS 與圖片轉 Base64 打包成單一離線檔
- **列印 / 匯出 PDF**：使用 `@media print` 自動分頁輸出
- **PWA 離線支援**：內建 `manifest.json` 與 Service Worker

<!-- note: 簡報結束，感謝聆聽！ -->
