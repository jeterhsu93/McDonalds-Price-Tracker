let chart;
let allRecords = [];
let products = [];

const $ = id => document.getElementById(id);
const money = value => `NT$ ${Number(value).toFixed(0)}`;

// 統一計算價格變動，避免表格、統計與排行榜使用不同判斷方式。
function getPriceChange(record) {
  const oldPrice = Number(record.old_price);
  const newPrice = Number(record.new_price);
  const amount = newPrice - oldPrice;
  const percentage = oldPrice > 0 ? (amount / oldPrice) * 100 : 0;
  const status = amount > 0 ? "漲價" : amount < 0 ? "降價" : "持平";
  return { amount, percentage, status };
}

async function api(url, options = {}) {
  const response = await fetch(url, { headers: { "Content-Type": "application/json" }, ...options });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "資料讀取失敗");
  return data;
}

async function init() {
  try {
    products = await api("/api/products");
    const options = products.map(p => `<option value="${escapeHtml(p.name)}">${escapeHtml(p.name)}</option>`).join("");
    $("product").innerHTML = options;
    $("chartProduct").innerHTML = options;
    $("filterProduct").innerHTML += options;
    await refresh();
  } catch (error) {
    $("formMessage").textContent = error.message;
  }
}

async function refresh() {
  allRecords = await api("/api/records");
  renderStats();
  renderRanking();
  renderTable();
  renderChart($("chartProduct").value || products[0]?.name);
}

function renderStats() {
  $("recordCount").textContent = allRecords.length.toString().padStart(2, "0");
  const increaseCount = allRecords.filter(r => getPriceChange(r).amount > 0).length;
  $("totalIncrease").textContent = `${increaseCount} 次`;
  const counts = products.map(p => ({ name: p.name, count: allRecords.filter(r => r.product === p.name && getPriceChange(r).amount > 0).length }));
  counts.sort((a,b) => b.count - a.count);
  $("topProduct").textContent = counts[0]?.count ? counts[0].name : "尚無資料";
}

function renderRanking() {
  const counts = products.map(p => ({ name: p.name, count: allRecords.filter(r => r.product === p.name && getPriceChange(r).amount > 0).length }));
  counts.sort((a,b) => b.count - a.count);
  const max = Math.max(1, ...counts.map(x => x.count));
  $("ranking").innerHTML = counts.map((item, i) => `
    <div class="rank-row"><div class="rank-num">0${i+1}</div>
      <div><div class="rank-name">${escapeHtml(item.name)}</div><div class="rank-bar"><i style="width:${item.count/max*100}%"></i></div></div>
      <div class="rank-count">${item.count} 次</div>
    </div>`).join("");
}

function renderChart(product) {
  const rows = allRecords.filter(r => r.product === product).sort((a,b) => a.record_date.localeCompare(b.record_date));
  const labels = rows.map(r => r.record_date);
  const before = rows.map(r => Number(r.old_price));
  const after = rows.map(r => Number(r.new_price));
  if (chart) chart.destroy();
  chart = new Chart($("priceChart"), {
    type: "line",
    data: { labels, datasets: [
      { label: "調價前", data: before, borderColor: "#477ce2", backgroundColor: "#477ce2", tension: .25, pointRadius: 4, borderWidth: 2 },
      { label: "調價後", data: after, borderColor: "#e65c62", backgroundColor: "#e65c62", tension: .25, pointRadius: 4, borderWidth: 2 }
    ]},
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } },
      scales: { x: { grid: { display: false }, ticks: { color: "#9aa5b4", font: { size: 9 } } },
        y: { grid: { color: "#eff2f7" }, ticks: { color: "#9aa5b4", font: { size: 9 }, callback: v => "$" + v } } } }
  });
}

function renderTable() {
  const keyword = $("search").value.trim().toLowerCase();
  const selected = $("filterProduct").value;
  const rows = allRecords.filter(r => (!selected || r.product === selected) &&
    (!keyword || r.product.toLowerCase().includes(keyword) || (r.note || "").toLowerCase().includes(keyword)))
    .sort((a,b) => b.record_date.localeCompare(a.record_date));
  $("recordsBody").innerHTML = rows.map(r => {
    const change = getPriceChange(r);
    const amountText = `${change.amount > 0 ? "+" : change.amount < 0 ? "−" : ""}${money(Math.abs(change.amount))}`;
    const percentText = `${change.percentage > 0 ? "+" : ""}${change.percentage.toFixed(2)}%`;
    const statusClass = change.status === "漲價" ? "status-up" : change.status === "降價" ? "status-down" : "status-flat";
    return `<tr><td>${escapeHtml(r.product)}</td><td>${r.record_date}</td><td>${money(r.old_price)}</td><td>${money(r.new_price)}</td>
      <td class="${statusClass}">${amountText}</td><td class="${statusClass}">${percentText}</td>
      <td><span class="status-pill ${statusClass}">${change.status}</span></td>
      <td>${r.source_url ? `<a class="source-link" href="${escapeHtml(r.source_url)}" target="_blank" rel="noopener">查看來源 ↗</a>` : '<span class="muted">待補來源</span>'}</td>
      <td><button class="action" onclick="editRecord(${r.id})">編輯</button><button class="action delete" onclick="deleteRecord(${r.id})">刪除</button></td></tr>`;
  }).join("");
  $("emptyState").hidden = rows.length !== 0;
}

async function editRecord(id) {
  const r = allRecords.find(x => x.id === id);
  if (!r) return;
  const product = prompt("商品名稱：", r.product); if (product === null) return;
  const date = prompt("日期 YYYY-MM-DD：", r.record_date); if (date === null) return;
  const oldPrice = prompt("調價前價格：", r.old_price); if (oldPrice === null) return;
  const newPrice = prompt("調價後價格：", r.new_price); if (newPrice === null) return;
  const source = prompt("來源網址：", r.source_url || ""); if (source === null) return;
  await api(`/api/records/${id}`, { method: "PUT", body: JSON.stringify({ product, record_date: date, old_price: oldPrice, new_price: newPrice, source_url: source, note: r.note }) });
  await refresh();
}

async function deleteRecord(id) {
  if (!confirm("確定刪除這筆價格紀錄？")) return;
  await api(`/api/records/${id}`, { method: "DELETE" });
  await refresh();
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
}

$("recordForm").addEventListener("submit", async event => {
  event.preventDefault();
  const payload = {
    product: $("product").value, record_date: $("date").value,
    old_price: $("oldPrice").value, new_price: $("newPrice").value,
    source_url: $("source").value, note: $("note").value,
    price_type: "官方調價"
  };
  try {
    await api("/api/records", { method: "POST", body: JSON.stringify(payload) });
    $("recordForm").reset();
    $("formMessage").textContent = "已成功儲存，圖表與排行榜已更新。";
    await refresh();
  } catch (error) { $("formMessage").textContent = error.message; }
});

$("chartProduct").addEventListener("change", e => renderChart(e.target.value));
$("filterProduct").addEventListener("change", renderTable);
$("search").addEventListener("input", renderTable);
init();
