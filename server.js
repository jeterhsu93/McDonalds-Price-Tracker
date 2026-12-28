const express = require("express");
const sqlite3 = require("sqlite3").verbose();
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const db = new sqlite3.Database(path.join(__dirname, "mcprice.db"));

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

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

  const products = ["大薯", "小杯玉米湯", "超值全餐（固定組合待指定）"];
  products.forEach(name => db.run(
    "INSERT OR IGNORE INTO products (name) VALUES (?)", [name]
  ));

  db.get("SELECT COUNT(*) AS count FROM price_records", (err, row) => {
    if (err || row.count > 0) return;
    // Demo records are clearly labelled; replace with verified historical prices before submission.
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

app.get("/api/records", (req, res) => {
  const { product } = req.query;
  const sql = product
    ? "SELECT * FROM price_records WHERE product = ? ORDER BY record_date DESC, id DESC"
    : "SELECT * FROM price_records ORDER BY record_date DESC, id DESC";
  db.all(sql, product ? [product] : [], (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(rows);
  });
});

app.post("/api/records", (req, res) => {
  const { product, record_date, old_price, new_price, price_type, source_url, note } = req.body;
  if (!product || !record_date || !Number.isFinite(Number(old_price)) || !Number.isFinite(Number(new_price))) {
    return res.status(400).json({ error: "請填寫商品、日期、調價前價格及調價後價格。" });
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

app.listen(PORT, () => console.log(`McPrice 已啟動：http://localhost:${PORT}`));
