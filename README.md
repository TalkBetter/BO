# 邱老師黑板

用手機拍下黑板上手寫的數字表格，例如成績表，網頁就會把它變成可以編輯、複製的表格。

網址：https://talkbetter.github.io/BO/

## 怎麼用

1. 按「拍照辨識」，手機會打開後鏡頭。也可以按「從相簿選」挑一張已經拍好的照片。
2. 大約 15 秒後會顯示結果。三個 AI 模型各讀一次，再逐格比對：
   - **白色**：三個模型讀到一樣
   - **黃色**：兩個一樣、一個不同，或只有部分模型讀到，請看一眼
   - **紅色**：答案都不同，請確認
   - **藍色**：老師已修改
3. 點任一格，可以看到各模型的讀法，並修改數字。
4. 按「複製表格」，可以直接貼到 Excel 或 Google 試算表。

## 架構

- **網頁**：這個 repo，放在 GitHub Pages 上，只有 HTML、CSS、JS 三個檔案。
- **辨識 API**：Cloudflare Worker `blackboard-ocr`，原始碼不在這個 repo。它會同時呼叫 Workers AI 上的三個視覺模型，再逐格多數決：
  - `@cf/meta/llama-4-scout-17b-16e-instruct`
  - `@cf/qwen/qwen3.8-27b`
  - `@cf/google/gemma-4-26b-a4b-it`
- 照片送出前，會在手機上先縮小到長邊 2000 px。

## 費用與限制

- 每張照片約 300 neurons，約 US$0.003。
- Cloudflare 每天免費 10,000 neurons，API 也設了每天最多 30 張，所以不會產生費用。
- 每日額度在台灣時間早上 8 點重置。

## 本機測試

```
python -m http.server 5500
```

打開 `http://localhost:5500/?api=http://127.0.0.1:8787`，並在 API 那邊同時執行 `wrangler dev`。
