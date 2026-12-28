const express = require("express");
const sqlite3 = require("sqlite3").verbose();
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const db = new sqlite3.Database(path.join(__dirname, "mcprice.db"));

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

function addColumnIfMissing(table, column, definition) {
  db.all(`PRAGMA table_info(${table})`, (err, columns) => {
    if (err) return console.error(err.message);
    if (!columns.some(col => col.name === column)) {
      db.run(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`, error => {
        if (error) console.error(`無法新增欄位 ${table}.${column}:`, error.message);
      });
    }
  });
}

function isValidHttpUrl(value) {
  if (!value) return true;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

db.serialize(() => {
  db.run(`CREATE TABLE IF NOT EXISTS price_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product TEXT NOT NULL,
    record_date TEXT NOT NULL,
    old_price REAL NOT NULL,
    new_price REAL NOT NULL,
    store TEXT DEFAULT '台灣麥當勞',
    price_type TEXT DEFAULT '官方調價',
    source_url TEXT DEFAULT '',
    note TEXT DEFAULT '',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    category TEXT DEFAULT '餐點',
    specification TEXT DEFAULT ''
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS price_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_date TEXT NOT NULL,
    product TEXT NOT NULL,
    event_type TEXT NOT NULL DEFAULT '調漲',
    amount REAL,
    amount_label TEXT DEFAULT '',
    detail TEXT NOT NULL,
    source_name TEXT NOT NULL,
    source_url TEXT NOT NULL,
    verification_status TEXT NOT NULL DEFAULT '公告已確認',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(event_date, product, source_url, detail)
  )`);

  // 相容已經建立的舊資料庫：補上商品規格欄位，不刪除既有紀錄。
  addColumnIfMissing("products", "specification", "TEXT DEFAULT ''");

  const products = [
    ["大薯", "點心", "薯條大份；以官方公告品項名稱為準"],
    ["小杯玉米湯", "湯品", "小杯；容量依公告或當期菜單標示"],
    ["超值全餐（固定組合待指定）", "套餐", "需先指定固定主餐與套餐組合，才可進行跨年比較"]
  ];
  const productStmt = db.prepare(
    "INSERT OR IGNORE INTO products (name, category, specification) VALUES (?, ?, ?)"
  );
  products.forEach(item => productStmt.run(item));
  productStmt.finalize();

  // 可追溯的歷史調價事件。這些是「事件資料」，不是完整售價序列。
  const events = [
    ["2021-11-24", "小杯玉米湯", "調漲", 7, "+7 元", "小杯玉米湯單點價格調升 7 元。", "台灣麥當勞官方公告（2021/11/18）", "https://www.mcdonalds.com/tw/zh-tw/newsroom/2021/20211118.html", "官方公告已確認"],
    ["2022-12-21", "大薯", "調漲", 7, "+7 元", "大薯單點價格調升 7 元。", "台灣麥當勞官方公告（2022/12/15）", "https://www.mcdonalds.com/tw/zh-tw/newsroom/2022/20221215.html", "官方公告已確認"],
    ["2022-12-21", "超值全餐（固定組合待指定）", "調漲", 10, "+10 元", "超值全餐等套餐價格調升 10 元；不同主餐組合仍須分開核對。", "台灣麥當勞官方公告（2022/12/15）", "https://www.mcdonalds.com/tw/zh-tw/newsroom/2022/20221215.html", "官方公告已確認；套餐組合待固定"],
    ["2023-12-20", "大薯", "調漲", null, "個別幅度待核對", "2023/12/20 部分點心調漲 1–6 元；此事件先標記為待核對個別商品價差，不納入精確金額統計。", "台灣連鎖暨加盟協會整理（2023/12/14）", "https://www.tcfa.org.tw/announce_detail.asp?id=9207050", "部分品項調幅已報導；大薯個別金額待核對"],
    ["2024-11-20", "小杯玉米湯", "調漲", 2, "+2 元", "玉米湯（小）調漲 2 元。", "中央社（2024/11/18）", "https://www.cna.com.tw/news/ahel/202411180200.aspx", "報導已確認"],
    ["2026-05-27", "小杯玉米湯", "調漲", 3, "+3 元", "玉米湯（小／大）調漲 3 元。", "中央社（2026/05/19）", "https://www.cna.com.tw/news/ahel/202605190177.aspx", "報導已確認"],
    ["2026-05-27", "超值全餐（固定組合待指定）", "調漲", 5, "+5 元", "部分超值全餐套餐調漲 5 元；不是所有套餐組合都適用。", "中央社（2026/05/19）", "https://www.cna.com.tw/news/ahel/202605190177.aspx", "報導已確認；僅部分套餐"]
  ];
  const eventStmt = db.prepare(`INSERT OR IGNORE INTO price_events
    (event_date, product, event_type, amount, amount_label, detail, source_name, source_url, verification_status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  events.forEach(event => eventStmt.run(event));
  eventStmt.finalize();

  // 舊資料庫中已存在的商品，補上預設分類與規格說明。
  db.run(`UPDATE products SET category='點心', specification='薯條大份；以官方公告品項名稱為準' WHERE name='大薯' AND (specification IS NULL OR specification='')`);
  db.run(`UPDATE products SET category='湯品', specification='小杯；容量依公告或當期菜單標示' WHERE name='小杯玉米湯' AND (specification IS NULL OR specification='')`);
  db.run(`UPDATE products SET category='套餐', specification='需先指定固定主餐與套餐組合，才可進行跨年比較' WHERE name LIKE '超值全餐%' AND (specification IS NULL OR specification='')`);

  db.get("SELECT COUNT(*) AS count FROM price_records", (err, row) => {
    if (err || !row || row.count > 0) return;
    const demo = [
      ["大薯", "2022-12-21", 65, 72, "官方調價", "", "示範資料：請以官方公告核對實際品項價格"],
      ["小杯玉米湯", "2021-11-24", 33, 40, "官方調價", "", "示範資料：請以官方公告核對實際品項價格"],
      ["超值全餐（固定組合待指定）", "2022-12-21", 139, 149, "官方調價", "", "示範資料：套餐組合及價格需再核對"]
    ];
    const stmt = db.prepare(`INSERT INTO price_records
      (product, record_date, old_price, new_price, price_type, source_url, note)
      VALUES (?, ?, ?, ?, ?, ?, ?)`);
    demo.forEach(item => stmt.run(item));
    stmt.finalize();
  });
});

app.get("/api/products", (req, res) => {
  db.all("SELECT * FROM products ORDER BY id", [], (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(rows);
  });
});

app.get("/api/events", (req, res) => {
  const { product, year } = req.query;
  const conditions = [];
  const params = [];
  if (product) { conditions.push("product = ?"); params.push(product); }
  if (year) { conditions.push("substr(event_date, 1, 4) = ?"); params.push(String(year)); }
  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  db.all(`SELECT * FROM price_events ${where} ORDER BY event_date DESC, id DESC`, params, (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(rows);
  });
});

app.get("/api/records", (req, res) => {
  const { product, year } = req.query;
  const conditions = [];
  const params = [];
  if (product) { conditions.push("product = ?"); params.push(product); }
  if (year) { conditions.push("substr(record_date, 1, 4) = ?"); params.push(String(year)); }
  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  db.all(`SELECT * FROM price_records ${where} ORDER BY record_date DESC, id DESC`, params, (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(rows);
  });
});

app.post("/api/records", (req, res) => {
  const { product, record_date, old_price, new_price, price_type, source_url, note } = req.body;
  if (!product || !record_date || !Number.isFinite(Number(old_price)) || !Number.isFinite(Number(new_price))) {
    return res.status(400).json({ error: "請填寫商品、日期、調價前價格及調價後價格。" });
  }
  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(record_date)) {
    return res.status(400).json({ error: "日期格式必須為 YYYY-MM-DD。" });
  }
  if (!isValidHttpUrl(source_url || "")) {
    return res.status(400).json({ error: "來源網址格式不正確，請輸入 http:// 或 https:// 開頭的網址。" });
  }
  db.run(`INSERT INTO price_records
    (product, record_date, old_price, new_price, price_type, source_url, note)
    VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [product, record_date, Number(old_price), Number(new_price), price_type || "官方調價", source_url || "", note || ""],
    function (err) {
      if (err) return res.status(500).json({ error: err.message });
      db.get("SELECT * FROM price_records WHERE id = ?", [this.lastID], (e, row) => res.status(201).json(row));
    });
});

app.put("/api/records/:id", (req, res) => {
  const { product, record_date, old_price, new_price, price_type, source_url, note } = req.body;
  if (!product || !record_date || !Number.isFinite(Number(old_price)) || !Number.isFinite(Number(new_price))) {
    return res.status(400).json({ error: "請完整填寫商品、日期及價格。" });
  }
  if (!isValidHttpUrl(source_url || "")) {
    return res.status(400).json({ error: "來源網址格式不正確，請使用 http:// 或 https://。" });
  }
  db.run(`UPDATE price_records SET product=?, record_date=?, old_price=?, new_price=?,
    price_type=?, source_url=?, note=? WHERE id=?`,
    [product, record_date, Number(old_price), Number(new_price), price_type || "官方調價",
     source_url || "", note || "", req.params.id],
    function (err) {
      if (err) return res.status(500).json({ error: err.message });
      res.json({ changes: this.changes });
    });
});

app.delete("/api/records/:id", (req, res) => {
  db.run("DELETE FROM price_records WHERE id = ?", [req.params.id], function (err) {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ changes: this.changes });
  });
});

app.listen(PORT, () => console.log(`麥勾漲啦已啟動：http://localhost:${PORT}`));
