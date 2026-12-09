# 目錄式簡報管理說明

每一份獨立簡報都放在 `decks/<簡報名稱>/` 資料夾中，方便各自管理 Markdown 與圖片資源：

```text
decks/
├── index.json            # 簡報清單（供介面選單與 ?deck= 參數讀取）
└── demo/
    ├── slides.md         # 該簡報的 Markdown 主檔
    └── (其他圖片或素材)
```

## 新增單項簡報步驟

1. 在 `decks/` 下建立新資料夾（例如 `decks/ai-intro/`），放入 `slides.md` 與相關圖片。
2. 在 `decks/index.json` 新增一筆項目：
   ```json
   {
     "id": "ai-intro",
     "title": "AI 技術分享",
     "entry": "./decks/ai-intro/slides.md"
   }
   ```
3. 推送到 GitHub Pages 後，即可從右上角選單切換，或直接透過網址開啟：
   `https://<username>.github.io/md-deck/?deck=ai-intro`
