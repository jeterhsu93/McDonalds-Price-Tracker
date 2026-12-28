const express = require("express");
const sqlite3 = require("sqlite3").verbose();
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const db = new sqlite3.Database(path.join(__dirname, "mcprice.db"));

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

function isValidHttpUrl(value) {
  if (!value) return true;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function seedProductsAndDemoRecords() {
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

  db.run(`UPDATE products SET category='點心', specification='薯條大份；以官方公告品項名稱為準'
    WHERE name='大薯' AND (specification IS NULL OR specification='')`);
  db.run(`UPDATE products SET category='湯品', specification='小杯；容量依公告或當期菜單標示'
    WHERE name='小杯玉米湯' AND (specification IS NULL OR specification='')`);
  db.run(`UPDATE products SET category='套餐', specification='需先指定固定主餐與套餐組合，才可進行跨年比較'
    WHERE name LIKE '超值全餐%' AND (specification IS NULL OR specification='')`);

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
    category TEXT DEFAULT '餐點'
  )`);

  // 先確認舊資料庫欄位，再完成 ALTER TABLE，最後才寫入需要新欄位的資料。
  // 這個順序可避免舊資料庫尚未新增 specification 就先執行 INSERT/UPDATE。
  db.all("PRAGMA table_info(products)", (err, columns) => {
    if (err) {
      console.error("讀取 products 資料表結構失敗：", err.message);
      return;
    }

    const hasSpecification = columns.some(column => column.name === "specification");
    const continueStartup = () => seedProductsAndDemoRecords();

    if (!hasSpecification) {
      db.run("ALTER TABLE products ADD COLUMN specification TEXT DEFAULT ''", alterErr => {
        if (alterErr) {
          console.error("新增 products.specification 欄位失敗：", alterErr.message);
          return;
        }
        continueStartup();
      });
    } else {
      continueStartup();
    }
  });
});

app.get("/api/products", (req, res) => {
  db.all("SELECT * FROM products ORDER BY id", [], (err, rows) => {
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
  if (!/^\d{4}-\d{2}-\d{2}$/.test(record_date)) {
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
