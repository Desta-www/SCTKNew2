/*
  app.js versi IDCloudHost / Manual API
  ---------------------------------------------------------
  Dashboard tidak lagi mengambil data dari ThingsBoard.
  Dashboard mengambil data dari backend Node.js di VPS:
    GET /api/latest
    GET /api/history?limit=...
 
  Untuk tes lokal di laptop:
    - Jika dashboard dibuka dari localhost, otomatis fetch ke http://103.172.204.181
  Untuk di VPS:
    - Jika dashboard dibuka dari http://103.172.204.181, otomatis fetch ke /api/...
*/
const API_BASE =
  location.hostname === "localhost" || location.hostname === "127.0.0.1"
    ? "http://103.172.204.181"
    : "";
 
const DEFAULT_KEYS_LATEST = [
  "temperature", "humidity", "pressure",
  "wishner", "system", "charging",
  "batteryVoltage", "battery_soc",
  "flow_lps", "velocity",
  "bytes_cycle", "bytes_total"
];
 
const EXPORT_COLUMNS = [
  { key: "system",         label: "System" },
  { key: "charging",       label: "Charging" },
  { key: "wishner",        label: "Water Pressure" },
  { key: "flow_lps",       label: "Flow (L/s)" },
  { key: "velocity",       label: "Velocity" },
  { key: "battery_soc",    label: "Percent Battery" },
  { key: "batteryVoltage", label: "Battery Voltage" },
  { key: "temperature",    label: "Temperature" },
  { key: "humidity",       label: "Humidity" },
  { key: "pressure",       label: "Air Pressure" },
  { key: "bytes_cycle",    label: "Bytes Cycle" },
  { key: "bytes_total",    label: "Bytes Total" }
];
 
const MAX_WISHNER = 5;
const AGG_INTERVAL_MS = 30 * 60 * 1000;
const ORG_TITLE = "Sarana Catur Tirta Kelola";
const DASH_NAME = "KINO";
 
const timers = { selector: null, latest: null, charts: null };
 
const charts = {
  water: null,
  flow: null,
  velocity: null,
  battSoc: null,
  battVolt: null,
  charging: null,
  temp: null,
  hum: null,
  air: null
};
 
let latestDeviceId = "-";
 
function $(id){ return document.getElementById(id); }
 
function safeText(id, value){
  const el = $(id);
  if (el) el.textContent = value;
}
 
function setBrandTitle(text){
  safeText("brandTitle", text);
  document.title = text;
}
 
function log(msg){
  const el = $("logBox");
  if (!el) return;
  const ts = new Date().toLocaleString();
  el.textContent = `[${ts}] ${msg}\n` + el.textContent;
}
 
function clearLog(){
  const el = $("logBox");
  if (el) el.textContent = "";
}
 
function setConn(ok, text){
  const el = $("connStatus");
  if (!el) return;
  el.textContent = text;
  el.classList.remove("good", "bad", "warn", "neutral");
  el.classList.add(ok ? "good" : "bad");
}
 
function setLastUpdatedText(txt){ safeText("lastUpdated", txt); }
function setLastUpdatedNow(){ setLastUpdatedText(`Last update: ${new Date().toLocaleString()}`); }
 
function hideAllSections(){
  ["loginSection", "selectorSection", "dashSection"].forEach(id => {
    const el = $(id);
    if (el) el.style.display = "none";
  });
}
 
function showSelector(){
  const login = $("loginSection");
  const selector = $("selectorSection");
  const dash = $("dashSection");
  const logout = $("btnLogout");
 
  if (login) login.style.display = "none";
  if (selector) selector.style.display = "";
  if (dash) dash.style.display = "none";
  if (logout) logout.style.display = "none";
 
  setBrandTitle(ORG_TITLE);
}
 
function showDashboard(){
  const login = $("loginSection");
  const selector = $("selectorSection");
  const dash = $("dashSection");
  const logout = $("btnLogout");
 
  if (login) login.style.display = "none";
  if (selector) selector.style.display = "none";
  if (dash) dash.style.display = "";
  if (logout) logout.style.display = "none";
 
  setBrandTitle(`${ORG_TITLE} - ${DASH_NAME}`);
}
 
function fmt2(v){
  const n = Number(v);
  if (!Number.isFinite(n)) return "-";
  return n.toFixed(2);
}
 
function rangeToMs(v){
  switch(v){
    case "1h": return 1 * 60 * 60 * 1000;
    case "6h": return 6 * 60 * 60 * 1000;
    case "24h": return 24 * 60 * 60 * 1000;
    case "7d": return 7 * 24 * 60 * 60 * 1000;
    default: return 24 * 60 * 60 * 1000;
  }
}
 
function rangeToPretty(v){
  switch(v){
    case "1h": return "1 hour";
    case "6h": return "6 hours";
    case "24h": return "24 hours";
    case "7d": return "7 days";
    default: return "24 hours";
  }
}
 
function getAgg(){ return $("aggSelect")?.value || "AVG"; }
function getRefreshSeconds(){ return Number($("refreshSelect")?.value || 10); }
 
function formatBytesSI(value){
  const n = Number(value);
  if (!Number.isFinite(n)) return { num: "-", unit: "bytes" };
 
  const abs = Math.abs(n);
  const units = [
    { unit: "bytes", factor: 1 },
    { unit: "kilobytes", factor: 1e3 },
    { unit: "megabytes", factor: 1e6 },
    { unit: "gigabytes", factor: 1e9 },
    { unit: "terabytes", factor: 1e12 }
  ];
 
  let chosen = units[0];
  for (let i = units.length - 1; i >= 0; i--){
    if (abs >= units[i].factor){
      chosen = units[i];
      break;
    }
  }
 
  return { num: (n / chosen.factor).toFixed(2), unit: chosen.unit };
}
 
function parseTimeMs(value){
  if (!value) return Date.now();
  const t = new Date(value).getTime();
  return Number.isFinite(t) ? t : Date.now();
}
 
function normalizeBoolish(v){
  const s = String(v).toLowerCase();
  return s === "1" || s === "true" || s === "on" || s === "yes";
}
 
function boolTo01(v){ return normalizeBoolish(v) ? 1 : 0; }
 
function valueToNumberMaybeBoolean(v){
  const n = Number(v);
  if (Number.isFinite(n)) return n;
  return boolTo01(v);
}
 
async function apiGet(path){
  const res = await fetch(`${API_BASE}${path}`, { cache: "no-store" });
  if (!res.ok){
    const text = await res.text().catch(() => "");
    throw new Error(`API ${path} failed (${res.status}) ${text}`);
  }
  return await res.json();
}
 
/*
  Mapping data dari API/Database baru ke nama field dashboard lama.
 
  Database/API baru       Dashboard
  -----------------------------------
  pressure_bar           wishner
  air_pressure_hpa       pressure
  battery_voltage        batteryVoltage
  system_status          system
  charging_status        charging
*/
function normalizeRow(row){
  if (!row) return null;
 
  let raw = row.raw_json;
  if (typeof raw === "string"){
    try{ raw = JSON.parse(raw); }catch(_e){ raw = {}; }
  }
  if (!raw || typeof raw !== "object") raw = {};
 
  const mapped = {
    id: row.id ?? raw.id ?? null,
    created_at: row.created_at ?? raw.created_at ?? null,
    ts: parseTimeMs(row.created_at ?? raw.created_at),
    device_id: row.device_id ?? raw.device ?? raw.device_id ?? "esp32-tekanan-air-01",
 
    temperature: row.temperature ?? raw.temperature ?? null,
    humidity: row.humidity ?? raw.humidity ?? null,
    pressure: row.air_pressure_hpa ?? row.pressure ?? raw.pressure ?? null,
 
    wishner: row.pressure_bar ?? row.wishner ?? raw.wishner ?? raw.pressure_bar ?? null,
    system: row.system_status ?? row.system ?? raw.system ?? raw.system_status ?? null,
    charging: row.charging_status ?? row.charging ?? raw.charging ?? raw.charging_status ?? null,
 
    batteryVoltage: row.battery_voltage ?? row.batteryVoltage ?? raw.batteryVoltage ?? raw.battery_voltage ?? null,
    battery_soc: row.battery_soc ?? raw.battery_soc ?? null,
    flow_lps: row.flow_lps ?? raw.flow_lps ?? null,
    velocity: row.velocity ?? raw.velocity ?? null,
    bytes_cycle: row.bytes_cycle ?? raw.bytes_cycle ?? null,
    bytes_total: row.bytes_total ?? raw.bytes_total ?? null
  };
 
  return mapped;
}
 
function rowsToDashboardHistory(rows){
  const out = {};
  for (const col of EXPORT_COLUMNS){ out[col.key] = []; }
 
  const normalized = (Array.isArray(rows) ? rows : [])
    .map(normalizeRow)
    .filter(Boolean)
    .sort((a,b) => a.ts - b.ts);
 
  for (const r of normalized){
    for (const col of EXPORT_COLUMNS){
      const v = r[col.key];
      if (v !== null && v !== undefined && v !== ""){
        out[col.key].push({ ts: r.ts, value: v });
      }
    }
  }
  return out;
}
 
function latestToDashboardTimeseries(row){
  const r = normalizeRow(row);
  const out = {};
  for (const key of DEFAULT_KEYS_LATEST){ out[key] = []; }
  if (!r) return out;
 
  latestDeviceId = r.device_id || "-";
 
  for (const key of DEFAULT_KEYS_LATEST){
    const v = r[key];
    if (v !== null && v !== undefined && v !== ""){
      out[key] = [{ ts: r.ts, value: v }];
    }
  }
  return out;
}
 
async function getLatest(keys = DEFAULT_KEYS_LATEST){
  const row = await apiGet("/api/latest");
  const latest = latestToDashboardTimeseries(row);
 
  // Keep same shape as old ThingsBoard code, but only requested keys.
  const filtered = {};
  for (const key of keys){ filtered[key] = latest[key] || []; }
  return filtered;
}
 
async function getHistoryRows(rangeMs){
  // Ambil data sebanyak mungkin. Kalau backend membatasi 500 data, dashboard tetap jalan.
  const limit = 10000;
  const rows = await apiGet(`/api/history?limit=${limit}`);
  const cutoff = Date.now() - rangeMs;
 
  return (Array.isArray(rows) ? rows : [])
    .map(normalizeRow)
    .filter(Boolean)
    .filter(r => Number.isFinite(r.ts) && r.ts >= cutoff)
    .sort((a,b) => a.ts - b.ts);
}
 
function aggregateRows(rows, keys, agg){
  if (agg === "NON") return rowsToDashboardHistory(rows);
 
  const bucketMap = new Map();
 
  for (const r of rows){
    const bucketTs = Math.floor(r.ts / AGG_INTERVAL_MS) * AGG_INTERVAL_MS;
    if (!bucketMap.has(bucketTs)) bucketMap.set(bucketTs, {});
    const bucket = bucketMap.get(bucketTs);
 
    for (const key of keys){
      const n = Number(r[key]);
      if (!Number.isFinite(n)) continue;
      if (!bucket[key]) bucket[key] = [];
      bucket[key].push(n);
    }
  }
 
  const out = {};
  for (const key of keys) out[key] = [];
 
  const sortedBuckets = Array.from(bucketMap.keys()).sort((a,b) => a-b);
  for (const ts of sortedBuckets){
    const bucket = bucketMap.get(ts);
    for (const key of keys){
      const vals = bucket[key] || [];
      if (!vals.length) continue;
 
      let value;
      if (agg === "MIN") value = Math.min(...vals);
      else if (agg === "MAX") value = Math.max(...vals);
      else value = vals.reduce((a,b) => a+b, 0) / vals.length;
 
      out[key].push({ ts, value });
    }
  }
 
  return out;
}
 
async function getHistory(keys, rangeMs, agg){
  const rows = await getHistoryRows(rangeMs);
  return aggregateRows(rows, keys, agg);
}
 
function pickLatestValue(obj, key){
  if (!obj || !obj[key] || !obj[key][0]) return null;
  return obj[key][0].value;
}
 
function setPill(el, label, cls){
  if (!el) return;
  el.textContent = label;
  el.classList.remove("good", "warn", "bad", "neutral");
  el.classList.add(cls);
}
 
function setBoolKpi(pillEl, boolVal, onLabel="ON", offLabel="OFF"){
  const on = normalizeBoolish(boolVal);
  setPill(pillEl, on ? onLabel : offLabel, on ? "good" : "neutral");
}
 
function shortId(id){
  const s = String(id || "");
  if (s.length <= 12) return s || "-";
  return `${s.slice(0,6)}…${s.slice(-4)}`;
}
 
/* ========== SELECTOR TILE ========== */
async function refreshSelectorTile(){
  try{
    const data = await getLatest(["wishner"]);
    const wish = pickLatestValue(data, "wishner");
    const v = wish === null ? null : Number(wish);
 
    safeText("tileKinoPressure", v === null ? "--" : fmt2(v));
    safeText("tileKinoUpdated", `updated: ${new Date().toLocaleTimeString()}`);
    safeText("tileKinoDevice", `device: ${shortId(latestDeviceId)}`);
 
    if (v === null){
      setPill($("tileKinoStatus"), "NO DATA", "neutral");
      setConn(false, "NO DATA");
    }else{
      setPill($("tileKinoStatus"), "LIVE", "good");
      setConn(true, "CONNECTED");
    }
 
    setLastUpdatedNow();
  }catch(e){
    setPill($("tileKinoStatus"), "ERROR", "bad");
    setConn(false, "API ERROR");
    log(`Selector error: ${e.message}`);
  }
}
 
function clearTimers(){
  Object.keys(timers).forEach(k => {
    if (timers[k]) clearInterval(timers[k]);
    timers[k] = null;
  });
}
 
function startSelectorRefresh(){
  clearTimers();
  refreshSelectorTile().catch(()=>{});
  const sec = getRefreshSeconds();
  timers.selector = setInterval(() => refreshSelectorTile().catch(()=>{}), sec * 1000);
}
 
/* ===== Gauge SVG ===== */
let gaugeValueLen = 0;
let gaugeAnimRaf = null;
let __lastGaugeFrac = 0;
 
const GAUGE_CX = 100;
const GAUGE_CY = 100;
const GAUGE_R  = 80;
 
function initGaugeSvg(){
  const value = $("gaugeValue");
  if (!value) return;
 
  gaugeValueLen = value.getTotalLength();
  value.style.strokeDasharray = `${gaugeValueLen}`;
  value.style.strokeDashoffset = `${gaugeValueLen}`;
 
  buildGaugeTicks();
  positionGaugeTicks();
 
  __lastGaugeFrac = 0;
  applyGaugeSvg(0);
}
 
function setGaugeStamp(){ safeText("gaugeStamp", new Date().toLocaleTimeString()); }
 
function setTipDot(frac){
  const f = Math.max(0, Math.min(1, frac));
  const ang = Math.PI - f * Math.PI;
 
  const x = GAUGE_CX + Math.cos(ang) * GAUGE_R;
  const y = GAUGE_CY - Math.sin(ang) * GAUGE_R;
 
  const o = $("gaugeTipOuter");
  const i = $("gaugeTipInner");
 
  if (o){
    o.setAttribute("cx", String(x));
    o.setAttribute("cy", String(y));
  }
  if (i){
    i.setAttribute("cx", String(x));
    i.setAttribute("cy", String(y));
  }
}
 
function applyGaugeSvg(frac){
  const f = Math.max(0, Math.min(1, frac));
  const value = $("gaugeValue");
  if (!value) return;
 
  const offset = gaugeValueLen * (1 - f);
  value.style.strokeDashoffset = `${offset}`;
  setTipDot(f);
}
 
function animateGaugeTo(fracTarget){
  const target = Math.max(0, Math.min(1, fracTarget));
  const start = __lastGaugeFrac;
  const dur = 520;
  const t0 = performance.now();
 
  if (gaugeAnimRaf) cancelAnimationFrame(gaugeAnimRaf);
 
  const ease = (t) => 1 - Math.pow(1 - t, 3);
 
  const tick = (now) => {
    const p = Math.min(1, (now - t0) / dur);
    const cur = start + (target - start) * ease(p);
    applyGaugeSvg(cur);
 
    if (p < 1){
      gaugeAnimRaf = requestAnimationFrame(tick);
    }else{
      __lastGaugeFrac = target;
    }
  };
 
  gaugeAnimRaf = requestAnimationFrame(tick);
}
 
function buildGaugeTicks(){
  const wrap = $("gaugeTicks");
  if (!wrap) return;
  wrap.innerHTML = "";
 
  for (let i = 0; i <= MAX_WISHNER; i++){
    const sp = document.createElement("span");
    sp.textContent = String(i);
    sp.dataset.value = String(i);
    wrap.appendChild(sp);
  }
}
 
function positionGaugeTicks(){
  const wrap = $("gaugeTicks");
  if (!wrap) return;
  const spans = Array.from(wrap.querySelectorAll("span"));
  if (!spans.length) return;
 
  const cx = 100;
  const cy = 100;
  const r = 98;
 
  spans.forEach((sp) => {
    const v = Number(sp.dataset.value || "0");
    const frac = v / MAX_WISHNER;
 
    const ang = Math.PI - frac * Math.PI;
    const x = cx + Math.cos(ang) * r;
    const y = cy - Math.sin(ang) * r;
 
    sp.style.left = `${(x / 200) * 100}%`;
    sp.style.top  = `${(y / 120) * 100}%`;
  });
}
 
/* ========== KPI + Gauge Update ========== */
function updateGaugeAndKpis(latest){
  const wish = pickLatestValue(latest, "wishner");
  const sys = pickLatestValue(latest, "system");
  const chg = pickLatestValue(latest, "charging");
 
  const battSoc = pickLatestValue(latest, "battery_soc");
  const battVolt = pickLatestValue(latest, "batteryVoltage");
  const temp = pickLatestValue(latest, "temperature");
  const hum = pickLatestValue(latest, "humidity");
  const press = pickLatestValue(latest, "pressure");
  const flow = pickLatestValue(latest, "flow_lps");
  const vel = pickLatestValue(latest, "velocity");
  const bc = pickLatestValue(latest, "bytes_cycle");
  const bt = pickLatestValue(latest, "bytes_total");
 
  setBoolKpi($("kpiSystem"), sys, "ON", "OFF");
  setBoolKpi($("kpiCharging"), chg, "ON", "OFF");
 
  if (wish !== null){
    const v = Number(wish);
    safeText("kpiWishner", fmt2(v));
    safeText("wishnerBarText", fmt2(v));
    const frac = Math.max(0, Math.min(MAX_WISHNER, v)) / MAX_WISHNER;
    animateGaugeTo(frac);
  }else{
    safeText("kpiWishner", "-");
    safeText("wishnerBarText", "0.00");
    animateGaugeTo(0);
  }
 
  safeText("kpiFlow", flow === null ? "-" : fmt2(flow));
  safeText("kpiBattSoc", battSoc === null ? "-" : fmt2(battSoc));
  safeText("kpiBattVolt", battVolt === null ? "-" : fmt2(battVolt));
  safeText("kpiTemp", temp === null ? "-" : fmt2(temp));
  safeText("kpiHum", hum === null ? "-" : fmt2(hum));
  safeText("kpiPress", press === null ? "-" : fmt2(press));
  safeText("kpiVelocity", vel === null ? "-" : fmt2(vel));
  safeText("kpiBytesCycle", bc === null ? "-" : fmt2(bc));
 
  if (bt === null){
    safeText("kpiBytesTotal", "-");
    safeText("kpiBytesTotalUnit", "bytes");
  }else{
    const f = formatBytesSI(bt);
    safeText("kpiBytesTotal", f.num);
    safeText("kpiBytesTotalUnit", f.unit);
  }
 
  safeText("deviceBadge", shortId(latestDeviceId));
  setGaugeStamp();
}
 
/* ========== Charts ========== */
let __tooltipHideTimer = null;
 
function getAllCharts(){
  return Object.values(charts || {}).filter(c => c && typeof c.setActiveElements === "function");
}
 
function hideAllTooltips(){
  for (const c of getAllCharts()){
    try{ c.setActiveElements([], {x: 0, y: 0}); c.update("none"); }catch(_e){}
  }
}
 
function scheduleHideTooltips(ms = 1800){
  if (__tooltipHideTimer) clearTimeout(__tooltipHideTimer);
  __tooltipHideTimer = setTimeout(() => { hideAllTooltips(); __tooltipHideTimer = null; }, ms);
}
 
function cancelHideTooltips(){
  if (__tooltipHideTimer) clearTimeout(__tooltipHideTimer);
  __tooltipHideTimer = null;
}
 
function setupGlobalTooltipDismiss(){
  const handler = (e) => {
    const t = e.target;
    if (!(t && t.closest && t.closest("canvas"))){ hideAllTooltips(); }
  };
  document.addEventListener("touchstart", handler, { passive: true, capture: true });
  document.addEventListener("mousedown", handler, { capture: true });
  window.addEventListener("scroll", () => hideAllTooltips(), { passive: true, capture: true });
}
 
function makeLineChart(canvasId, displayLabel, opts = {}){
  const canvas = $(canvasId);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  const isBool = !!opts.boolLabels;
 
  return new Chart(ctx, {
    type: "line",
    data: {
      datasets: [{
        label: displayLabel,
        data: [],
        borderWidth: 2,
        pointRadius: 0,
        pointHoverRadius: 6,
        pointHitRadius: 18,
        tension: opts.stepped ? 0 : 0.25,
        stepped: !!opts.stepped
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: true,
      interaction: { mode: "nearest", intersect: false },
      events: ["mousemove", "mouseout", "click", "touchstart", "touchmove", "touchend", "touchcancel"],
      plugins: {
        legend: { display: true },
        tooltip: {
          enabled: true,
          mode: "nearest",
          intersect: false,
          callbacks: isBool ? {
            label: (ctx) => {
              const y = ctx.parsed?.y;
              return `${displayLabel}: ${(y >= 1) ? "On" : "Off"}`;
            }
          } : undefined
        }
      },
      scales: {
        x: { type: "time", time: { tooltipFormat: "PPpp" }, ticks: { maxRotation: 45, minRotation: 45 } },
        y: Object.assign(
          { beginAtZero: false },
          (opts.y01 || isBool) ? {
            suggestedMin: -0.05,
            suggestedMax: 1.05,
            ticks: Object.assign({ stepSize: 1 }, isBool ? {
              callback: (v) => (Number(v) === 0 ? "Off" : (Number(v) === 1 ? "On" : ""))
            } : {})
          } : {}
        )
      }
    }
  });
}
 
function setMeta(id, rangeVal, aggVal){
  const el = $(id);
  if (!el) return;
 
  const rangePretty = rangeToPretty(rangeVal);
  if (aggVal === "NON"){
    el.textContent = `Range: ${rangePretty} • Mode: RAW`;
  }else{
    el.textContent = `Range: ${rangePretty} • Aggregation: ${aggVal} • Bucket: 30 min`;
  }
}
 
function toChartPoints(arr){
  if (!Array.isArray(arr)) return [];
  return arr.map(p => ({ x: p.ts, y: valueToNumberMaybeBoolean(p.value) }))
            .filter(p => Number.isFinite(p.y));
}
 
function toChartPointsBool(arr){
  if (!Array.isArray(arr)) return [];
  return arr.map(p => {
    const n = Number(p.value);
    const y = Number.isFinite(n) ? (n > 0 ? 1 : 0) : (normalizeBoolish(p.value) ? 1 : 0);
    return { x: p.ts, y };
  });
}
 
function updateChart(chart, points){
  if (!chart) return;
  chart.data.datasets[0].data = points;
  chart.update("none");
}
 
async function refreshCharts(){
  const rangeVal = $("rangeSelect")?.value || "24h";
  const rangeMs = rangeToMs(rangeVal);
  const agg = getAgg();
 
  const KEYS = ["wishner", "flow_lps", "velocity", "battery_soc", "batteryVoltage", "charging", "temperature", "humidity", "pressure"];
 
  try{
    const data = await getHistory(KEYS, rangeMs, agg);
 
    setMeta("wishnerMeta", rangeVal, agg);
    setMeta("flowMeta", rangeVal, agg);
    setMeta("velocityMeta", rangeVal, agg);
    setMeta("battSocMeta", rangeVal, agg);
    setMeta("battVoltMeta", rangeVal, agg);
    setMeta("chargingMeta", rangeVal, agg);
    setMeta("tempMeta", rangeVal, agg);
    setMeta("humMeta", rangeVal, agg);
    setMeta("pressMeta", rangeVal, agg);
 
    updateChart(charts.water, toChartPoints(data.wishner));
    updateChart(charts.flow, toChartPoints(data.flow_lps));
    updateChart(charts.velocity, toChartPoints(data.velocity));
    updateChart(charts.battSoc, toChartPoints(data.battery_soc));
    updateChart(charts.battVolt, toChartPoints(data.batteryVoltage));
    updateChart(charts.charging, toChartPointsBool(data.charging));
    updateChart(charts.temp, toChartPoints(data.temperature));
    updateChart(charts.hum, toChartPoints(data.humidity));
    updateChart(charts.air, toChartPoints(data.pressure));
  }catch(e){
    setConn(false, "API ERROR");
    log(`Charts error: ${e.message}`);
  }
}
 
async function refreshLatest(){
  try{
    const latest = await getLatest(DEFAULT_KEYS_LATEST);
    updateGaugeAndKpis(latest);
    setLastUpdatedNow();
    setConn(true, "CONNECTED");
  }catch(e){
    setConn(false, "API ERROR");
    log(`Latest error: ${e.message}`);
  }
}
 
function startDashboardLoops(){
  clearTimers();
 
  refreshLatest().catch(()=>{});
  refreshCharts().catch(()=>{});
 
  const sec = getRefreshSeconds();
  timers.latest = setInterval(() => refreshLatest().catch(()=>{}), sec * 1000);
 
  const chartEvery = Math.max(20, sec);
  timers.charts = setInterval(() => refreshCharts().catch(()=>{}), chartEvery * 1000);
}
 
function initChartsOnce(){
  if (!charts.water){
    charts.water    = makeLineChart("chartWishner",  "Water Pressure");
    charts.flow     = makeLineChart("chartFlow",     "Flow (L/s)");
    charts.velocity = makeLineChart("chartVelocity", "Velocity");
    charts.battSoc  = makeLineChart("chartBattSoc",  "Percent Battery");
    charts.battVolt = makeLineChart("chartBattVolt", "Battery Voltage");
    charts.charging = makeLineChart("chartCharging", "Charging", { stepped: true, y01: true, boolLabels: true });
    charts.temp     = makeLineChart("chartTemp",     "Temperature");
    charts.hum      = makeLineChart("chartHum",      "Humidity");
    charts.air      = makeLineChart("chartPress",    "Air Pressure");
  }
 
  const ids = ["chartWishner", "chartFlow", "chartVelocity", "chartBattSoc", "chartBattVolt", "chartCharging", "chartTemp", "chartHum", "chartPress"];
  for (const id of ids){
    const cv = $(id);
    if (!cv) continue;
    cv.addEventListener("touchstart", () => cancelHideTooltips(), { passive: true });
    cv.addEventListener("touchmove",  () => cancelHideTooltips(), { passive: true });
    cv.addEventListener("touchend",   () => scheduleHideTooltips(1800), { passive: true });
    cv.addEventListener("touchcancel",() => scheduleHideTooltips(200), { passive: true });
  }
}
 
/* ========== Export CSV / XLS / XLSX ========== */
function fmtTsLocal(ts){
  try{ return new Date(Number(ts)).toLocaleString("sv-SE", { hour12: false }); }
  catch(_e){ return String(ts); }
}
 
function rowsToCsv(rows, headers){
  const esc = (s) => {
    const t = String(s ?? "");
    if (/[",\n]/.test(t)) return '"' + t.replace(/"/g, '""') + '"';
    return t;
  };
 
  const lines = [headers.map(esc).join(",")];
  for (const r of rows){ lines.push(headers.map(h => esc(r[h])).join(",")); }
  return lines.join("\n");
}
 
function downloadBlob(filename, blob){
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 250);
}
 
async function exportData(scope, format){
  const now = Date.now();
  const rangeMs = rangeToMs($("rangeSelect")?.value || "24h");
  const cutoff = scope === "all" ? 0 : (now - rangeMs);
 
  log(`Export: ${scope.toUpperCase()} as ${format.toUpperCase()}...`);
 
  const rowsRaw = await apiGet("/api/history?limit=10000");
  const rowsNorm = (Array.isArray(rowsRaw) ? rowsRaw : [])
    .map(normalizeRow)
    .filter(Boolean)
    .filter(r => r.ts >= cutoff)
    .sort((a,b) => a.ts - b.ts);
 
  const headers = ["Timestamp", ...EXPORT_COLUMNS.map(c => c.label)];
  const rows = rowsNorm.map(r => {
    const row = { Timestamp: fmtTsLocal(r.ts) };
 
    for (const col of EXPORT_COLUMNS){
      let v = r[col.key];
      if (v === null || v === undefined) v = "";
 
      if ((col.key === "charging" || col.key === "system") && v !== ""){
        const n = Number(v);
        const on = Number.isFinite(n) ? (n > 0) : normalizeBoolish(v);
        v = on ? "On" : "Off";
      }
 
      row[col.label] = v;
    }
 
    return row;
  });
 
  const stamp = new Date().toISOString().slice(0,19).replace(/[:T]/g, "-");
  const baseName = `sctk_telemetry_${scope}_${stamp}`;
 
  if (format === "csv"){
    downloadBlob(`${baseName}.csv`, new Blob([rowsToCsv(rows, headers)], { type: "text/csv;charset=utf-8" }));
    log(`Export: done (${rows.length} rows)`);
    return;
  }
 
  if (typeof XLSX === "undefined"){
    throw new Error("XLSX library not loaded. SheetJS CDN needs internet.");
  }
 
  const sheetData = [headers];
  for (const r of rows){ sheetData.push(headers.map(h => r[h])); }
 
  const ws = XLSX.utils.aoa_to_sheet(sheetData);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "telemetry");
 
  const bookType = format === "xls" ? "xls" : "xlsx";
  const out = XLSX.write(wb, { bookType, type: "array" });
 
  const mime = format === "xls"
    ? "application/vnd.ms-excel"
    : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
 
  downloadBlob(`${baseName}.${bookType}`, new Blob([out], { type: mime }));
  log(`Export: done (${rows.length} rows)`);
}
 
/* ========== Wire UI ========== */
function bindUI(){
  $("btnClearLog")?.addEventListener("click", clearLog);
 
  // Form login lama tidak dipakai lagi, karena dashboard sekarang pakai API Node.js sendiri.
  $("btnUseToken")?.addEventListener("click", () => log("Login token is disabled. Dashboard uses IDCloudHost API."));
  $("btnLogin")?.addEventListener("click", () => log("Password login is disabled. Dashboard uses IDCloudHost API."));
  $("btnLogout")?.addEventListener("click", () => log("Logout is disabled. No frontend login is used."));
 
  $("tileKino")?.addEventListener("click", () => {
    showDashboard();
    safeText("deviceBadge", shortId(latestDeviceId));
    initChartsOnce();
    initGaugeSvg();
    startDashboardLoops();
  });
 
  $("btnBackToSelector")?.addEventListener("click", () => {
    showSelector();
    startSelectorRefresh();
  });
 
  $("btnRefreshNow")?.addEventListener("click", () => {
    refreshLatest().catch(()=>{});
    refreshCharts().catch(()=>{});
  });
 
  $("rangeSelect")?.addEventListener("change", () => {
    refreshCharts().catch(()=>{});
    startDashboardLoops();
  });
 
  $("refreshSelect")?.addEventListener("change", () => {
    if ($("selectorSection")?.style.display !== "none") startSelectorRefresh();
    if ($("dashSection")?.style.display !== "none") startDashboardLoops();
  });
 
  $("aggSelect")?.addEventListener("change", () => refreshCharts().catch(()=>{}));
 
  window.addEventListener("resize", () => positionGaugeTicks());
 
  $("btnExport")?.addEventListener("click", async () => {
    try{
      const scope = ($("exportScope")?.value || "range").toLowerCase();
      const fmt = ($("exportFormat")?.value || "csv").toLowerCase();
      await exportData(scope, fmt);
    }catch(e){
      log(`Export error: ${e.message}`);
      alert(`Export error: ${e.message}`);
    }
  });
}
 
(function boot(){
  hideAllSections();
  bindUI();
  setupGlobalTooltipDismiss();
  setBrandTitle(ORG_TITLE);
  showSelector();
  setConn(false, "CONNECTING");
  log(`Boot: dashboard uses API base: ${API_BASE || "same-origin"}`);
  startSelectorRefresh();
})();
