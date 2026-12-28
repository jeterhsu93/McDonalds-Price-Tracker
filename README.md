# 麥勾漲啦 V9 更新說明

## 本次更新
- 將價格紀錄日期與歷史調價事件日期合併到同一張圖表時間軸。
- 以紅色垂直虛線及標記顯示調價事件，旁邊標示公告調幅或「待核對」。
- 點擊圖表上的事件標記可開啟該事件來源網址。
- 調價事件不會被當成售價資料，也不會推算或製造缺少的價格點。
- 圖表讀取完整價格紀錄，不會因歷史紀錄表格的商品篩選而意外消失。
- 年份篩選會同時套用到圖表價格資料與調價事件。

## 安裝
將 `public/app.js`、`public/index.html` 覆蓋到原專案對應位置。無須修改資料庫或 `server.js`。

重新啟動：
```powershell
Ctrl + C
npm start
```

確認正常後提交：
```powershell
git add .
git commit -m "Integrate price records and event markers in timeline chart"
git push
```

## 資料口徑
價格折線只顯示有完整調價前後售價的紀錄。歷史公告事件以紅色標記顯示，不代表該日期的商品售價。點擊標記可開啟對應來源。
