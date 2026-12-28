let chart;
let yearlyEventChart;
let productEventChart;
let allRecords = [];
let allEvents = [];
let products = [];

const $ = id => document.getElementById(id);
const money = value => `NT$ ${Number(value).toFixed(0)}`;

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
    allEvents = await api("/api/events");
    const options = products.map(p => `<option value="${escapeHtml(p.name)}">${escapeHtml(p.name)}</option>`).join("");
    $("product").innerHTML = options;
    $("chartProduct").innerHTML = options;
    $("filterProduct").innerHTML += options;
    $("productCount").textContent = String(products.length).padStart(2, "0");
    populateProductDetails();
    populateYearOptions();
    await refresh();
  } catch (error) {
    $("formMessage").textContent = error.message;
  }
}

function populateProductDetails() {
  const selected = products.find(p => p.name === $("product").value);
  $("category").value = selected?.category || "未分類";
  $("specification").value = selected?.specification || "請核對商品規格";
}

function populateYearOptions() {
  const years = [...new Set(allRecords.map(r => r.record_date.slice(0, 4)))].sort().reverse();
  const current = $("filterYear").value;
  $("filterYear").innerHTML = '<option value="">全部年份</option>' +
    years.map(year => `<option value="${year}">${year} 年</option>`).join("");
  $("filterYear").value = years.includes(current) ? current : "";
}

async function refresh() {
  const params = new URLSearchParams();
  if ($("filterProduct").value) params.set("product", $("filterProduct").value);
  if ($("filterYear").value) params.set("year", $("filterYear").value);
  allRecords = await api(`/api/records?${params.toString()}`);
  renderStats();
  renderRanking();
  renderTable();
  renderEvents();
  renderAnnualAnalysis();
  renderChart($("chartProduct").value || products[0]?.name);
}

function renderStats() {
  $("recordCount").textContent = String(allRecords.length).padStart(2, "0");
  const increaseCount = allRecords.filter(r => getPriceChange(r).amount > 0).length;
  $("totalIncrease").textContent = `${increaseCount} 次`;
  const counts = products.map(p => ({ name: p.name, count: allRecords.filter(r => r.product === p.name && getPriceChange(r).amount > 0).length }));
  counts.sort((a,b) => b.count - a.count);
  $("topProduct").textContent = counts[0]?.count ? counts[0].name : "尚無資料";
  const netAmount = allRecords.reduce((sum, r) => sum + getPriceChange(r).amount, 0);
  $("netIncrease").textContent = `${netAmount >= 0 ? "+" : "−"}${money(Math.abs(netAmount))}`;
  const withSource = allRecords.filter(r => (r.source_url || "").trim()).length;
  $("sourceCoverage").textContent = allRecords.length ? `${Math.round(withSource / allRecords.length * 100)}%` : "0%";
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
  if (chart) chart.destroy();
  chart = new Chart($("priceChart"), {
    type: "line",
    data: { labels: rows.map(r => r.record_date), datasets: [
      { label: "調價前", data: rows.map(r => Number(r.old_price)), borderColor: "#477ce2", backgroundColor: "#477ce2", tension: .25, pointRadius: 4, borderWidth: 2 },
      { label: "調價後", data: rows.map(r => Number(r.new_price)), borderColor: "#e65c62", backgroundColor: "#e65c62", tension: .25, pointRadius: 4, borderWidth: 2 }
    ]},
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } },
      scales: { x: { grid: { display: false }, ticks: { color: "#9aa5b4", font: { size: 9 } } },
        y: { grid: { color: "#eff2f7" }, ticks: { color: "#9aa5b4", font: { size: 9 }, callback: v => "$" + v } } } }
  });
}


function renderEvents() {
  const filtered = allEvents.filter(event => {
    const productMatch = !$("filterProduct").value || event.product === $("filterProduct").value;
    const yearMatch = !$("filterYear").value || event.event_date.slice(0, 4) === $("filterYear").value;
    const keyword = $("search").value.trim().toLowerCase();
    const keywordMatch = !keyword || [event.product, event.detail, event.source_name, event.verification_status]
      .some(value => String(value || "").toLowerCase().includes(keyword));
    return productMatch && yearMatch && keywordMatch;
  });
  const exactAmounts = filtered.filter(event => event.amount !== null && event.amount !== undefined);
  $("eventSummary").innerHTML = `
    <div><strong>${filtered.length}</strong><span>調價事件</span></div>
    <div><strong>${exactAmounts.length}</strong><span>有明確調幅</span></div>
    <div><strong>${filtered.length - exactAmounts.length}</strong><span>待核對個別金額</span></div>`;
  $("eventsBody").innerHTML = filtered.map(event => `
    <tr>
      <td>${escapeHtml(event.event_date)}</td>
      <td><strong>${escapeHtml(event.product)}</strong></td>
      <td class="${event.event_type === "調漲" ? "status-up" : "status-flat"}">${escapeHtml(event.amount_label || "待核對")}</td>
      <td class="event-detail">${escapeHtml(event.detail)}</td>
      <td><span class="event-status">${escapeHtml(event.verification_status)}</span></td>
      <td><a class="source-link" href="${escapeHtml(event.source_url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(event.source_name)} ↗</a></td>
    </tr>`).join("");
  if (!filtered.length) $("eventsBody").innerHTML = '<tr><td colspan="6" class="muted">目前沒有符合條件的調價事件。</td></tr>';
}

function renderAnnualAnalysis() {
  const years = ["2021", "2022", "2023", "2024", "2025", "2026"];
  const selectedProduct = $("filterProduct").value;
  const selectedYear = $("filterYear").value;
  const keyword = $("search").value.trim().toLowerCase();
  const events = allEvents.filter(event => {
    const productMatch = !selectedProduct || event.product === selectedProduct;
    const yearMatch = !selectedYear || event.event_date.slice(0, 4) === selectedYear;
    const keywordMatch = !keyword || [event.product, event.detail, event.source_name, event.verification_status]
      .some(value => String(value || "").toLowerCase().includes(keyword));
    return productMatch && yearMatch && keywordMatch;
  });

  const yearStats = years.map(year => {
    const rows = events.filter(event => event.event_date.slice(0, 4) === year);
    const exact = rows.filter(event => event.amount !== null && event.amount !== undefined);
    return { year, count: rows.length, exactCount: exact.length,
      pendingCount: rows.length - exact.length,
      knownAmount: exact.reduce((sum, event) => sum + Number(event.amount), 0) };
  });
  const productStats = (selectedProduct ? products.filter(p => p.name === selectedProduct) : products).map(product => ({
    name: product.name,
    count: events.filter(event => event.product === product.name).length
  }));
  productStats.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "zh-Hant"));

  const totalCount = events.length;
  const activeYears = yearStats.filter(item => item.count > 0).length;
  const topProduct = productStats[0]?.count ? productStats[0].name : "尚無資料";
  $("annualKpis").innerHTML = `
    <div><strong>${totalCount}</strong><span>已建檔調價事件</span></div>
    <div><strong>${activeYears}</strong><span>有事件紀錄的年份</span></div>
    <div><strong>${escapeHtml(topProduct)}</strong><span>目前事件最多的商品</span></div>`;

  if (yearlyEventChart) yearlyEventChart.destroy();
  yearlyEventChart = new Chart($("yearlyEventChart"), {
    type: "bar",
    data: { labels: years, datasets: [{ label: "調價事件數", data: yearStats.map(item => item.count),
      backgroundColor: "#7c9fe8", borderRadius: 5, maxBarThickness: 34 }] },
    options: { responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: context => `${context.parsed.y} 件` } } },
      scales: { x: { grid: { display: false }, ticks: { color: "#8e9bad", font: { size: 10 } } },
        y: { beginAtZero: true, ticks: { precision: 0, stepSize: 1, color: "#8e9bad", font: { size: 9 } }, grid: { color: "#eff2f7" } } } }
  });

  if (productEventChart) productEventChart.destroy();
  productEventChart = new Chart($("productEventChart"), {
    type: "bar",
    data: { labels: productStats.map(item => item.name), datasets: [{ label: "調價事件次數", data: productStats.map(item => item.count),
      backgroundColor: ["#7c9fe8", "#8fcab2", "#e6b477"], borderRadius: 5, maxBarThickness: 30 }] },
    options: { indexAxis: "y", responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: context => `${context.parsed.x} 件` } } },
      scales: { x: { beginAtZero: true, ticks: { precision: 0, stepSize: 1, color: "#8e9bad", font: { size: 9 } }, grid: { color: "#eff2f7" } },
        y: { grid: { display: false }, ticks: { color: "#66758b", font: { size: 10 } } } } }
  });

  $("annualTableBody").innerHTML = yearStats.map(item => `<tr>
    <td><strong>${item.year}</strong></td><td>${item.count}</td><td>${item.exactCount}</td><td>${item.pendingCount}</td>
    <td>${item.exactCount ? `+NT$ ${item.knownAmount}` : "—"}</td></tr>`).join("");
}

function renderProductSummary() {
  const rows = products.map(product => {
    const history = allRecords.filter(r => r.product === product.name)
      .sort((a, b) => a.record_date.localeCompare(b.record_date) || a.id - b.id);
    if (!history.length) return { name: product.name, count: 0 };
    const first = history[0];
    const last = history[history.length - 1];
    const start = Number(first.old_price);
    const end = Number(last.new_price);
    const change = end - start;
    const rate = start > 0 ? change / start * 100 : 0;
    return { name: product.name, count: history.length, start, end, change, rate };
  });
  $("summaryBody").innerHTML = rows.map(item => {
    if (!item.count) return `<tr><td><strong>${escapeHtml(item.name)}</strong></td><td>0</td><td colspan="4" class="muted">尚無紀錄</td></tr>`;
    const cls = item.change > 0 ? "status-up" : item.change < 0 ? "status-down" : "status-flat";
    const amount = `${item.change > 0 ? "+" : item.change < 0 ? "−" : ""}${money(Math.abs(item.change))}`;
    const rate = `${item.rate > 0 ? "+" : ""}${item.rate.toFixed(2)}%`;
    return `<tr><td><strong>${escapeHtml(item.name)}</strong></td><td>${item.count}</td><td>${money(item.start)}</td><td>${money(item.end)}</td><td class="${cls}">${amount}</td><td class="${cls}">${rate}</td></tr>`;
  }).join("");
}

function renderTable() {
  const keyword = $("search").value.trim().toLowerCase();
  const rows = allRecords.filter(r =>
    !keyword || r.product.toLowerCase().includes(keyword) || (r.note || "").toLowerCase().includes(keyword)
  ).sort((a,b) => b.record_date.localeCompare(a.record_date));
  $("recordsBody").innerHTML = rows.map(r => {
    const change = getPriceChange(r);
    const amountText = `${change.amount > 0 ? "+" : change.amount < 0 ? "−" : ""}${money(Math.abs(change.amount))}`;
    const percentText = `${change.percentage > 0 ? "+" : ""}${change.percentage.toFixed(2)}%`;
    const statusClass = change.status === "漲價" ? "status-up" : change.status === "降價" ? "status-down" : "status-flat";
    const product = products.find(p => p.name === r.product);
    const spec = product?.specification || "規格待核對";
    return `<tr><td><strong>${escapeHtml(r.product)}</strong><small class="spec-note">${escapeHtml(spec)}</small></td>
      <td>${r.record_date}</td><td>${money(r.old_price)}</td><td>${money(r.new_price)}</td>
      <td class="${statusClass}">${amountText}</td><td class="${statusClass}">${percentText}</td>
      <td><span class="status-pill ${statusClass}">${change.status}</span></td>
      <td>${r.source_url ? `<a class="source-link" href="${escapeHtml(r.source_url)}" target="_blank" rel="noopener noreferrer">開啟來源 ↗</a>` : '<span class="muted">待補來源</span>'}</td>
      <td><button class="action" onclick="editRecord(${r.id})">編輯</button><button class="action delete" onclick="deleteRecord(${r.id})">刪除</button></td></tr>`;
  }).join("");
  $("emptyState").hidden = rows.length !== 0;
  renderProductSummary();
}

async function editRecord(id) {
  const r = allRecords.find(x => x.id === id);
  if (!r) return;
  const product = prompt("商品名稱：", r.product); if (product === null) return;
  const date = prompt("日期 YYYY-MM-DD：", r.record_date); if (date === null) return;
  const oldPrice = prompt("調價前價格：", r.old_price); if (oldPrice === null) return;
  const newPrice = prompt("調價後價格：", r.new_price); if (newPrice === null) return;
  const source = prompt("來源網址（可留空）：", r.source_url || ""); if (source === null) return;
  const note = prompt("備註：", r.note || ""); if (note === null) return;
  await api(`/api/records/${id}`, { method: "PUT", body: JSON.stringify({ product, record_date: date, old_price: oldPrice, new_price: newPrice, source_url: source, note, price_type: r.price_type }) });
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
    source_url: $("source").value.trim(), note: $("note").value,
    price_type: "官方調價"
  };
  try {
    await api("/api/records", { method: "POST", body: JSON.stringify(payload) });
    $("recordForm").reset();
    populateProductDetails();
    $("formMessage").textContent = "已成功儲存。請另行確認來源內容與商品規格。";
    await refresh();
  } catch (error) {
    $("formMessage").textContent = error.message;
  }
});

$("product").addEventListener("change", populateProductDetails);
$("chartProduct").addEventListener("change", e => renderChart(e.target.value));
$("filterProduct").addEventListener("change", refresh);
$("filterYear").addEventListener("change", refresh);
$("search").addEventListener("input", () => { renderTable(); renderEvents(); renderAnnualAnalysis(); });
$("exportCsv").addEventListener("click", () => {
  if (!allRecords.length) {
    $("formMessage").textContent = "目前沒有可匯出的價格紀錄。";
    return;
  }
  const headers = ["商品", "調價日期", "調價前價格(NT$)", "調價後價格(NT$)", "變動金額(NT$)", "漲跌幅(%)", "狀態", "來源網址", "備註"];
  const rows = allRecords.map(r => {
    const change = getPriceChange(r);
    return [r.product, r.record_date, r.old_price, r.new_price, change.amount, change.percentage.toFixed(2), change.status, r.source_url || "", r.note || ""];
  });
  const csvCell = value => `"${String(value ?? "").replace(/"/g, '""')}"`;
  const csv = "\uFEFF" + [headers, ...rows].map(row => row.map(csvCell).join(",")).join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `麥勾漲啦_價格紀錄_${new Date().toISOString().slice(0,10)}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
});
init();
