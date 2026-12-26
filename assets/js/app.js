/* Dezenflasyon programlarında unhedged carry
 * Veri: data/days.json, data/fx_d/<CUR>.json (BIS günlük, USD başına), data/fx_m.json (ay sonu),
 *       data/rates.json (aylık % yıllık), data/programs.json (elle düzenlenir). Üretici: scripts/build_data.py
 *
 * Hesap günlük TRY carry sitesiyle aynı (app.js position, risk.js mtm/cvr/breakeven/tailRows):
 *   R = S(t0)/S(t1) · I_C(t1)/I_C(t0) − I_F(t1)/I_F(t0)
 * Tek fark: faizler aylık. Her takvim günü, içinde bulunduğu ayın faiziyle büyür:
 *   basit yıllık   I(d+1) = I(d) · (1 + r / (100·B))
 *   efektif yıllık I(d+1) = I(d) · (1 + r/100)^(1/365)
 * Faiz olmayan günler endekste "boşluk" sayılır; boşluk içeren pozisyon hesaplanmaz.
 */
(() => {
  "use strict";
  // ── Dil ───────────────────────────────────────────────────────────────
  const params = new URLSearchParams(location.search);
  const safeGet = (k) => { try { return localStorage.getItem(k); } catch (_) { return null; } };
  const safeSet = (k, v) => { try { localStorage.setItem(k, v); } catch (_) { /* gizli mod */ } };
  let LANG = (params.get("lang") || safeGet("dzc-lang") || "tr") === "en" ? "en" : "tr";
  const isEN = () => LANG === "en";
  const L = (tr, en) => (isEN() ? en : tr);

  // ── Yardımcılar ───────────────────────────────────────────────────────
  const $ = (id) => document.getElementById(id);
  const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  const MONTHS_TR = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
  const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const nf = (x, d = 0) => (x == null || !isFinite(x)) ? "–"
    : x.toLocaleString(isEN() ? "en-US" : "tr-TR", { minimumFractionDigits: d, maximumFractionDigits: d });
  const pct = (x, d = 1) => (x == null || !isFinite(x)) ? "–"
    : isEN() ? (x < 0 ? "−" : "") + nf(Math.abs(x * 100), d) + "%" : (x < 0 ? "−%" : "%") + nf(Math.abs(x * 100), d);
  /* Pay (0–1): yuvarlama %100 ya da %0 göstermesin; 2.392'de 3 negatif "%100" değil "%99,9" yazılır */
  const share = (x) => (x == null || !isFinite(x) ? "–" : x > 0 && x < 1 && (x >= 0.995 || x < 0.005) ? pct(x >= 0.995 ? Math.min(x, 0.999) : Math.max(x, 0.001), 1) : pct(x, 0));
  const ppt = (x, d = 1) => (x == null || !isFinite(x)) ? "–" : (x < 0 ? "−" : "") + nf(Math.abs(x), d) + L(" puan", " pp");
  const num = (x, d = 2) => (x == null || !isFinite(x)) ? "–" : (x < 0 ? "−" : "") + nf(Math.abs(x), d);
  const rateTxt = (r) => (r == null || !isFinite(r)) ? "–" : pct(r / 100, Math.abs(r) >= 100 ? 0 : 2);
  const fxTxt = (x) => (x == null || !isFinite(x)) ? "–" : x >= 1000 ? nf(x, 0) : x >= 1 ? nf(x, 4) : x.toPrecision(4);
  const cls = (x) => (x == null || !isFinite(x) ? "" : x < 0 ? "neg" : x > 0 ? "pos" : "");
  const esc = (s) => String(s).replace(/[&<>"]/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[m]));
  const EPOCH = Date.UTC(1957, 0, 1);
  const iso = (d) => new Date(EPOCH + d * 864e5).toISOString().slice(0, 10);
  const dnum = (s) => Math.round((Date.parse(s.slice(0, 10)) - EPOCH) / 864e5);
  const fdate = (s) => !s ? "–" : isEN()
    ? +s.slice(8, 10) + " " + MONTHS_EN[+s.slice(5, 7) - 1] + " " + s.slice(0, 4)
    : s.slice(8, 10) + "." + s.slice(5, 7) + "." + s.slice(0, 4);
  const fmonth = (s) => (isEN() ? MONTHS_EN : MONTHS_TR)[+s.slice(5, 7) - 1] + " " + s.slice(0, 4);
  const annualize = (r, n) => (r == null || n <= 0) ? null : 1 + r <= 0 ? -1 : Math.pow(1 + r, 365 / n) - 1;
  const median = (v) => { if (!v.length) return null; const s = [...v].sort((a, b) => a - b), k = s.length >> 1; return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; };
  const mean = (v) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);

  // ── Sabitler ──────────────────────────────────────────────────────────
  const TARGETS = ["TRY", "ARS", "BRL", "CLP", "COP", "HUF", "IDR", "ILS", "INR", "MXN", "PLN", "RUB", "UYU", "ZAR"];
  const FUND = ["USD", "EUR", "JPY", "CHF", "GBP", "FRF", "NLG"];
  const NAME = {
    TRY: ["Türk lirası", "Turkish lira"], ARS: ["Arjantin pesosu", "Argentine peso"], BRL: ["Brezilya reali", "Brazilian real"],
    CLP: ["Şili pesosu", "Chilean peso"], COP: ["Kolombiya pesosu", "Colombian peso"], HUF: ["Macar forinti", "Hungarian forint"],
    IDR: ["Endonezya rupiahı", "Indonesian rupiah"], ILS: ["İsrail şekeli", "Israeli shekel"], INR: ["Hindistan rupisi", "Indian rupee"],
    MXN: ["Meksika pesosu", "Mexican peso"], PLN: ["Polonya zlotisi", "Polish zloty"], RUB: ["Rus rublesi", "Russian rouble"],
    UYU: ["Uruguay pesosu", "Uruguayan peso"], ZAR: ["Güney Afrika randı", "South African rand"],
    USD: ["ABD doları", "US dollar"], EUR: ["Euro (1999 öncesi DEM)", "Euro (DEM before 1999)"], JPY: ["Japon yeni", "Japanese yen"],
    CHF: ["İsviçre frangı", "Swiss franc"], GBP: ["İngiliz sterlini", "British pound"], FRF: ["Fransız frangı (1998'e kadar)", "French franc (to 1998)"],
    NLG: ["Hollanda guldeni (1998'e kadar)", "Dutch guilder (to 1998)"],
  };
  const nm = (c) => (NAME[c] ? NAME[c][isEN() ? 1 : 0] : c);
  const BASIS = { USD: 360, EUR: 360, CHF: 360, FRF: 360, NLG: 360 };
  const basis = (c) => BASIS[c] || 365;
  // Renk ve bayraklar: günlük sitenin EM sayfasıyla aynı olanlar korunur, yeni para birimleri eklendi
  const COLOR = { TRY: "#2474b0", ARS: "#4fa3d9", BRL: "#1b9e4b", CLP: "#9e1b32", COP: "#00a0a0", HUF: "#8c5a2b", IDR: "#7a8b00", ILS: "#3949ab",
    INR: "#c2185b", MXN: "#6a3fb5", PLN: "#d62728", RUB: "#5f6b7a", UYU: "#e377c2", ZAR: "#ef8a00" };
  const FLAG_SVG = {
    ARS: '<rect width="30" height="20" fill="#74acdf"/><rect y="6.67" width="30" height="6.67" fill="#fff"/><circle cx="15" cy="10" r="2.2" fill="#f6b40e"/>',
    BRL: '<rect width="30" height="20" fill="#009c3b"/><path d="M15 2.5 27.5 10 15 17.5 2.5 10z" fill="#ffdf00"/><circle cx="15" cy="10" r="4.6" fill="#002776"/>',
    CLP: '<rect width="30" height="20" fill="#fff"/><rect y="10" width="30" height="10" fill="#d52b1e"/><rect width="10" height="10" fill="#0039a6"/>' +
      '<path d="M5 2.6 5.9 5.3 8.7 5.3 6.4 6.9 7.3 9.6 5 7.9 2.7 9.6 3.6 6.9 1.3 5.3 4.1 5.3z" fill="#fff"/>',
    COP: '<rect width="30" height="10" fill="#fcd116"/><rect y="10" width="30" height="5" fill="#003893"/><rect y="15" width="30" height="5" fill="#ce1126"/>',
    HUF: '<rect width="30" height="6.67" fill="#cd2a3e"/><rect y="6.67" width="30" height="6.67" fill="#fff"/><rect y="13.33" width="30" height="6.67" fill="#436f4d"/>',
    IDR: '<rect width="30" height="10" fill="#ce1126"/><rect y="10" width="30" height="10" fill="#fff"/>',
    ILS: '<rect width="30" height="20" fill="#fff"/><rect y="2.2" width="30" height="2.6" fill="#0038b8"/><rect y="15.2" width="30" height="2.6" fill="#0038b8"/>' +
      '<path d="M15 6.3 18.2 11.8H11.8zM15 13.7 11.8 8.2H18.2z" fill="none" stroke="#0038b8" stroke-width=".9"/>',
    INR: '<rect width="30" height="6.67" fill="#ff9933"/><rect y="6.67" width="30" height="6.67" fill="#fff"/><rect y="13.33" width="30" height="6.67" fill="#138808"/><circle cx="15" cy="10" r="2.5" fill="none" stroke="#000080" stroke-width=".9"/>',
    MXN: '<rect width="10" height="20" fill="#006847"/><rect x="10" width="10" height="20" fill="#fff"/><rect x="20" width="10" height="20" fill="#ce1126"/><circle cx="15" cy="10" r="2" fill="#8c6a2b"/>',
    PLN: '<rect width="30" height="10" fill="#fff"/><rect y="10" width="30" height="10" fill="#dc143c"/>',
    RUB: '<rect width="30" height="6.67" fill="#fff"/><rect y="6.67" width="30" height="6.67" fill="#0039a6"/><rect y="13.33" width="30" height="6.67" fill="#d52b1e"/>',
    TRY: '<rect width="30" height="20" fill="#e30a17"/><circle cx="11" cy="10" r="5" fill="#fff"/><circle cx="12.25" cy="10" r="4" fill="#e30a17"/>' +
      '<path d="M15.2 10 16.83 9.44 16.86 7.72 17.89 9.1 19.54 8.59 18.55 10 19.54 11.41 17.89 10.9 16.86 12.28 16.83 10.56z" fill="#fff"/>',
    UYU: '<rect width="30" height="20" fill="#fff"/><rect y="2.2" width="30" height="2.2" fill="#0038a8"/><rect y="6.7" width="30" height="2.2" fill="#0038a8"/>' +
      '<rect y="11.1" width="30" height="2.2" fill="#0038a8"/><rect y="15.6" width="30" height="2.2" fill="#0038a8"/><rect width="11" height="11" fill="#fff"/><circle cx="5.5" cy="5.5" r="2.6" fill="#fcd116"/>',
    ZAR: '<rect width="30" height="10" fill="#e03c31"/><rect y="10" width="30" height="10" fill="#001489"/>' +
      '<path d="M0 0 13 10 0 20M13 10H30" stroke="#fff" stroke-width="6.6" fill="none"/><path d="M0 0 13 10 0 20M13 10H30" stroke="#007749" stroke-width="4" fill="none"/>' +
      '<path d="M0 2.6 9.6 10 0 17.4z" fill="#ffb612"/><path d="M0 4.4 7.3 10 0 15.6z" fill="#000"/>',
  };
  const flag = (c) => FLAG_SVG[c] ? `<svg class="flag" viewBox="0 0 30 20" aria-hidden="true">${FLAG_SVG[c]}</svg>` : "";
  const PCOL = ["#2474b0", "#d62728", "#1b9e4b", "#ef8a00", "#6a3fb5", "#8c5a2b", "#c2185b", "#00a0a0", "#7a8b00", "#7f7f7f", "#e377c2", "#17becf", "#bcbd22", "#1d2733"];
  /* Program renkleri: sıraya göre; güncel Türkiye programı kırmızı (kullanıcı, 2026-12-18), Şili 1978 karışmasın diye onun eski rengini alır */
  const PROG_COL = { "TRY-2023": "#e30a17", "CLP-1978": "#bcbd22" };
  const progCol = (p, q) => PROG_COL[p.id] || PCOL[q % PCOL.length];

  const S = { cache: {}, range: null, tab: "getiri", syncing: false };
  /* CDI şimdilik kapalı (kullanıcı, 2026-12-14: yeni metodoloji gelecek). Kod duruyor; açmak için true yapın:
     sekme, Programlar ayrıntısındaki CDI, Pivot'taki CDI göstergesi ve "aynı program ayı" tablosundaki CDI sütunu geri gelir. */
  const CDI_ON = false;
  const TABS = ["getiri", "risk", ...(CDI_ON ? ["cdi"] : []), "makro", "pivot", "programlar", "yontem"];
  const PEG = 0.005;   // yıllık σ %0,5'in altında: kur fiilen sabit, CVR tanımsız (oran sonsuza gider)

  // ── Arayüz durumu ─────────────────────────────────────────────────────
  const segVal = (id) => document.querySelector(`#${id} [aria-checked=true]`).dataset.v;
  const setSeg = (id, v) => { for (const b of $(id).querySelectorAll("button")) b.setAttribute("aria-checked", String(b.dataset.v === v)); };
  const cfg = () => ({
    prog: $("prog").value, c: $("target").value, f: $("fund").value,
    n: Math.max(1, Math.min(3650, Math.round(parseFloat($("days").value) || 91))),
    bps: parseInt($("margin").value, 10) || 0,
    freq: segVal("freqSeg"), ann: segVal("annSeg") === "ann", conv: segVal("convSeg"), proxy: $("useProxy").checked,
    win: parseInt(segVal("winSeg"), 10) || 91,
  });
  const chosen = () => TARGETS.filter((c) => { const x = $("ck_" + c); return x && x.checked; });
  /* Risk grafiklerinde çizilecekler: hedef her zaman başta, sonra seçili olanlar */
  const riskCurs = (k) => [k.c, ...chosen().filter((c) => c !== k.c)];
  const progById = (id) => S.P.find((p) => p.id === id) || null;
  const pEnd = (p) => (p.end ? dnum(p.end) : S.lastDay);
  /* Sermaye kontrolü notunun kaynakları (programs.json → controlsSrc); tıklama satırı seçmesin */
  const srcLinks = (p) => (p.controlsSrc && p.controlsSrc.length ? ` ${L("Kaynak", "Source")}: ` + p.controlsSrc.map((s) =>
    `<a href="${esc(s.url)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">${esc(s.label)}</a>`).join(", ") : "");
  const pLabel = (p) => `${p[isEN() ? "en" : "tr"].country} ${p.start.slice(0, 4)}–${p.end ? p.end.slice(0, 4) : L("bugün", "today")}`;

  // ── Takvim ve faiz birikimi ───────────────────────────────────────────
  function buildCalendar() {
    const R = S.R, [y0, m0] = R.start.split("-").map(Number);
    S.mStart = []; S.mIso = [];
    for (let k = 0; k <= R.n; k++) {
      const t = Date.UTC(y0, m0 - 1 + k, 1);
      S.mStart.push(Math.round((t - EPOCH) / 864e5));
      S.mIso.push(new Date(t).toISOString().slice(0, 10));
    }
    S.ND = S.mStart[R.n];                                  // son ayın ertesi gün
    S.mOf = new Int32Array(S.ND).fill(-1);
    for (let k = 0; k < R.n; k++) for (let d = S.mStart[k]; d < S.mStart[k + 1]; d++) S.mOf[d] = k;
  }
  /* Ay k için faiz (yüzde, yıllık) ve vekil mi */
  function rateM(c, k, proxy) {
    const e = S.R.cur[c];
    const v = e.rate[k];
    if (v != null) return [v, false];
    if (proxy && e.proxy && e.proxy[k] != null) return [e.proxy[k], true];
    return [null, false];
  }
  /* Kotasyon esası kaynağa göre ("kaynağa göre" ayarı, varsayılan). Oranın büyüklüğüne göre değil (eski %1.000 kuralı yapay sıçrama yaratıyordu).
     Efektif yıllık sayılan kaynaklar ve dönemleri; aylık enflasyonla sınandı (KONTROL_RAPORU, 2026-12-14):
       BRL Selic: Brezilya kotasyonu efektif yıllıktır (tüm dönem).
       ARS IMF IFS para piyasası 1991-03'e kadar: aylık faizin bileşik yıllığı (basit sayılırsa reel faiz yıllık %101, bileşikte %9).
       ILS hazine bonosu vekili (IFS): bileşik yıllık (1984–85'te basit sayılırsa aylık reel %23, bileşikte %0,2).
       UYU mevduat vekili (IMF): efektif yıllık (BCU kotasyonu; basit sayılırsa reel yıllık %50, bileşikte %21).
     Diğer bütün seriler basit yıllık (TRY, MXN, RUB'da basit yorumun reel faizi dönemin bilinen düzeyiyle uyumlu). */
  const EFF_SRC = { BRL: { rate: [null, null] }, ARS: { rate: [null, "1991-03"] }, ILS: { proxy: [null, null] }, UYU: { proxy: [null, null] } };
  const effBySource = (c, m, px) => {
    const e = EFF_SRC[c] && EFF_SRC[c][px ? "proxy" : "rate"];
    if (!e || m == null || m < 0) return !!e && !e[0] && !e[1];
    const d = S.mIso[m].slice(0, 7);
    return (!e[0] || d >= e[0]) && (!e[1] || d <= e[1]);
  };
  const convFor = (c, px, conv, m) => (conv === "mix" ? (effBySource(c, m, px) ? "eff" : "simple") : conv);
  const isEff = (c, r, conv) => conv === "eff";
  const dayLog = (c, r, conv) => (isEff(c, r, conv) ? Math.log1p(r / 100) / 365 : Math.log1p(r / 100 / basis(c)));
  /* Sürekli bileşik ACT/365 (yüzde): CVR'nin pay kısmı */
  const ccRate = (c, r, conv) => (isEff(c, r, conv) ? 100 * Math.log1p(r / 100) : 100 * 365 * Math.log1p(r / 100 / basis(c)));
  /* Takvim günü birikim endeksi (log), boşluk sayacı ve vekil gün sayacı */
  function accr(c, bps, k) {
    const key = `a|${c}|${bps}|${k.conv}|${k.proxy}`;
    if (S.cache[key]) return S.cache[key];
    const N = S.ND, Lg = new Float64Array(N + 1), G = new Int32Array(N + 1), PX = new Int32Array(N + 1);
    let lastK = -2, step = 0, ok = false, px = false;
    for (let d = 0; d < N; d++) {
      const m = S.mOf[d];
      if (m !== lastK) {
        lastK = m;
        const [r, p] = m < 0 ? [null, false] : rateM(c, m, k.proxy);
        ok = r != null && isFinite(r);
        px = p;
        if (ok) { const rr = r + bps / 100; step = dayLog(c, rr, convFor(c, p, k.conv, m)); if (!isFinite(step)) ok = false; }
      }
      Lg[d + 1] = Lg[d] + (ok ? step : 0);
      G[d + 1] = G[d] + (ok ? 0 : 1);
      PX[d + 1] = PX[d] + (ok && px ? 1 : 0);
    }
    return (S.cache[key] = { Lg, G, PX });
  }
  const USDACC = (bps, k) => accr("USD", bps, k);
  const growth = (A, a, b) => (b > S.ND || a < 0 || A.G[a] !== A.G[b] ? null : Math.exp(A.Lg[b] - A.Lg[a]));

  // ── Kur serileri ──────────────────────────────────────────────────────
  /* Hedef c, fonlama f: fonlama birimi başına c. Yalnızca iki kurun da gözlendiği günler. */
  function pair(c, f, freq) {
    const key = `p|${c}|${f}|${freq}`;
    if (S.cache[key]) return S.cache[key];
    let days, xc, xf, avgSet = null;
    if (freq === "m") {
      days = S.M.days; xc = S.M.fx[c]; xf = f === "USD" ? null : S.M.fx[f];
      avgSet = new Set([...(S.M.avg[c] || []), ...(f === "USD" ? [] : S.M.avg[f] || [])]);
    } else { days = S.days; xc = S.FX[c]; xf = f === "USD" ? null : S.FX[f]; }
    const d = [], s = [], avg = [];
    for (let i = 0; i < days.length; i++) {
      const a = xc[i], b = xf ? xf[i] : 1;
      if (a == null || b == null || !(a > 0) || !(b > 0)) continue;
      d.push(days[i]); s.push(a / b); avg.push(avgSet ? avgSet.has(i) : false);
    }
    const out = { d: Int32Array.from(d), s: Float64Array.from(s), avg, n: d.length, iso: d.map(iso) };
    return (S.cache[key] = out);
  }
  const firstAtOrAfter = (P, day) => { let a = 0, b = P.n; while (a < b) { const m = (a + b) >> 1; if (P.d[m] < day) a = m + 1; else b = m; } return a; };
  const lastAtOrBefore = (P, day) => firstAtOrAfter(P, day + 1) - 1;

  // ── Pozisyonlar ───────────────────────────────────────────────────────
  /* Her açılış gözlemi için n günlük pozisyon. Kapanış: açılış + n günden sonraki ilk gözlem.
     Kur verisinde boşluk yüzünden vade çok uzarsa (günlükte 10, ay sonunda 31 günden fazla) pozisyon atlanır. */
  function positions(k) {
    const key = `pos|${k.c}|${k.f}|${k.freq}|${k.bps}|${k.n}|${k.conv}|${k.proxy}`;
    if (S.cache[key]) return S.cache[key];
    const P = pair(k.c, k.f, k.freq), AC = accr(k.c, 0, k), AF = accr(k.f, k.bps, k), out = [];
    const slack = k.freq === "m" ? 31 : 10;
    let j = 1;
    for (let i = 0; i < P.n - 1; i++) {
      const t = P.d[i] + k.n;
      j = Math.max(j, i + 1);
      while (j < P.n && P.d[j] < t) j++;
      if (j >= P.n) break;
      if (P.d[j] - t > slack) continue;
      const gc = growth(AC, P.d[i], P.d[j]), gf = growth(AF, P.d[i], P.d[j]);
      if (gc == null || gf == null) continue;
      const r = P.s[i] / P.s[j] * gc - gf, nd = P.d[j] - P.d[i];
      const proxy = AC.PX[P.d[j]] - AC.PX[P.d[i]] > 0 || AF.PX[P.d[j]] - AF.PX[P.d[i]] > 0;
      out.push({ i, j, r, ann: annualize(r, nd), nd, fx: P.s[j] / P.s[i] - 1, gc, gf, proxy, avg: P.avg[i] || P.avg[j] });
    }
    return (S.cache[key] = out);
  }
  /* Aralıktaki kurun gerçek niteliği: günlük, haftalık (seyrek günlük), ay sonu ya da BIS aylık ortalaması */
  function fxKind(c, f, freq, a, b) {
    const P = pair(c, f, freq), i0 = firstAtOrAfter(P, a), i1 = lastAtOrBefore(P, b), n = i0 >= 0 && i1 >= i0 ? i1 - i0 + 1 : 0;
    if (!n) return { k: "none", t: L("kur yok", "no FX") };
    if (freq === "d") {
      const perYr = n / Math.max(30, P.d[i1] - P.d[i0]) * 365.25;
      return perYr < 150 ? { k: "w", t: L("seyrek kur verisi (BIS)", "sparse BIS FX data") } : { k: "d", t: L("günlük kur", "daily FX") };
    }
    let av = 0;
    for (let i = i0; i <= i1; i++) if (P.avg[i]) av++;
    const sh = av / n;
    if (sh > 0.5) return { k: "avg", sh, t: L(`aylık ortalama kur (BIS)${sh < 0.995 ? `, ayların ${pct(sh, 0)} kadarı` : ""}`, `monthly average FX (BIS)${sh < 0.995 ? `, ${pct(sh, 0)} of months` : ""}`) };
    if (sh > 0) return { k: "mix", sh, t: L(`ay sonu kuru (ayların ${pct(sh, 0)} kadarı BIS aylık ortalaması)`, `month-end FX (${pct(sh, 0)} of months BIS monthly averages)`) };
    return { k: "me", t: L("ay sonu kuru", "month-end FX") };
  }
  const inRange = (rows, P, lo, hi) => rows.filter((p) => P.d[p.i] >= lo && P.d[p.i] <= hi);
  /* i'de açılan pozisyonun t'deki değeri */
  function mtm(P, AC, AF, i, t) {
    const gc = growth(AC, P.d[i], P.d[t]), gf = growth(AF, P.d[i], P.d[t]);
    return gc == null || gf == null ? null : P.s[i] / P.s[t] * gc - gf;
  }

  // ── Volatilite ve CVR ─────────────────────────────────────────────────
  /* Kayan pencere (W takvim günü) yıllık volatilite: log değişimlerin örneklem std'si × √(gözlem sayısı / yıl).
     Günlük veride ≈ √252, haftalıkta ≈ √52, ay sonunda √12. 31 günden uzun kur boşluğundan geçen değişim sayılmaz. */
  function vol(c, f, freq, W) {
    if (freq === "m") W = Math.max(W, 365);
    const key = `v|${c}|${f}|${freq}|${W}`;
    if (S.cache[key]) return S.cache[key];
    const P = pair(c, f, freq), out = new Float64Array(P.n).fill(NaN);
    const lr = new Float64Array(P.n).fill(NaN);
    for (let t = 1; t < P.n; t++) if (P.d[t] - P.d[t - 1] <= (freq === "m" ? 62 : 31)) lr[t] = Math.log(P.s[t] / P.s[t - 1]);
    const minN = freq === "m" ? 6 : 8;
    let a = 1, n = 0, sum = 0, sq = 0;
    for (let t = 1; t < P.n; t++) {
      if (!isNaN(lr[t])) { n++; sum += lr[t]; sq += lr[t] * lr[t]; }
      while (a <= t && P.d[a] <= P.d[t] - W) { if (!isNaN(lr[a])) { n--; sum -= lr[a]; sq -= lr[a] * lr[a]; } a++; }
      if (n >= minN) out[t] = Math.sqrt(Math.max((sq - sum * sum / n) / (n - 1), 0) * n / (W / 365));
    }
    return (S.cache[key] = out);
  }
  /* Aylık CVR: her ayın son kur gözleminde, o ayın faiz farkı (ortak esas) / volatilite */
  function cvrM(k) {
    const key = `cvr|${k.c}|${k.f}|${k.freq}|${k.bps}|${k.win}|${k.conv}|${k.proxy}`;
    if (S.cache[key]) return S.cache[key];
    const P = pair(k.c, k.f, k.freq), V = vol(k.c, k.f, k.freq, k.win), out = [];
    for (let t = 0; t < P.n; t++) {
      const m = S.mOf[P.d[t]];
      if (m < 0) continue;
      if (t + 1 < P.n && S.mOf[P.d[t + 1]] === m) continue;    // ayın son gözlemi değil
      const [rc, pc] = rateM(k.c, m, k.proxy), [rf, pf] = rateM(k.f, m, k.proxy);
      const v = V[t];
      const carry = rc == null || rf == null ? null : ccRate(k.c, rc, convFor(k.c, pc, k.conv, m)) - ccRate(k.f, rf + k.bps / 100, convFor(k.f, pf, k.conv, m));
      const peg = !isNaN(v) && v < PEG;
      out.push({ t, m, day: P.d[t], carry, vol: isNaN(v) ? null : v, y: carry != null && !isNaN(v) && !peg ? carry / (v * 100) : null,
        rc, rf, proxy: pc || pf, peg });
    }
    return (S.cache[key] = out);
  }

  // ── Grafik ortak ──────────────────────────────────────────────────────
  function registerLocale() {
    Plotly.register({ moduleType: "locale", name: "tr", dictionary: {}, format: {
      days: ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"],
      shortDays: ["Paz", "Pzt", "Sal", "Çar", "Per", "Cum", "Cmt"],
      months: ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"],
      shortMonths: MONTHS_TR, date: "%d.%m.%Y", decimal: ",", thousands: ".",
    } });
  }
  const narrow = () => window.innerWidth < 700;
  const plotConfig = () => ({ responsive: true, displaylogo: false, locale: isEN() ? "en" : "tr", displayModeBar: window.innerWidth >= 700 ? "hover" : false,
    modeBarButtonsToRemove: ["lasso2d", "select2d", "autoScale2d", "zoomIn2d", "zoomOut2d"] });
  function baseLayout(ytitle) {
    const ink = css("--ink"), rule = css("--rule");
    return {
      paper_bgcolor: "rgba(0,0,0,0)", plot_bgcolor: "rgba(0,0,0,0)",
      font: { family: css("--sans") || "IBM Plex Sans, sans-serif", color: ink, size: 12.5 },
      margin: { l: 62, r: 18, t: narrow() ? 50 : 36, b: narrow() ? 64 : 44 }, hovermode: "x unified", dragmode: "zoom",
      hoverlabel: { bgcolor: "#ffffff", bordercolor: rule, font: { color: ink, size: 12.5 } },
      legend: narrow() ? { orientation: "h", x: 0, y: -0.12, yanchor: "top" } : { orientation: "h", x: 1, xanchor: "right", y: 1.02, yanchor: "bottom" },
      xaxis: { type: "date", showgrid: true, gridcolor: css("--grid"), griddash: "dot", linecolor: css("--ink-2"), tickcolor: rule,
        hoverformat: L("%d.%m.%Y", "%d %b %Y") },
      yaxis: { fixedrange: true, showgrid: true, gridcolor: css("--grid"), griddash: "dot", zerolinecolor: ink, zerolinewidth: 1.2,
        title: { text: ytitle, font: { color: css("--muted"), size: 12 } } },
    };
  }
  function msg(gd, text) {
    if (gd.data) {
      Plotly.react(gd, [], { paper_bgcolor: "rgba(0,0,0,0)", plot_bgcolor: "rgba(0,0,0,0)", xaxis: { visible: false }, yaxis: { visible: false },
        annotations: [{ text, showarrow: false, xref: "paper", yref: "paper", x: 0.5, y: 0.5, font: { color: css("--muted"), size: 14 } }] }, plotConfig());
      gd.__traces = null;
      return;
    }
    gd.innerHTML = `<p class="chart-msg">${text}</p>`;
  }
  const clearMsg = (gd) => { if (gd.querySelector(".chart-msg")) gd.innerHTML = ""; };
  /* Program dönemleri: seçili para biriminin bütün programları açık gölge, seçili program koyu; bitiş çizgisi */
  function progShapes(c, selId) {
    const shapes = [], ann = [];
    for (const p of S.P) {
      if (p.cur !== c) continue;
      const sel = p.id === selId, a = p.start, b = iso(pEnd(p));   // gölge ve çıkış çizgisi her programda; ad etiketi ve olay ▼ işaretleri yalnız seçili programda (kullanıcı, 2026-12-15)
      shapes.push({ type: "rect", xref: "x", yref: "paper", x0: a, x1: b, y0: 0, y1: 1, layer: "below", line: { width: 0 },
        fillcolor: sel ? "rgba(36,116,176,0.13)" : "rgba(36,116,176,0.06)" });
      if (p.end) shapes.push({ type: "line", xref: "x", yref: "paper", x0: b, x1: b, y0: 0, y1: 1,
        line: { color: p.crisis ? css("--loss") : css("--muted"), width: 1.2, dash: "dash" } });
      if (!sel) continue;
      ann.push({ x: a, y: 1, xref: "x", yref: "paper", xanchor: "left", yanchor: "top", showarrow: false, xshift: 4, yshift: -15, name: "prog|" + b,   // olay ▼ işaretleri en üst satırda, program adı bir alt satırda
        text: esc(pLabel(p)), font: { size: 11, color: css("--muted") }, bgcolor: "rgba(255,255,255,.8)" });
      for (const e of p.events || []) {                // program olayları: renkli ince dikey çizgi, üstte ▼ (açıklama üzerine gelince)
        const x = e.d.length === 7 ? e.d + "-15" : e.d, col = EVT[e.type][2];
        shapes.push({ type: "line", xref: "x", yref: "paper", x0: x, x1: x, y0: 0, y1: 1, layer: "below", line: { color: col, width: 1, dash: "dot" } });
        ann.push({ x, y: 1, xref: "x", yref: "paper", xanchor: "center", yanchor: "top", showarrow: false, name: "ev|" + x, text: "▼", font: { size: 11, color: col },
          hovertext: `${e.d.length === 7 ? fmonth(e.d + "-01") : fdate(e.d)} · ${EVT[e.type][isEN() ? 1 : 0]}: ${esc(e[isEN() ? "en" : "tr"])}`, hoverlabel: { bgcolor: "#fff", bordercolor: col, font: { color: css("--ink"), size: 12 } } });
      }
    }
    return { shapes, ann };
  }
  /* Olay türleri: ad (tr, en) ve renk */
  const EVT = { band: ["Bant / rejim ayarı", "Band / regime change", "#2474b0"], deval: ["Devalüasyon", "Devaluation", "#d62728"], float: ["Çıpanın kaldırılması", "End of the anchor / float", "#8b0000"],
    bank: ["Bankacılık krizi", "Banking crisis", "#ef8a00"], default: ["Temerrüt / borç değişimi", "Default / debt exchange", "#6a3fb5"], regime: ["Yeni para politikası rejimi", "New monetary regime", "#1b9e4b"],
    policy: ["Para politikası kararı", "Policy decision", "#00a0a0"] };
  /* Çok para birimli grafiklerde y ekseni: hedefin %1–99 ve diğerlerinin %5–95 yüzdelikleri (zero: sıfır dahil; floor/cap: sınır).
     Eksenin dışında kalan değerler kenarda ▲/▼ ile gösterilir; gerçek değer hover'da. Hedef dışındaki çizgiler soluk. */
  function peerAxis(traces, tgt, lo, hi, o = {}) {
    const q = (s, p) => { const i = (s.length - 1) * p, f = Math.floor(i); return s[f] + (s[Math.min(f + 1, s.length - 1)] - s[f]) * (i - f); };
    const grp = (t) => t.legendgroup || t.name, T = [], O = [];
    const crowd = new Set(traces.filter((t) => t.mode !== "markers").map(grp)).size > 7;   // kalabalıkta diğerleri daha soluk
    for (const t of traces) {
      if (t.mode === "markers") continue;
      const own = grp(t) === tgt;
      if (!own) t.opacity = crowd ? 0.35 : 0.55;
      t.x.forEach((d, i) => { const v = t.y[i]; if (v != null && isFinite(v) && d >= lo && d <= hi) (own ? T : O).push(v); });
    }
    let mn = o.zero ? 0 : Infinity, mx = o.zero ? 0 : -Infinity;
    const take = (a, p1, p2) => { if (!a.length) return; a.sort((x, y) => x - y); mn = Math.min(mn, q(a, p1)); mx = Math.max(mx, q(a, p2)); };
    const tq = o.tq || [0.01, 0.99];
    take(T, tq[0], tq[1]); take(O, 0.05, 0.95);
    if (!isFinite(mn)) return { range: [-1, 1], edge: [], n: 0 };
    if (o.cap != null) mx = Math.min(mx, o.cap);
    if (mx - mn < 1e-9) mx = mn + 1;
    const pad = (mx - mn) * 0.06, r = [o.floor != null ? o.floor : mn - pad, mx + pad], edge = [];
    let n = 0;
    for (const t of traces) {
      if (t.mode === "markers") continue;
      const xs = [], ys = [], cd = [], sym = [];
      t.x.forEach((d, i) => {
        const v = t.y[i];
        if (v == null || !isFinite(v) || d < lo || d > hi) return;
        if (v > r[1]) { xs.push(d); ys.push(r[1]); sym.push("triangle-up"); cd.push(v); }
        else if (v < r[0]) { xs.push(d); ys.push(r[0]); sym.push("triangle-down"); cd.push(v); }
      });
      if (!xs.length) continue;
      n += xs.length;
      const own = grp(t) === tgt;
      edge.push({ type: "scatter", mode: "markers", x: xs, y: ys, customdata: cd, cliponaxis: false, showlegend: false, legendgroup: grp(t),
        marker: { symbol: sym, size: own ? 7 : 5, color: t.line.color, opacity: own ? 0.95 : 0.5 },
        hovertemplate: `${esc(grp(t))}: %{customdata:,.${o.dec == null ? 1 : o.dec}f}${o.unit || ""} <span style="color:#6b7682">(${L("eksen dışında", "off scale")})</span><extra></extra>` });
    }
    return { range: r, edge, n };
  }
  /* Uzun aralıkta (3 yıldan geniş) günlük seriyi ayın son gözlemine indir: 14 para birimi × 40 yılın günlük çizgisi okunmuyor */
  const LONG_SPAN = 3 * 365;
  const monthEndIdx = (P, a, b) => { const out = []; for (let i = a; i <= b; i++) if (i === b || S.mOf[P.d[i + 1]] !== S.mOf[P.d[i]]) out.push(i); return out; };
  /* Çok para birimli grafiklerde lejant yok: renkler üstteki bayraklı seçimdeki gibi (lejant 3 satıra taşıp grafiğin üstüne biniyordu) */
  const noLegend = (layout) => { layout.showlegend = false; layout.margin.t = 14; return layout; };
  const offTxt = (n, p = "1–99") => L(" Kesikli çizgiler vekil faiz kullanılan dönemleri gösterir.", " Dashed lines indicate proxy rates.") + (n ? L(` ▲▼ eksen dışındaki ${nf(n)} gözlemi belirtir. Yüzdelik aralıklar hedef için ${p}, diğerleri için 5–95’tir.`,
    ` ▲▼ marks ${nf(n)} off-scale observations. Percentile ranges are ${p} for the target and 5–95 for peers.`) : "");
  /* Program etiketleri: görünen aralıkta değilse gizle, solda kalanı içeri al, sağ kenara yakınsa sağa yasla; okunur arka plan */
  function tidyAnn(layout) {
    const xr = layout.xaxis && layout.xaxis.range;
    if (!layout.annotations || !xr || typeof xr[0] !== "string") return layout;
    const a0 = dnum(xr[0]), a1 = dnum(xr[1]), w = Math.max(1, a1 - a0);
    layout.annotations = layout.annotations.filter((a) => {
      if (a.name && a.name.startsWith("ev|")) { const d = dnum(a.name.slice(3)); return d >= a0 && d <= a1; }
      if (!a.name || !a.name.startsWith("prog|")) return true;
      const s = dnum(String(a.x)), e = dnum(a.name.slice(5));
      if (e < a0 || s > a1) return false;
      a.bgcolor = "rgba(255,255,255,0.78)"; a.borderpad = 2;
      const x = Math.max(s, a0);
      if ((x - a0) / w > 0.78) { a.x = iso(Math.min(e, a1)); a.xanchor = "right"; a.xshift = -4; } else { a.x = iso(x); a.xanchor = "left"; a.xshift = 4; }
      return true;
    });
    return layout;
  }
  function yRange(traces, lo, hi, zero) {
    let mn = zero ? 0 : Infinity, mx = zero ? 0 : -Infinity;
    for (const t of traces) t.x.forEach((d, i) => { const v = t.y[i]; if (v != null && isFinite(v) && d >= lo && d <= hi) { if (v < mn) mn = v; if (v > mx) mx = v; } });
    if (!isFinite(mn)) return [-1, 1];
    const pad = Math.max((mx - mn) * 0.08, 0.05);
    return [mn - pad, mx + pad];
  }
  /* Solid ve kesikli (vekil faiz) parçalar, birleşim noktasında değen iki iz */
  function splitTraces(xs, ys, flags, base, dashName) {
    const mx = [], my = [], px = [], py = [];
    let prev = null;
    for (let i = 0; i < xs.length; i++) {
      const y = ys[i], p = !!flags[i];
      if (y == null || !isFinite(y)) { mx.push(xs[i]); my.push(null); px.push(xs[i]); py.push(null); prev = null; continue; }
      const join = prev !== null && prev !== p;
      mx.push(xs[i]); my.push(!p || join ? y : null);
      px.push(xs[i]); py.push(p || join ? y : null);
      prev = p;
    }
    const out = [];
    if (my.some((v) => v != null)) out.push(Object.assign({}, base, { x: mx, y: my }));
    if (py.some((v) => v != null)) out.push(Object.assign({}, base, { x: px, y: py, name: dashName || base.name, showlegend: !!dashName,
      line: Object.assign({}, base.line, { dash: "dash" }) }));
    return out;
  }

  // ── Aralık ────────────────────────────────────────────────────────────
  function progRange(p) { const a = dnum(p.start), b = pEnd(p); return [a - 365, Math.min(S.lastDay, b + 365)]; }
  /* Para biriminin faiz verisinin (vekil dahil, açıksa) başladığı ve bittiği gün */
  function rateSpan(c, proxy) {
    const e = S.R.cur[c], has = (m) => e.rate[m] != null || (proxy && e.proxy && e.proxy[m] != null);
    let a = 0, b = S.R.n - 1;
    while (a < S.R.n && !has(a)) a++;
    while (b >= 0 && !has(b)) b--;
    return a > b ? null : [S.mStart[a], S.mStart[b + 1] - 1];
  }
  /* "Tüm dönem": anlamlı verinin aralığı. Kur ve iki faiz birlikte varsa onların kesişimi;
     faiz hiç yoksa (ör. Şili 1978–82) yalnızca kur. 1957'den başlayan kur tek başına aralığı açmaz. */
  function fullRange(k) {
    const P = pair(k.c, k.f, k.freq);
    if (!P.n) return [0, S.lastDay];
    let a = P.d[0], b = P.d[P.n - 1];
    const rc = rateSpan(k.c, k.proxy), rf = rateSpan(k.f, k.proxy);
    if (rc && rf) {
      const a2 = Math.max(a, rc[0], rf[0]);
      if (b - a2 > 60) a = a2;
    }
    return [a, b];
  }
  const MIN_SPAN = 31;
  const minSpan = ([lo, hi]) => { if (hi < lo) [lo, hi] = [hi, lo]; if (hi - lo < MIN_SPAN) { const c = (lo + hi) / 2; lo = Math.round(c - MIN_SPAN / 2); hi = lo + MIN_SPAN; } return [lo, hi]; };
  /* Seçili aralık anlamlı verinin içine çekilir ve en az bir ay genişlikte tutulur (günlük sitedeki clampRange) */
  function range(k) {
    const [f0, f1] = fullRange(k);
    if (!S.range) return [f0, f1];
    let [lo, hi] = S.range;
    if (hi < lo) [lo, hi] = [hi, lo];
    if (hi - lo < MIN_SPAN) { const c = (lo + hi) / 2; lo = Math.round(c - MIN_SPAN / 2); hi = lo + MIN_SPAN; }
    const w = hi - lo;
    if (w >= f1 - f0) return [f0, f1];
    if (lo < f0) { lo = f0; hi = f0 + w; }
    if (hi > f1) { hi = f1; lo = f1 - w; }
    return [lo, hi];
  }
  function syncInputs(k) {
    const [lo, hi] = range(k);
    $("dFrom").value = iso(lo); $("dTo").value = iso(hi);
  }
  function bindZoom(gd) {
    if (gd.__bound) return;
    gd.__bound = true;
    gd.on("plotly_relayout", (ev) => {
      if (S.syncing || !ev) return;
      if (S.tab === "pivot" && S.pvMode === "ev") {          // olay zamanı ekseni: ay cinsinden ayrı pencere
        if (ev["xaxis.autorange"]) { S.pvEv = null; (S.tab === "pivot" ? pvLater : renderAll)(); return; }
        const a = ev["xaxis.range[0]"] != null ? ev["xaxis.range[0]"] : ev["xaxis.range"] && ev["xaxis.range"][0];
        const b = ev["xaxis.range[1]"] != null ? ev["xaxis.range[1]"] : ev["xaxis.range"] && ev["xaxis.range"][1];
        if (a == null || b == null) return;
        S.pvEv = [+a, +b]; (S.tab === "pivot" ? pvLater : renderAll)(); return;
      }
      if (ev["xaxis.autorange"]) { S.range = null; (S.tab === "pivot" ? pvLater : renderAll)(); return; }
      const a = ev["xaxis.range[0]"] != null ? ev["xaxis.range[0]"] : ev["xaxis.range"] && ev["xaxis.range"][0];
      const b = ev["xaxis.range[1]"] != null ? ev["xaxis.range[1]"] : ev["xaxis.range"] && ev["xaxis.range"][1];
      if (a == null || b == null) return;
      S.range = [dnum(String(a)), dnum(String(b))];
      S.range = S.tab === "pivot" ? minSpan(S.range) : range(cfg());
      (S.tab === "pivot" ? pvLater : renderAll)();
    });
  }

  // ── Getiri sekmesi ────────────────────────────────────────────────────
  function renderProgNote(k) {
    const p = progById(k.prog), parts = [];
    if (p) {
      const t = p[isEN() ? "en" : "tr"];
      parts.push(`<b>${esc(pLabel(p))}</b> · ${esc(t.regime)} · <span class="tag ${p.crisis ? "crisis" : p.end ? "ok" : "on"}">${esc(t.outcome)}</span> · ${fdate(p.start)} – ${p.end ? fdate(p.end) : L("sürüyor", "ongoing")}`);
      if (t.controls) parts.push(`<span class="dim">${L("Sermaye kontrolleri", "Capital controls")}: ${esc(t.controls)} ${L("Hesaplama, bu kısıtları dikkate almaz.", "Returns exclude the effects of these restrictions.")}${srcLinks(p)}</span>`);
      const cov = coverage(p, k);
      const fx = fxKind(p.cur, k.f, cov.daily ? "d" : "m", dnum(p.start), pEnd(p));
      parts.push(L(
        `Faiz verisi ${pct(cov.rate, 0)}${cov.proxy ? ` · Vekil faiz ${pct(cov.proxy, 0)}` : ""} · ${fx.t}${fx.k === "avg" ? ". Aylık ortalamalar kur sıçramalarını gizleyebilir." : ""}`,
        `Rate coverage ${pct(cov.rate, 0)}${cov.proxy ? ` · Proxy rates ${pct(cov.proxy, 0)}` : ""} · ${fx.t}${fx.k === "avg" ? ". Monthly averages can mask sharp FX moves." : ""}`));
      if (cov.rate === 0) parts.push(`<span class="warn">${L("Program döneminde getiri hesabı için hedef faiz verisi eksik.", "Target-currency rates are unavailable for the program return calculation.")}</span>`);
    }
    if (k.c === "TRY") parts.push(`<span class="dim">${L("2002 sonrası TRY faizi, TCMB gecelik borçlanma faizidir.", "TRY uses the CBRT overnight borrowing rate after 2002.")}</span>`);
    if (k.freq === "d" && !pair(k.c, k.f, "d").n) parts.push(`<span class="warn">${L("Bu çift için günlük kur yok; ay sonu görünümüne geçin.", "No daily FX for this pair; switch to month-end.")}</span>`);
    $("progNote").innerHTML = parts.join("<br>");
  }
  function coverage(p, k) {
    const a = dnum(p.start), b = pEnd(p), m0 = S.mOf[a], m1 = S.mOf[Math.min(b, S.ND - 1)];
    let n = 0, r = 0, px = 0;
    for (let m = m0; m <= m1; m++) { n++; const [v, isPx] = rateM(p.cur, m, k.proxy); if (v != null) { r++; if (isPx) px++; } }
    const P = pair(p.cur, k.f, "d"), cnt = Math.max(0, lastAtOrBefore(P, b) - firstAtOrAfter(P, a) + 1);
    return { rate: n ? r / n : 0, proxy: n ? px / n : 0, daily: cnt >= 0.5 * (b - a) * 5 / 7 && cnt > 20 };
  }
  /* Tarih ekseni: etiketler kılavuz çizgilerinin tam altında (günlük sitedeki xTicks, uzun dönemler için genişletildi) */
  function xTicks(days) {
    const base = { tick0: "1957-01-01", ticklabelmode: "instant", tickangle: 0 };
    const steps = narrow()
      ? [[15000, "M120", "%Y"], [6000, "M60", "%Y"], [2600, "M24", "%Y"], [700, "M12", "%Y"], [330, "M6", "%b %Y"], [120, "M3", "%b %y"], [0, "M1", "%b %y"]]
      : [[20000, "M120", "%Y"], [9000, "M60", "%Y"], [4500, "M24", "%Y"], [900, "M12", "%Y"], [300, "M3", "%b %Y"], [0, "M1", "%b %Y"]];
    const s = steps.find(([d]) => days > d) || steps[steps.length - 1];
    return { ...base, dtick: s[1], tickformat: s[2] };
  }
  /* Ana grafik araç çubuğu: günlük sitedeki gibi çift tık kapalı, "tüm dönem" düğmesi; ek olarak program dönemi */
  function resetMain() { const p = progById($("prog").value); S.range = p ? progRange(p) : null; renderAll(); }
  const mainConfig = () => Object.assign(plotConfig(), { doubleClick: false,
    modeBarButtonsToRemove: ["lasso2d", "select2d", "autoScale2d", "zoomIn2d", "zoomOut2d", "resetScale2d"],
    modeBarButtonsToAdd: [{ name: L("Program dönemi", "Program window"), icon: Plotly.Icons.home, click: resetMain },
      { name: L("Tüm dönem", "Full period"), icon: Plotly.Icons.autoscale, click: () => { S.range = null; renderAll(); } }] });
  /* Aynı birikimi veren sabit oran (yıllık %, basit, esas B): günlük sitedeki avgRate */
  const avgRate = (g, nd, B) => (g == null || nd <= 0 ? null : (Math.pow(g, 1 / nd) - 1) * B * 100);
  function renderMain(k) {
    const gd = $("mainChart"), P = pair(k.c, k.f, k.freq);
    let [lo, hi] = range(k);
    const fTxt = k.bps ? `${k.f} + ${k.bps} bps` : k.f;
    const close = S.dateMode === "close";
    setSeg("dateSeg", close ? "close" : "open");
    $("mainTitle").textContent = (k.ann ? L("Yıllıklandırılmış carry getirisi", "Annualised carry return") : L("Carry getirisi", "Carry return")) +
      ` · ${k.c} · ${fTxt} ${L("fonlama", "funding")} · ${nf(k.n)} ${L("gün", "days")}` +
        (close ? L(" · Kapanış tarihi", " · Closing date") : L(" · Açılış tarihi", " · Opening date"));
    const rows = positions(k);
    S.mainRows = []; S.mainP = P;
    if (!P.n) return msg(gd, L("Bu çift için kur verisi yok.", "No FX data for this pair."));
    if (!rows.length) { $("stats").innerHTML = ""; $("mainCaption").textContent = ""; return msg(gd, L("Bu çift ve ayarlar için tamamlanmış pozisyon yok (faiz verisi eksik olabilir). Daha kısa bir vade girin ya da başka bir dönem seçin.", "No completed trades for this pair and settings (rate data may be missing). Enter a shorter holding period or choose another period.")); }
    clearMsg(gd);
    S.mainRows = rows;
    // açılış günleri arasında veri boşluğu varsa çizgi kopsun
    const x = [], y = [], cd = [], px = [], idx = [];
    const gap = k.freq === "m" ? 62 : 20;
    rows.forEach((p, q) => {
      const xi = close ? p.j : p.i;
      if (q && P.d[p.i] - P.d[rows[q - 1].i] > gap) { x.push(P.iso[xi]); y.push(null); cd.push(null); px.push(false); idx.push(-1); }
      x.push(P.iso[xi]); y.push((k.ann ? p.ann : p.r) * 100); idx.push(q); px.push(p.proxy);
      const ac = avgRate(p.gc, p.nd, basis(k.c)), af = avgRate(p.gf, p.nd, basis(k.f));
      cd.push([pct(p.r, 2), pct(p.ann, 2), fdate(P.iso[close ? p.i : p.j]), nf(p.nd), rateTxt(ac), rateTxt(af), pct(p.fx, 2), pct(p.gc - 1, 2),
        (p.avg ? L(" · aylık ortalama kur", " · monthly-average FX") : "") + (p.proxy ? L(" · vekil faiz", " · proxy rate") : "")]);
    });
    S.mainIdx = idx;
    const gain = css("--gain"), loss = css("--loss");
    const hov = (k.ann
      ? `<b>${L("Yıllıklandırılmış", "Annualised")}: %{customdata[1]}</b><br>${L("Carry getirisi", "Carry return")}: %{customdata[0]}<br>`
      : `<b>${L("Carry getirisi", "Carry return")}: %{customdata[0]}</b><br>${L("Yıllıklandırılmış", "Annualised")}: %{customdata[1]}<br>`) +
      `${close ? L("Açılış", "Open") : L("Kapanış", "Close")}: %{customdata[2]} (%{customdata[3]} ${L("gün", "days")})<br>` +
      `${L(`${k.c} getirisi`, `${k.c} return`)}: %{customdata[7]} · ${k.c}/${k.f}: %{customdata[6]}<br>` +
      `${k.c} ${L("ort.", "avg.")}: %{customdata[4]} · ${fTxt} ${L("ort.", "avg.")}: %{customdata[5]}%{customdata[8]}<extra></extra>`;
    const traces = [
      { x, y: y.map((v) => (v == null ? null : Math.max(v, 0))), type: "scatter", mode: "lines", line: { width: 0 },
        fill: "tozeroy", fillcolor: gain + "59", hoverinfo: "skip", showlegend: false, connectgaps: false },
      { x, y: y.map((v) => (v == null ? null : Math.min(v, 0))), type: "scatter", mode: "lines", line: { width: 0 },
        fill: "tozeroy", fillcolor: loss + "59", hoverinfo: "skip", showlegend: false, connectgaps: false },
      { x, y, name: L("Carry getirisi", "Carry return"), type: "scatter", mode: "lines", line: { color: css("--accent"), width: 2 },
        customdata: cd, hovertemplate: hov, connectgaps: false },
    ];
    if (px.some(Boolean)) {                  // vekil faizli açılışlar: ana çizginin üstünde kesikli beyaz şerit
      traces.push({ x, y: y.map((v, q) => (px[q] ? v : null)), type: "scatter", mode: "lines", hoverinfo: "skip", showlegend: false,
        line: { color: "#ffffff", width: 1, dash: "dot" }, connectgaps: false });
    }
    const ink = css("--ink"), rule = css("--rule");
    // tamamlanmamış işlemler: son vadesi dolan açılıştan veri sonuna kadar "henüz gözlenmedi" (yalnızca açılış ekseninde)
    const lastOpen = P.d[rows[rows.length - 1].i], dataEnd = P.d[P.n - 1];
    if (!S.range) { lo = Math.max(lo, P.d[close ? rows[0].j : rows[0].i]); hi = close ? Math.min(hi, P.d[rows[rows.length - 1].j]) : Math.max(lastOpen, Math.min(hi, dataEnd)); }
    const vis = rows.filter((p) => { const d = P.d[close ? p.j : p.i]; return d >= lo && d <= hi; }).map((p) => (k.ann ? p.ann : p.r) * 100).filter((v) => isFinite(v));
    let mn = Math.min(...vis), mx = Math.max(...vis);
    if (!vis.length) { mn = -1; mx = 1; }
    const pad = Math.max((mx - mn) * 0.08, 0.05);
    const sh = progShapes(k.c, k.prog);
    const layout = {
      paper_bgcolor: "rgba(0,0,0,0)", plot_bgcolor: "rgba(0,0,0,0)",
      font: { family: css("--sans") || "IBM Plex Sans, sans-serif", color: ink, size: 12.5 },
      margin: { l: 58, r: 18, t: 48, b: 44 }, hovermode: "x", dragmode: "zoom", showlegend: false,
      hoverlabel: { bgcolor: "#ffffff", bordercolor: rule, align: "left", namelength: 0, font: { color: ink, size: 12.5 } },
      xaxis: { type: "date", showgrid: true, gridcolor: css("--grid"), griddash: "dot", linecolor: css("--ink-2"), tickcolor: rule,
        showspikes: true, spikemode: "across", spikesnap: "data", spikedash: "dot", spikethickness: 1, spikecolor: css("--ink-2"),
        hoverformat: close ? L("%d.%m.%Y kapanış", "Close: %d %b %Y") : L("%d.%m.%Y açılış", "Open: %d %b %Y"), ...xTicks(hi - lo), ticks: "outside", ticklen: 5, range: [iso(lo), iso(hi)], autorange: false },
      yaxis: { fixedrange: true, showgrid: true, gridcolor: css("--grid"), griddash: "dot", zerolinecolor: ink, zerolinewidth: 1.2,
        range: [mn - pad, mx + pad], autorange: false, ticksuffix: "%", exponentformat: "none", separatethousands: true,
        title: { text: k.ann ? L(`Yıllıklandırılmış getiri (%, ${nf(k.n)} günlük vade)`, `Annualised return (%, ${nf(k.n)}-day holding)`)
          : L(`${nf(k.n)} günlük getiri (%)`, `${nf(k.n)}-day return (%)`), font: { color: css("--muted"), size: 12 } } },
      shapes: sh.shapes, annotations: sh.ann,
    };
    if (!close && dataEnd - lastOpen > 3 && hi > lastOpen) {
      layout.shapes.push({ type: "rect", xref: "x", yref: "paper", x0: iso(lastOpen), x1: iso(dataEnd), y0: 0, y1: 1, layer: "below", line: { width: 0 }, fillcolor: "rgba(120,130,140,0.12)" });
      layout.annotations.push({ x: iso(lastOpen + (dataEnd - lastOpen) / 2), y: 0.5, xref: "x", yref: "paper", showarrow: false, textangle: -90, font: { size: 11, color: css("--muted") },
        text: L(`henüz gözlenmedi: vade ${fdate(iso(dataEnd))} sonrasına düşüyor`, `not yet observed: maturity falls after ${fdate(iso(dataEnd))}`) });
    }
    // hesaplamada seçili açılış günü
    const cs = $("cStart").value;
    if (cs && cs >= iso(lo) && cs <= iso(hi)) layout.shapes.push({ type: "line", xref: "x", yref: "paper", x0: cs, x1: cs, y0: 0, y1: 1, line: { color: css("--accent"), width: 1.5 } });
    S.syncing = true; Plotly.react(gd, traces, tidyAnn(layout), mainConfig()); S.syncing = false;
    bindZoom(gd);
    if (!gd.__clickBound) {
      gd.__clickBound = true;
      gd.on("plotly_click", onMainClick);
      gd.on("plotly_doubleclick", resetMain);
    }

    const fx = fxKind(k.c, k.f, k.freq, lo, hi).t;
    $("mainCaption").textContent = L(
      `Getiri ${k.f} cinsindendir. Veriler · aylık faizler ve ${fx}.`,
      `Returns are in ${k.f}, based on monthly rates and ${fx}.`);
    renderStats(k, rows, P, close ? lo - k.n : lo, close ? hi - k.n : hi);   // istatistikler hep açılış tarihine göre
  }
  // Tek tık hesaplamayı o günden başlatır; çift tık program dönemine döner (günlük sitedeki gibi)
  let clickTimer = null, ignoreUntil = 0;
  function onMainClick(e) {
    if (Date.now() < ignoreUntil) return;
    if (clickTimer) { clearTimeout(clickTimer); clickTimer = null; ignoreUntil = Date.now() + 450; return; }
    const p = e.points.find((q) => q.curveNumber === 2) || e.points[0];
    if (!p) return;
    clickTimer = setTimeout(() => {
      clickTimer = null;
      const q = S.mainIdx && S.mainIdx[p.pointIndex], row = q != null && q >= 0 ? S.mainRows[q] : null;
      if (!row) return;
      $("cStart").value = S.mainP.iso[row.i];
      $("cDays").value = cfg().n;
      renderAll();
      $("hesap").scrollIntoView({ behavior: "smooth", block: "start" });
    }, 330);
  }
  function describe(vals) {
    const v = vals.filter((x) => x != null && isFinite(x));
    if (!v.length) return null;
    const s = [...v].sort((a, b) => a - b), m = s.length >> 1;
    return { n: v.length, pos: v.filter((x) => x > 0).length / v.length, med: s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2,
      mean: v.reduce((a, b) => a + b, 0) / v.length, min: s[0], max: s[s.length - 1] };
  }
  /* Günlük sitedeki updateStats: üç ana gösterge, görünen aralık ve iki özet satırı */
  function renderStats(k, rows, P, lo, hi) {
    const inR = inRange(rows, P, lo, hi);
    if (!inR.length) { $("stats").innerHTML = ""; return; }
    const main = describe(inR.map((p) => (k.ann ? p.ann : p.r)));
    const unit = k.ann ? L("yıllıklandırılmış getiri", "annualised return") : L(`${nf(k.n)} günlük getiri`, `${nf(k.n)}-day return`);
    const sign = (x) => (x < 0 ? " neg" : x > 0 ? " pos" : "");
    const kpis = !main ? "" : `<div class="kpis">` +
      `<div class="kpi"><span class="kpi-l">${L("Kârlı işlemlerin oranı", "Profitable trades")}</span><b class="kpi-v">${share(main.pos)}</b>` +
      `<span class="kpi-s">${L(`${nf(Math.round(main.pos * main.n))} / ${nf(main.n)} açılış günü`, `${nf(Math.round(main.pos * main.n))} of ${nf(main.n)} opening days`)}</span></div>` +
      `<div class="kpi"><span class="kpi-l">${L("Medyan", "Median")}</span><b class="kpi-v${sign(main.med)}">${pct(main.med)}</b><span class="kpi-s">${unit}</span></div>` +
      `<div class="kpi"><span class="kpi-l">${L("Ortalama", "Mean")}</span><b class="kpi-v${sign(main.mean)}">${pct(main.mean)}</b><span class="kpi-s">${unit}</span></div></div>`;
    const row = (label, st) => !st ? "" :
      `<div class="row"><span class="k">${label}</span><span>${L("Pozitif", "Positive")}: <b>${share(st.pos)}</b></span>` +
      `<span>${L("Medyan", "Median")}: <b>${pct(st.med)}</b></span><span>${L("Ortalama", "Mean")}: <b>${pct(st.mean)}</b></span>` +
      `<span>${L("En düşük", "Min")}: <b>${pct(st.min)}</b></span><span>${L("En yüksek", "Max")}: <b>${pct(st.max)}</b></span></div>`;
    // kapsam: istatistikler programa mı, görünen aralığa (tüm tarihe) mı ait — grafiğin hemen altında açıkça
    const p = progById(k.prog), whole = !S.range;
    const pa = p ? dnum(p.start) : null, pb = p ? pEnd(p) : null, onProg = p && Math.abs(lo - pa) <= 45 && Math.abs(hi - pb) <= 45;
    const scopeTxt = onProg ? L("Seçili program", "Selected program") : whole ? L("Tüm dönem", "Full period") : L("Seçili dönem", "Selected period");
    const pR = p && p.cur === k.c ? describe(inRange(rows, P, pa, pb).map((q) => (k.ann ? q.ann : q.r))) : null;
    const scope = `<div class="scope"><span><b>${scopeTxt}</b> · ${fdate(P.iso[inR[0].i])} – ${fdate(P.iso[inR[inR.length - 1].i])} · ${nf(inR.length)} ${L("pozisyon", "trades")}</span>` +
      (p && !onProg ? ` <button type="button" class="mini" id="scopeProg">${L("Yalnızca seçili program", "Selected program only")}</button>` : "") + `</div>`;
    $("stats").innerHTML = scope + kpis +
      (pR && !onProg ? row(L(`Program içinde açılanlar (${esc(pLabel(p))})`, `Opened inside the program (${esc(pLabel(p))})`), pR) : "") +
      `<div class="row"><span>${L("Görünen aralık", "Visible range")}: <b>${fdate(P.iso[inR[0].i])} – ${fdate(P.iso[inR[inR.length - 1].i])}</b></span>` +
      `<span>${L("Açılış günü sayısı", "Opening days")}: <b>${nf(inR.length)}</b></span>` +
      `<span>${L("Ortalama kur değişimi", "Mean FX change")}: <b>${pct(mean(inR.map((p) => p.fx)))}</b></span></div>` +
      row(L(`Carry getirisi (${k.c}, ${nf(k.n)} gün)`, `Carry return (${k.c}, ${nf(k.n)} days)`), describe(inR.map((p) => p.r))) +
      row(L("Yıllıklandırılmış", "Annualised"), describe(inR.map((p) => p.ann)));
    const sp = $("scopeProg");
    if (sp) sp.addEventListener("click", () => { const pp = progById($("prog").value); if (pp) { S.range = progRange(pp); renderAll(); } });
  }
  /* 12 aylık TÜFE enflasyonu (macro.json → inf; 1 IMF, 2 IMF IFS) */
  const infAt = (c, m) => { const a = S.MAC && S.MAC.inf && S.MAC.inf[c]; const v = a ? a[mIdx(m)] : null; return v == null ? null : v; };
  const realRate = (r, p) => (r == null || p == null ? null : ((1 + r / 100) / (1 + p / 100) - 1) * 100);
  function renderRates(k) {
    const gd = $("rateChart"), [lo, hi] = range(k), xs = [], yc = [], yf = [], pc = [], pf = [], ic = [], iF = [], cdC = [], cdF = [];
    const m0 = Math.max(0, S.mOf[Math.max(0, lo)]), m1 = S.mOf[Math.min(hi, S.ND - 1)];
    const fTxt = k.bps ? `${k.f} + ${k.bps} bps` : k.f;
    for (let m = m0; m <= m1; m++) {
      const [rc, a] = rateM(k.c, m, k.proxy), [rf0, b] = rateM(k.f, m, k.proxy), rf = rf0 == null ? null : rf0 + k.bps / 100;
      const pc0 = infAt(k.c, m), pf0 = infAt(k.f, m);
      xs.push(S.mIso[m]); yc.push(rc); yf.push(rf); pc.push(a); pf.push(b); ic.push(pc0); iF.push(pf0);
      const rr = (x) => (x == null ? "–" : `${nf(x, Math.abs(x) >= 100 ? 0 : 1)}%`);
      cdC.push([rr(pc0), rr(realRate(rc, pc0))]); cdF.push([rr(pf0), rr(realRate(rf, pf0))]);
    }
    if (![...yc, ...yf, ...ic, ...iF].some((v) => v != null)) return msg(gd, L("Bu aralıkta faiz ve enflasyon verisi yok.", "No rate or inflation data in this range."));
    clearMsg(gd);
    const mk = (y, fl, name, color, cd) => splitTraces(xs, y, fl, { type: "scatter", mode: "lines", name, line: { color, width: 1.8, shape: "hv" }, customdata: cd,
      hovertemplate: `${name}: %{y:.2f}% <span style="color:#6b7682">(${L("enflasyon", "inflation")} %{customdata[0]}, ${L("Son 12 aylık TÜFE’ye göre reel faiz", "Real rate using trailing CPI inflation")} %{customdata[1]})</span><extra></extra>` }, `${name} (${L("vekil", "proxy")})`);
    const traces = [...mk(yc, pc, k.c, css("--accent"), cdC), ...mk(yf, pf, fTxt, css("--loss"), cdF)];
    traces.forEach((tr) => { tr.customdata = tr.name.startsWith(k.c) ? cdC : cdF; });
    const infTr = (y, name, color) => ({ type: "scatter", mode: "lines", name, x: xs, y, connectgaps: false, line: { color, width: 1.4, dash: "dot" },
      hovertemplate: `${name}: %{y:.1f}%<extra></extra>` });
    if (ic.some((v) => v != null)) traces.push(infTr(ic, L(`${k.c} enflasyonu (12 ay)`, `${k.c} inflation (12m)`), css("--accent")));
    if (iF.some((v) => v != null)) traces.push(infTr(iF, L(`${k.f} enflasyonu (12 ay)`, `${k.f} inflation (12m)`), css("--loss")));
    const all = [...yc, ...yf, ...ic, ...iF].filter((v) => v != null && v > 0), big = all.length && Math.max(...all) > 300;
    const layout = baseLayout(L("Faiz ve 12 aylık enflasyon (% yıllık)", "Rate and 12-month inflation (% p.a.)"));
    layout.xaxis.range = [iso(lo), iso(hi)];
    if (big) { layout.yaxis.type = "log"; layout.yaxis.title.text += L(" · log ölçek", " · log scale"); }
    layout.yaxis.ticksuffix = "%"; layout.yaxis.exponentformat = "none"; layout.yaxis.separatethousands = true;
    layout.shapes = progShapes(k.c, k.prog).shapes;
    S.syncing = true; Plotly.react(gd, traces, tidyAnn(layout), plotConfig()); S.syncing = false;
    bindZoom(gd);
    const noInf = !ic.some((v) => v != null) ? L(` ${k.c} için bu aralıkta enflasyon verisi yok.`, ` No ${k.c} inflation data in this range.`) : "";
    $("rateNote").textContent = L(
      `Düz çizgi faizi, kesikli çizgi vekil faizi, noktalı çizgi yıllık TÜFE değişimini gösterir.${big ? " Logaritmik ölçekte sıfır ve negatif değerler görünmez." : ""}${noInf}`,
      `Solid lines show interest rates, dashed lines proxy rates and dotted lines annual CPI inflation.${big ? " The log scale omits zero and negative values." : ""}${noInf}`);
    const lastOf = (ys) => { let i = ys.length - 1; while (i >= 0 && ys[i] == null) i--; return i >= 0 ? fmonth(xs[i]) : "–"; };
    $("rateNote").textContent += " " + L(`Son gözlemler · ${k.c} faizi ${lastOf(yc)}, ${k.f} faizi ${lastOf(yf)}, ${k.c} enflasyonu ${lastOf(ic)}, ${k.f} enflasyonu ${lastOf(iF)}. Faiz o ayın ortalamasıdır; enflasyon ay sonunda gözlenir, yaklaşık 20 gün sonra yayımlanır.`,
      `Latest data (observation month): ${k.c} rate ${lastOf(yc)}, ${k.f} rate ${lastOf(yf)}, ${k.c} inflation ${lastOf(ic)}, ${k.f} inflation ${lastOf(iF)}. The rate is the month's average; inflation is observed at month-end and published about 20 days later.`);
  }
  function renderFx(k) {
    const gd = $("fxChart"), P = pair(k.c, k.f, k.freq), [lo, hi] = range(k);
    if (!P.n) return msg(gd, L("Kur verisi yok.", "No FX data."));
    clearMsg(gd);
    const a = firstAtOrAfter(P, lo), b = lastAtOrBefore(P, hi), xs = [], ys = [];
    for (let i = a; i <= b; i++) { xs.push(P.iso[i]); ys.push(P.s[i]); }
    const tr = { type: "scatter", mode: "lines", name: `${k.c}/${k.f}`, x: xs, y: ys, line: { color: css("--ink-2"), width: 1.4 },
      hovertemplate: `1 ${k.f} = %{y:.5g} ${k.c}<extra></extra>` };
    // ilan edilen kur patikası: merkez kur, bant tabanı ve tavanı (yalnızca USD karşısında tanımlı)
    const segs = k.f === "USD" ? (S.FXP || []).filter((s) => s.cur === k.c && s.lines.some((ln) => dnum(ln.knots[ln.knots.length - 1][0]) >= lo && dnum(ln.knots[0][0]) <= hi)) : [];
    const ROLE = { mid: [L("İlan edilen merkez kur / patika", "Announced central rate / path"), css("--accent"), "dot"], lo: [L("Bant tabanı", "Band floor"), "#1b9e4b", "dash"], hi: [L("Bant tavanı", "Band ceiling"), css("--loss"), "dash"] };
    const seen = new Set(), pathTr = [];
    for (const s of segs) for (const ln of s.lines) {
      const [nm0, col, dash] = ROLE[ln.role];
      pathTr.push({ type: "scatter", mode: "lines", name: nm0, legendgroup: ln.role, showlegend: !seen.has(ln.role), x: ln.knots.map((q) => q[0]), y: ln.knots.map((q) => q[1]),
        line: { color: col, width: 1.6, dash }, hovertemplate: `${nm0}: %{y:.5g}<extra></extra>` });
      seen.add(ln.role);
    }
    // bandın zorlanması: görünen aralıkta bant içindeki günlerde kurun banttaki konumu (0 = taban, 1 = tavan)
    const at = (ln, d) => { const K = ln.knots; for (let q = 0; q + 1 < K.length; q++) { const a0 = dnum(K[q][0]), a1 = dnum(K[q + 1][0]); if (d >= a0 && d <= a1) return K[q][1] + (K[q + 1][1] - K[q][1]) * (d - a0) / Math.max(1, a1 - a0); } return null; };
    let nIn = 0, nTop = 0, nOut = 0;
    for (const s of segs) {
      const los = s.lines.filter((x) => x.role === "lo"), his = s.lines.filter((x) => x.role === "hi");
      if (!los.length || !his.length) continue;
      for (let i = a; i <= b; i++) {
        const d = P.d[i], l = los.map((x) => at(x, d)).find((v) => v != null), h = his.map((x) => at(x, d)).find((v) => v != null);
        if (l == null || h == null) continue;
        const pos = (P.s[i] - l) / (h - l);
        if (pos > 1.001 || pos < -0.001) nOut++; else { nIn++; if (pos >= 0.75) nTop++; }
      }
    }
    const layout = baseLayout(L(`1 ${k.f} kaç ${k.c} (log ölçek)`, `${k.c} per ${k.f} (log scale)`));
    layout.yaxis.type = "log"; layout.yaxis.exponentformat = "none";
    layout.xaxis.range = [iso(lo), iso(hi)];
    layout.shapes = progShapes(k.c, k.prog).shapes;
    if (pathTr.length) layout.legend = { orientation: "h", x: 0, y: -0.14, yanchor: "top", font: { size: 12 } }, layout.margin.b = 70;
    S.syncing = true; Plotly.react(gd, [tr, ...pathTr], tidyAnn(layout), plotConfig()); S.syncing = false;
    bindZoom(gd);
    const fk = fxKind(k.c, k.f, k.freq, lo, hi);
    const pathTxt = segs.length ? " " + L("İlan edilen patika ve bant: ", "Announced path and band: ") + segs.map((s) => `${esc(s[isEN() ? "en" : "tr"])} (${s.src.map((x) => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.label)}</a>`).join(", ")})`).join("; ") + "." +
      (nIn + nOut ? " " + L(`${nf(nIn + nOut)} gözlemin ${pct(nTop / (nIn + nOut), 0)} kadarı bandın üst çeyreğinde, ${pct(nOut / (nIn + nOut), 0)} kadarı bant dışında.`, `Of ${nf(nIn + nOut)} observations, ${pct(nTop / (nIn + nOut), 0)} fell in the top quarter of the band and ${pct(nOut / (nIn + nOut), 0)} outside it.`) : "")
      : k.f !== "USD" && (S.FXP || []).some((s) => s.cur === k.c) ? " " + L("İlan edilen kur patikası yalnızca USD fonlamada çizilir.", "The announced FX path is drawn only with USD funding.") : "";
    $("fxNote").innerHTML = L(`1 ${k.f} karşılığındaki ${k.c} tutarı. Kur yükseldikçe ${k.c} değer kaybeder. Kur verisi: ${fk.t}.`,
      `${k.c} per ${k.f}. A rise means ${k.c} has weakened. FX data: ${fk.t}.`) + pathTxt;
    $("fxNote").innerHTML += " " + L(`Son kur gözlemi: ${fdate(P.iso[P.n - 1])}.`, `Latest FX observation: ${fdate(P.iso[P.n - 1])}.`);
  }
  /* Günlük sitedeki hesaplama: kartlar ve her değerleme günü için döküm (tutar borçlanılan döviz cinsinden) */
  function renderCalc(k) {
    const P = pair(k.c, k.f, k.freq), code = k.f, fTxt = k.bps ? `${k.f} + ${k.bps} bps` : k.f;
    $("amtLabel").textContent = L(`Tutar (${code})`, `Amount (${code})`);
    S.calcRows = [];
    if (P.n < 2) { $("cards").innerHTML = ""; $("calcNote").textContent = ""; $("rollTable").innerHTML = ""; return; }
    const amt = Math.max(1, parseFloat($("cAmount").value) || 1);
    const n = Math.max(1, Math.min(7300, Math.round(parseFloat($("cDays").value) || 365)));
    $("cStart").min = P.iso[0]; $("cStart").max = P.iso[P.n - 2];
    let d = $("cStart").value ? dnum($("cStart").value) : range(k)[0];   // boşsa görünen aralığın başı
    d = Math.max(P.d[0], Math.min(P.d[P.n - 2], d));
    const i = firstAtOrAfter(P, d);
    $("cStart").value = P.iso[i];
    let j = firstAtOrAfter(P, P.d[i] + n);
    const open = j >= P.n;
    if (open) j = P.n - 1;
    const AC = accr(k.c, 0, k), AF = accr(k.f, k.bps, k), nd = P.d[j] - P.d[i];
    const gc = growth(AC, P.d[i], P.d[j]), gf = growth(AF, P.d[i], P.d[j]), s0 = P.s[i], s1 = P.s[j], fx = s1 / s0 - 1;
    const card = (t, v, sub, klass = "", primary = false) =>
      `<div class="card${primary ? " primary" : ""}"><h4>${t}</h4><div class="v ${klass}">${v}</div><div class="s">${sub}</div></div>`;
    const notes = [];
    if (gc == null || gf == null) {
      $("cards").innerHTML = card(L(`Kur (${k.c}/${code})`, `Exchange rate (${k.c}/${code})`), pct(fx, 2), `${fxTxt(s0)} → ${fxTxt(s1)}`) +
        card(L("Dönem", "Period"), `${nf(nd)} ${L("gün", "days")}`, `${fdate(P.iso[i])} → ${fdate(P.iso[j])}`);
      notes.push(L("Bu dönemde faiz verisi eksik; getiri hesaplanamadı.", "Rate data are missing in this period; the return cannot be computed."));
    } else {
      const r = s0 / s1 * gc - gf, c0 = amt * s0, c1 = c0 * gc, back = c1 / s1, debt = amt * gf, pnl = back - debt;
      $("cards").innerHTML =
        card(L(`Carry getirisi (${code})`, `Carry return (${code})`), pct(r, 2), L(`Yıllıklandırılmış ${pct(annualize(r, nd), 2)}`, `Annualised ${pct(annualize(r, nd), 2)}`), cls(r), true) +
        card(L("Brüt kâr veya zarar", "Gross P&L"), `${pnl >= 0 ? "+" : "−"}${nf(Math.abs(pnl))} ${code}`,
          L(`Döviz karşılığı ${nf(back)} ${code} − borç bakiyesi ${nf(debt)} ${code}`, `FX equivalent ${nf(back)} ${code} − outstanding debt ${nf(debt)} ${code}`), cls(pnl)) +
        card(L(`${k.c} bakiye`, `${k.c} balance`), `${nf(c1)} ${k.c}`, L(`${nf(c0)} ${k.c} → ${k.c} getirisi ${pct(gc - 1, 2)}`, `${nf(c0)} ${k.c} → ${k.c} return ${pct(gc - 1, 2)}`)) +
        card(L(`Borç bakiyesi (${fTxt})`, `Outstanding debt (${fTxt})`), `${nf(debt)} ${code}`, L(`Fonlama maliyeti ${pct(gf - 1, 3)}`, `Funding cost ${pct(gf - 1, 3)}`)) +
        card(L(`Kur (${k.c}/${code})`, `Exchange rate (${k.c}/${code})`), pct(fx, 2), `${fxTxt(s0)} → ${fxTxt(s1)}`) +
        card(L("Dönem", "Period"), `${nf(nd)} ${L("gün", "days")}`, `${fdate(P.iso[i])} → ${fdate(P.iso[j])}`);
      // döküm
      const rows = [];
      for (let t = i; t <= j; t++) {
        const m = S.mOf[P.d[t]], [rc] = rateM(k.c, m, k.proxy), [rf] = rateM(k.f, m, k.proxy);
        const g1 = growth(AC, P.d[i], P.d[t]), g2 = growth(AF, P.d[i], P.d[t]);
        const bal = g1 == null ? null : c0 * g1, value = bal == null ? null : bal / P.s[t], db = g2 == null ? null : amt * g2;
        rows.push({ date: P.iso[t], day: P.d[t] - P.d[i], rc, rf: rf == null ? null : rf + k.bps / 100, s: P.s[t], bal, value, debt: db,
          pnl: value == null || db == null ? null : value - db, r: t === i || value == null || db == null ? null : value / amt - db / amt, avg: P.avg[t] });
      }
      S.calcRows = rows;
      const head = `<thead><tr><th>${L("Tarih", "Date")}</th><th>${L("Gün", "Day")}</th><th>${L(`${k.c} faizi`, `${k.c} rate`)}</th><th>${fTxt}</th>` +
        `<th>${L(`Kur (${k.c}/${code})`, `FX (${k.c}/${code})`)}</th><th>${L(`${k.c} bakiye`, `${k.c} balance`)}</th>` +
        `<th>${L(`Döviz karşılığı (${code})`, `FX equivalent (${code})`)}</th><th>${L(`Borç bakiyesi (${code})`, `Outstanding debt (${code})`)}</th>` +
        `<th>${L(`Brüt K/Z (${code})`, `Gross P&L (${code})`)}</th><th>${L("Kümülatif getiri", "Cumulative return")}</th></tr></thead>`;
      const body = rows.map((q) => `<tr><td>${fdate(q.date)}${q.avg ? "*" : ""}</td><td>${nf(q.day)}</td><td>${rateTxt(q.rc)}</td><td>${rateTxt(q.rf)}</td>` +
        `<td>${fxTxt(q.s)}</td><td>${nf(q.bal)}</td><td>${nf(q.value)}</td><td>${nf(q.debt)}</td>` +
        `<td class="${cls(q.pnl)}">${nf(q.pnl)}</td><td class="${cls(q.r)}">${q.r == null ? "–" : pct(q.r, 2)}</td></tr>`).join("");
      $("rollTable").innerHTML = head + "<tbody>" + body + "</tbody>";
    }
    if (gc == null || gf == null) $("rollTable").innerHTML = "";
    if (open) notes.push(L(`Vade henüz dolmadı. Son değerleme tarihi ${fdate(P.iso[j])}.`,
      `The trade has not matured. Last valuation date: ${fdate(P.iso[j])}.`));
    else if (nd !== n) notes.push(L(`Vade gününde kur olmadığı için işlem ${nf(nd)}. günde kapandı.`,
      `With no quote at maturity, the trade closed on day ${nf(nd)}.`));
    if (P.avg[i] || P.avg[j]) notes.push(L("* BIS aylık ortalama kuru.", "* BIS monthly-average rate."));
    if (AC.PX[P.d[j]] - AC.PX[P.d[i]] > 0) { const lb = S.R.cur[k.c].proxyLabel || "", TR = { "IMF IFS Treasury bill rate": "IMF IFS hazine bonosu", "IMF deposit rate": "IMF mevduat faizi", "IMF IFS deposit rate": "IMF IFS mevduat faizi", "IMF IFS refinancing rate": "IMF IFS refinansman faizi", "OECD call money rate": "OECD gecelik faizi" };
      notes.push(L(`Vekil faiz kullanılan seri (${lb.split("; ").map((x) => TR[x] || x).join("; ")}).`, `A proxy rate is used for part of the period (${lb}).`)); }
    $("calcNote").textContent = notes.join(" ");
  }
  // ── İndirme (günlük sitedeki gibi: TR'de ; ve virgül, EN'de , ve nokta) ──
  function download(name, head, rows) {
    const sep = isEN() ? "," : ";";
    const blob = new Blob(["﻿" + [head.join(sep)].concat(rows.map((r) => r.join(sep))).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  }
  const fcsv = (v, d) => (v == null || !isFinite(v)) ? "" : isEN() ? v.toFixed(d) : v.toFixed(d).replace(".", ",");
  function dlMain() {
    const k = cfg(), P = pair(k.c, k.f, k.freq), fTxt = k.bps ? `${k.f}+${k.bps}bps` : k.f;
    const head = isEN()
      ? ["Open", "Close", "Days", `${k.c}${k.f} entry`, `${k.c}${k.f} exit`, `${k.c} return (%)`, `Funding cost ${fTxt} (%)`, "FX change (%)", "Carry return (%)", "Annualised (%)", "Proxy rate", "Monthly-average FX"]
      : ["Açılış", "Kapanış", "Gün", `${k.c}${k.f} giriş`, `${k.c}${k.f} çıkış`, `${k.c} getirisi (%)`, `Fonlama maliyeti ${fTxt} (%)`, "Kur değişimi (%)", "Carry getirisi (%)", "Yıllıklandırılmış (%)", "Vekil faiz", "Aylık ortalama kur"];
    const rows = positions(k).map((p) => [P.iso[p.i], P.iso[p.j], p.nd, fcsv(P.s[p.i], 8), fcsv(P.s[p.j], 8), fcsv((p.gc - 1) * 100, 4), fcsv((p.gf - 1) * 100, 4),
      fcsv(p.fx * 100, 4), fcsv(p.r * 100, 4), fcsv(p.ann == null ? null : p.ann * 100, 4), p.proxy ? 1 : 0, p.avg ? 1 : 0]);
    download(`dezenflasyon_carry_${k.c}_${k.f}_${k.n}${L("gun", "d")}${k.bps ? `_m${k.bps}` : ""}${k.freq === "m" ? L("_aysonu", "_monthend") : ""}.csv`, head, rows);
  }
  function dlCalc() {
    const k = cfg(), rows = S.calcRows || [], fTxt = k.bps ? `${k.f}+${k.bps}bps` : k.f;
    const head = isEN()
      ? ["Date", "Day", `${k.c} rate (%)`, `${fTxt} (%)`, `${k.c}${k.f}`, `${k.c} balance`, `FX equivalent (${k.f})`, `Outstanding debt (${k.f})`, `Gross P&L (${k.f})`, "Cumulative return (%)"]
      : ["Tarih", "Gün", `${k.c} faizi (%)`, `${fTxt} (%)`, `${k.c}${k.f}`, `${k.c} bakiye`, `Döviz karşılığı (${k.f})`, `Borç bakiyesi (${k.f})`, `Brüt K/Z (${k.f})`, "Kümülatif getiri (%)"];
    const out = rows.map((r) => [r.date, r.day, fcsv(r.rc, 4), fcsv(r.rf, 4), fcsv(r.s, 8), fcsv(r.bal, 2), fcsv(r.value, 2), fcsv(r.debt, 2), fcsv(r.pnl, 2), fcsv(r.r == null ? null : r.r * 100, 4)]);
    download(`dezenflasyon_carry_${k.c}_${k.f}_${rows.length ? rows[0].date : ""}_${$("cDays").value}${L("gun", "d")}.csv`, head, out);
  }

  // ── Risk sekmesi ──────────────────────────────────────────────────────
  function renderCvr(k) {
    const gd = $("cvrChart"), [lo, hi] = range(k), curs = riskCurs(k);
    const mTxt = k.bps ? L(`, marj +${k.bps} bps`, `, margin +${k.bps} bps`) : "";
    $("cvrTitle").textContent = L(`Faiz farkı / kur oynaklığı (CVR) · ${k.f} fonlama${mTxt}`, `Carry-to-volatility: ${k.f} funding${mTxt}`);
    const traces = [];
    for (const c of curs) {
      const kc = Object.assign({}, k, { c }), C = cvrM(kc);
      if (!C.some((p) => p.y != null)) continue;
      const P = pair(c, k.f, k.freq), xs = C.map((p) => P.iso[p.t]), ys = C.map((p) => p.y), tgt = c === k.c;
      const cd = C.map((p) => [ppt(p.carry, 2), pct(p.vol, 1), rateTxt(p.rc), rateTxt(p.rf), p.proxy ? L(" · vekil faiz", " · proxy rate") : ""]);
      const base = { type: "scatter", mode: tgt ? "lines+markers" : "lines", marker: { size: 3 }, name: c, legendgroup: c, line: { color: COLOR[c], width: tgt ? 2.6 : 1.5 },
        customdata: cd, hovertemplate: `${c}: %{y:.2f} <span style="color:#6b7682">(${L("faiz farkı", "carry")} %{customdata[0]}, σ %{customdata[1]}; ${c} %{customdata[2]} · ${k.f} %{customdata[3]}%{customdata[4]})</span><extra></extra>` };
      const ts = splitTraces(xs, ys, C.map((p) => p.proxy), base, `${c} (${L("vekil faiz", "proxy rate")})`);
      ts.forEach((tr) => { tr.customdata = cd; tr.legendgroup = c; });
      traces.push(...ts);
      if (tgt) {
        const pegX = C.filter((p) => p.peg).map((p) => P.iso[p.t]);
        if (pegX.length) traces.push({ type: "scatter", mode: "markers", x: pegX, y: pegX.map(() => 0), name: L(`${c}: σ < %0,5`, `${c}: σ < 0.5%`),
          marker: { symbol: "line-ns-open", size: 9, color: COLOR[c] }, hovertemplate: L(`${c}: σ < %0,5. CVR gösterilmez.<extra></extra>`, `${c}: σ < 0.5%. CVR omitted.<extra></extra>`) });
      }
    }
    if (!traces.length) return msg(gd, L("Aynı dönem için faiz ve kur verisi bulunamadı.", "No overlapping rate and FX data for the selected currencies."));
    clearMsg(gd);
    const layout = baseLayout(L("Faiz farkı / yıllık kur oynaklığı", "Rate differential / annualised FX volatility"));
    const sh = progShapes(k.c, k.prog);
    layout.shapes = [...sh.shapes, { type: "line", xref: "paper", x0: 0, x1: 1, y0: 1, y1: 1, line: { color: css("--muted"), width: 1, dash: "dot" } }];
    layout.annotations = sh.ann;
    layout.xaxis.range = [iso(lo), iso(hi)];
    const ax = peerAxis(traces, k.c, iso(lo), iso(hi), { zero: true, dec: 2 });
    noLegend(layout);
    layout.yaxis.range = ax.range; layout.yaxis.autorange = false;
    S.syncing = true; Plotly.react(gd, [...traces, ...ax.edge], tidyAnn(layout), plotConfig()); S.syncing = false;
    bindZoom(gd);
    const wTxt = { 30: L("1 aylık", "1-month"), 91: L("3 aylık", "3-month"), 365: L("1 yıllık", "1-year") }[k.freq === "m" ? 365 : k.win];
    $("cvrNote").textContent = L(
      `CVR, marj sonrası yıllık faiz farkının ${wTxt} veriden hesaplanan yıllıklandırılmış kur oynaklığına oranıdır. Kur çıpası sürdükçe oynaklık düşük kalabilir. %0,5’in altında CVR gösterilmez.${offTxt(ax.n)}`,
      `CVR divides annual carry after funding costs by annualised FX volatility over a ${wTxt} window. A peg can suppress volatility. CVR is omitted below 0.5% volatility.${offTxt(ax.n)}`);
  }
  /* Sinyal → sonraki getiri tablosu (EMP ve CVR ayrıştırması): liste [{c, r (%)}] */
  const outHead = () => { const H = [L("Açılışta", "At opening"), L("İşlem sayısı", "Trades"), L("Medyan getiri", "Median return"), L("Ortalama getiri", "Mean return"), L("Zararla kapanan", "Closed at a loss"), L("En kötü %5'in eşiği", "Worst 5% threshold"), L("%20'den fazla kayıp", "Lost more than 20%")];
    return `<thead><tr>${H.map((x, i) => `<th class="${i ? "" : "l"}">${x}</th>`).join("")}</tr></thead><tbody>`; };
  function outRow(name, sub, list, indent, hi) {
    const v = list.map((o) => o.r).sort((a, b) => a - b), n = v.length, sh1 = (x0) => v.filter((x) => x < x0).length / n;
    return `<tr class="${hi ? "sel" : ""}"><td class="l"${indent ? ' style="padding-left:28px"' : ""}>${indent ? name : `<b>${name}</b>`}<br><small class="dim">${sub}</small></td>` + (n < 12 ? `<td>${n}</td><td class="dim" colspan="5">${L("yetersiz gözlem", "too few observations")}</td></tr>` :
      `<td>${nf(n)}<br><small class="dim">${new Set(list.map((o) => o.c)).size} ${L("ülke", "countries")}</small></td><td class="${cls(median(v))}">${pct(median(v) / 100, 1)}</td><td class="${cls(mean(v))}">${pct(mean(v) / 100, 1)}</td><td>${pct(sh1(0), 0)}</td><td class="${cls(v[Math.floor(0.05 * n)])}">${pct(v[Math.floor(0.05 * n)] / 100, 0)}</td><td>${pct(sh1(-20), 1)}</td></tr>`);
  }

  // ── CVR ayrıştırması: Δln CVR = Δln faiz farkı − Δln kur oynaklığı ────
  /* Aylık {cv, car (yüzde puan), vol (%)}; faiz farkı pozitif ve CVR tanımlı aylarda. dec: h ay öncesine göre log katkılar (×100). */
  function cvrParts(c, k) {
    const fr = pair(c, k.f, k.freq).n ? k.freq : "m", kk = Object.assign({}, k, { c, freq: fr }), key = `cvp|${c}|${k.f}|${fr}|${k.bps}|${k.win}|${k.conv}|${k.proxy}`;
    if (S.cache[key]) return S.cache[key];
    const o = new Array(S.R.n).fill(null);
    if (pair(c, k.f, fr).n) for (const p of cvrM(kk)) if (p.y != null && p.carry > 0) o[p.m] = { cv: p.y, car: p.carry, vol: p.vol * 100 };
    return (S.cache[key] = o);
  }
  const decOf = (a, b) => (a && b ? { t: 100 * Math.log(b.cv / a.cv), d: 100 * Math.log(b.car / a.car), v: -100 * Math.log(b.vol / a.vol) } : null);
  const decAt = (P, m, h) => (m >= h ? decOf(P[m - h], P[m]) : null);
  /* U: CVR arttı; D yalnız faiz farkından, B ikisinden, V faiz farkı azalırken (yalnız oynaklık düştüğü için); X: CVR düştü */
  const decState = (e) => (e == null ? null : e.t <= 0 ? "X" : e.d <= 0 ? "V" : e.v <= 0 ? "D" : "B");
  S.decH = [3, 6, 12].includes(+safeGet("dzc-dec-h")) ? +safeGet("dzc-dec-h") : 12;
  function renderDec(k) {
    setSeg("decH", String(S.decH));
    const gd = $("decChart"), c = k.c, [lo, hi] = range(k), P = cvrParts(c, k), H = S.decH, m0 = Math.max(0, S.mOf[Math.max(0, lo)]), m1 = S.mOf[Math.min(hi, S.ND - 1)];
    $("decTitle").textContent = L(`CVR değişiminin kaynakları · ${c} · ${H} ay öncesine göre`, `Sources of CVR changes · ${c} · against ${H} months earlier`);
    const xs = [], E = [], cd = [];
    for (let m = m0; m <= m1; m++) { const e = decAt(P, m, H); xs.push(S.mIso[m]); E.push(e); const a = P[m - H], b = P[m]; cd.push(e ? [`${nf(a.cv, 2)} → ${nf(b.cv, 2)}`, `${nf(a.car, 1)} → ${nf(b.car, 1)}`, `${nf(a.vol, 1)} → ${nf(b.vol, 1)}`] : ["", "", ""]); }
    const ok = E.filter(Boolean);
    if (!ok.length) msg(gd, L("Bu dönemde faiz farkının pozitif olduğu ve CVR’nin hesaplanabildiği ay yok.", "No months in this range have both a positive differential and a CVR."));
    else {
      clearMsg(gd);
      const ab = ok.flatMap((e) => [Math.abs(e.d), Math.abs(e.v), Math.abs(e.t)]).sort((a, b) => a - b), cap = Math.max(60, ab[Math.floor(0.985 * ab.length)] * 1.25), cl = (v) => (v == null ? null : Math.max(-cap, Math.min(cap, v)));
      const bar = (key, name, col, q) => ({ type: "bar", name, x: xs, y: E.map((e) => (e ? cl(e[key]) : null)), width: 27 * 864e5, marker: { color: col }, customdata: E.map((e, i) => [e ? nf(e[key], 0) : "", cd[i][q]]), hovertemplate: `${name}: %{customdata[0]} (%{customdata[1]}${q === 1 ? L(" puan", " pp") : "%"})<extra></extra>` });
      const traces = [bar("d", L("Faiz farkının katkısı", "Contribution of the interest differential"), "#2474b0", 1), bar("v", L("Kur oynaklığının katkısı", "Contribution of FX volatility"), "#ef8a00", 2),
        { type: "scatter", mode: "lines", name: L("CVR değişimi", "CVR change"), x: xs, y: E.map((e) => (e ? cl(e.t) : null)), connectgaps: false, customdata: E.map((e, i) => [e ? nf(e.t, 0) : "", cd[i][0]]), line: { color: css("--ink"), width: 1.8 }, hovertemplate: `<b>Δln CVR: %{customdata[0]}</b> (%{customdata[1]})<extra></extra>` }];
      const layout = baseLayout(L("Log değişim × 100", "Log change × 100")), sh = progShapes(c, k.prog), bg = [];
      for (let i = 0, a = null; i <= xs.length; i++) { const on = i < xs.length && decState(E[i]) === "V"; if (on && a == null) a = i; if (!on && a != null) { bg.push({ type: "rect", xref: "x", yref: "paper", x0: xs[a], x1: iso(mEnd(m0 + i - 1)), y0: 0, y1: 1, layer: "below", line: { width: 0 }, fillcolor: "rgba(239,138,0,0.20)" }); a = null; } }
      layout.barmode = "relative"; layout.bargap = 0; layout.shapes = [...sh.shapes, ...bg]; layout.annotations = sh.ann; layout.xaxis.range = [iso(lo), iso(hi)];
      const pos = Math.max(...ok.map((e) => Math.max(0, cl(e.d)) + Math.max(0, cl(e.v)))), neg = Math.min(...ok.map((e) => Math.min(0, cl(e.d)) + Math.min(0, cl(e.v))));
      layout.yaxis.range = [Math.max(-cap, neg) * 1.05, Math.min(cap, pos) * 1.05]; layout.yaxis.autorange = false;
      S.syncing = true; Plotly.react(gd, traces, tidyAnn(layout), plotConfig()); S.syncing = false;
      bindZoom(gd);
    }
    // sınama: kaynağa göre sonraki getiri
    const members = basketOf(c), G = { D: [], B: [], V: [], X: [] };
    for (const x of members) { const ret = emMonthly("ret", x, k), Q = cvrParts(x, k); for (let m = H; m < S.R.n; m++) { if (ret[m] == null) continue; const s = decState(decAt(Q, m, H)); if (s) G[s].push({ c: x, m, r: ret[m] }); } }
    $("decTable").innerHTML = outHead() + outRow(L("CVR arttı · faiz farkı", "CVR rose · interest differential"), L("faiz farkı açıldı, oynaklık düşmedi", "wider differential, volatility did not fall"), G.D) +
      outRow(L("CVR arttı · faiz farkı ve oynaklık", "CVR rose · differential and volatility"), L("faiz farkı açıldı, oynaklık düştü", "wider differential and lower volatility"), G.B) +
      outRow(L("CVR arttı · yalnızca oynaklık", "CVR rose · volatility only"), L("faiz farkı azaldı, oynaklık düştü", "narrower differential, lower volatility"), G.V, false, true) +
      outRow(L("CVR düştü", "CVR fell"), L("karşılaştırma grubu", "comparison group"), G.X) + "</tbody>";
    $("decTabNote").textContent = L(`${members.length} para birimi · ${k.f} fonlama · ${nf(k.n)} gün. İşlemler ay sonunda açılır. Gruplar CVR’nin ${H} ay öncesine göre değişimine dayanır. Vadeler örtüştüğü için gözlemler bağımsız değildir.`,
      `${members.length} currencies · ${k.f} funding · ${nf(k.n)} days. Trades open at month-end. Groups use the change in CVR from ${H} months earlier. Holding periods overlap, so observations are not independent.`);
    // programlar: oynaklık penceresi bütünüyle programın içine düşen ilk aydan çıkıştan önceki aya
    const HP = [L("Program", "Program"), "CVR", L("Faiz farkı (yüzde puan)", "Interest differential (pp)"), L("Kur oynaklığı (%)", "FX volatility (%)"), L("CVR değişimi (log × 100)", "CVR change (log × 100)"), L("Faiz farkının katkısı", "From the differential"), L("Oynaklığın katkısı", "From volatility"), L("Artışın kaynağı", "Source of increase")];
    let g = `<thead><tr>${HP.map((x, i) => `<th class="${i ? "" : "l"}">${x}</th>`).join("")}</tr></thead><tbody>`;
    const S1 = { D: L("faiz farkı", "differential"), B: L("ikisi", "both"), V: L("yalnızca oynaklık", "volatility only"), X: L("CVR düştü", "CVR fell") }, sg = (v) => `<td class="${cls(v)}">${v > 0 ? "+" : ""}${nf(v, 0).replace("-", "−")}</td>`;
    for (const p of S.P) {
      let r = null, mon = false;
      for (const kk of [k, Object.assign({}, k, { freq: "m", win: 365 })]) {
        const Q = cvrParts(p.cur, kk), W = kk.freq === "m" ? 365 : kk.win, d0 = dnum(p.start) + W, b = p.end ? S.mOf[dnum(p.end)] - 1 : S.R.n - 1; let a = -1, z = -1;
        for (let m = Math.max(0, S.mOf[dnum(p.start)]); m <= b; m++) if (Q[m] && mEnd(m) >= d0) { if (a < 0) a = m; z = m; }
        if (a >= 0 && z > a + 2) { r = { a, z, A: Q[a], Z: Q[z], e: decOf(Q[a], Q[z]) }; mon = kk !== k && kk.freq !== k.freq; break; }
      }
      const st = r && decState(r.e), two = (x, d) => `${nf(r.A[x], d)} → <b>${nf(r.Z[x], d)}</b>`;
      g += `<tr class="${p.id === k.prog ? "sel" : ""}"><td class="l"><b>${esc(pLabel(p))}</b> <span class="tag ${p.crisis ? "crisis" : p.end ? "ok" : "on"}">${esc(p[isEN() ? "en" : "tr"].outcome)}</span></td>` + (!r ? `<td class="dim" colspan="7">${L("Hesaplanamadı (σ < %0,5 veya eksik veri)", "Not available (σ < 0.5% or missing data)")}</td></tr>` :
        `<td>${two("cv", 2)}<br><small class="dim">${fmonth(S.mIso[r.a])} → ${fmonth(S.mIso[r.z])}${mon ? L(" · aylık kur", " · monthly FX") : ""}</small></td><td>${two("car", 1)}</td><td>${two("vol", 1)}</td>${sg(r.e.t)}${sg(r.e.d)}${sg(r.e.v)}<td>${st === "V" ? `<b class="neg">${S1[st]}</b>` : S1[st]}</td></tr>`);
    }
    $("decProg").innerHTML = g + "</tbody>";
  }

  // ── Kur piyasası baskısı ve CVR ile birlikte okuma ────────────────────
  S.empAdj = safeGet("dzc-emp-adj") === "1"; S.empSmp = safeGet("dzc-emp-smp") === "prog" ? "prog" : "all";
  S.empC = +safeGet("dzc-emp-c") || 1; S.empE = +safeGet("dzc-emp-e") || 1;
  const empState = (cv, e) => (cv == null || e == null ? null : (cv >= S.empC ? "H" : "L") + (e >= S.empE ? "H" : "L"));   // CVR, EMP
  /* İşlemin açıldığı ay sonunda bilinenler: o ayın CVR'si ve bir önceki ayın EMP'si (rezerv bir ay gecikmeli yayımlanır) */
  const empSig = (c, m, k) => (m < 1 ? null : empState(emMonthly("cvr", c, k)[m], empOf(c, S.empAdj).emp3[m - 1]));
  function renderEmp(k) {
    setSeg("empAdj", S.empAdj ? "1" : "0"); setSeg("empSmp", S.empSmp);
    if (document.activeElement !== $("empC")) $("empC").value = S.empC;
    if (document.activeElement !== $("empE")) $("empE").value = S.empE;
    const gd = $("empChart"), c = k.c, [lo, hi] = range(k), E = empOf(c, S.empAdj), cv = emMonthly("cvr", c, k), m0 = Math.max(0, S.mOf[Math.max(0, lo)]), m1 = S.mOf[Math.min(hi, S.ND - 1)];
    $("empTitle").textContent = L(`Kur piyasası baskısı (EMP) · ${c}/USD`, `Exchange market pressure (EMP) · ${c}/USD`);
    const xs = [], f = [], r = [], e = [], cd = [];
    for (let m = m0; m <= m1; m++) { xs.push(S.mIso[m]); f.push(E.fx3[m]); r.push(E.rs3[m]); e.push(E.emp3[m]); cd.push([fmonth(S.mIso[m]), cv[m] == null ? "–" : nf(cv[m], 2), E.emp[m] == null ? "–" : nf(E.emp[m], 1)]); }
    const vals = e.filter((v) => v != null);
    if (!vals.length) msg(gd, L("Aynı dönem için kur ve rezerv verisi bulunamadı.", "No overlapping FX and reserve data."));
    else {
      clearMsg(gd);
      const srt = [...vals].sort((a, b) => a - b), q = (p) => srt[Math.min(srt.length - 1, Math.floor(p * srt.length))], top = Math.max(4, q(0.98) * 1.15), bot = Math.min(-3, q(0.02) * 1.15);
      const w = 26 * 864e5, bars = (y, name, col) => ({ type: "bar", name, x: xs, y: y.map((v) => (v == null ? null : Math.max(bot, Math.min(top, v)))), text: y.map((v) => (v == null ? "" : nf(v, 1))), textposition: "none", width: w, marker: { color: col }, hovertemplate: `${name}: %{text}<extra></extra>` });
      const off = xs.map((_, i) => (e[i] != null && (e[i] > top || e[i] < bot) ? i : -1)).filter((i) => i >= 0);
      const traces = [bars(f, L("Kur bileşeni", "FX component"), "#e8a15a"), bars(r, L("Rezerv bileşeni", "Reserve component"), "#7fb2dc"),
        { type: "scatter", mode: "lines", name: "EMP", x: xs, y: e, customdata: cd, connectgaps: false, line: { color: css("--ink"), width: 1.8 }, hovertemplate: `<b>EMP %{y:.1f}</b> (${L("o ay", "that month")} %{customdata[2]}) · CVR %{customdata[1]}<extra></extra>` }];
      if (off.length) traces.push({ type: "scatter", mode: "markers", showlegend: false, x: off.map((i) => xs[i]), y: off.map((i) => (e[i] > 0 ? top * 0.97 : bot * 0.97)), marker: { symbol: off.map((i) => (e[i] > 0 ? "triangle-up" : "triangle-down")), size: 9, color: css("--loss") }, hoverinfo: "skip" });
      const layout = baseLayout(L("Standart sapma (3 aylık ortalama)", "Standard deviations (3-month average)")), sh = progShapes(c, k.prog), hh = [];
      for (let m = m0, a = null, was = 0; m <= m1 + 1; m++) { const on = m <= m1 && empState(cv[m], E.emp3[m]) === "HH" ? (E.rs3[m] >= E.fx3[m] ? 2 : 1) : 0; if (a != null && on !== was) { hh.push({ type: "rect", xref: "x", yref: "paper", x0: S.mIso[a], x1: iso(mEnd(m - 1)), y0: 0, y1: 1, layer: "below", line: { width: 0 }, fillcolor: was === 2 ? "rgba(214,39,40,0.38)" : "rgba(214,39,40,0.12)" }); a = null; } if (on && a == null) a = m; was = on; }
      layout.barmode = "relative"; layout.bargap = 0;
      layout.shapes = [...sh.shapes, ...hh, { type: "line", xref: "paper", x0: 0, x1: 1, y0: S.empE, y1: S.empE, line: { color: css("--loss"), width: 1, dash: "dot" } }];
      layout.annotations = sh.ann; layout.xaxis.range = [iso(lo), iso(hi)]; layout.yaxis.range = [bot, top]; layout.yaxis.autorange = false;
      S.syncing = true; Plotly.react(gd, traces, tidyAnn(layout), plotConfig()); S.syncing = false;
      bindZoom(gd);
    }
    // sonuç tablosu: seçili bütün para birimleri, ay sonunda açılan işlemler
    const members = basketOf(c), G = { HL: [], HH: [], HHr: [], HHf: [], LH: [], LL: [] }, inProg = (x, m) => S.P.some((p) => p.cur === x && dnum(S.mIso[m]) >= dnum(p.start) - 31 && (!p.end || mEnd(m) < dnum(p.end)));
    for (const x of members) { const ret = emMonthly("ret", x, k); for (let m = 1; m < S.R.n; m++) { const s = ret[m] == null ? null : empSig(x, m, k); if (!s || !(S.empSmp === "all" || inProg(x, m))) continue; const o = { c: x, m, r: ret[m] }; G[s].push(o); if (s === "HH") { const X = empOf(x, S.empAdj); G[X.rs3[m - 1] >= X.fx3[m - 1] ? "HHr" : "HHf"].push(o); } } }
    const T = { HL: [L("Yüksek CVR, düşük EMP", "High CVR, low EMP"), L("düşük kur baskısı", "low FX pressure")], HH: [L("Yüksek CVR, yüksek EMP", "High CVR, high EMP"), L("düşük oynaklığa rağmen kur baskısı", "FX pressure despite low volatility")],
      HHr: [L("Baskı daha çok rezervlerden", "Pressure mainly from reserves"), L("rezervler azalırken kur görece sakin", "reserves fall while the exchange rate stays calm")], HHf: [L("Baskı daha çok kurdan", "Pressure mainly from the exchange rate"), L("sürünen paritelerde sık görülür", "common under crawling pegs")],
      LH: [L("Düşük CVR, yüksek EMP", "Low CVR, high EMP"), L("finansal stres", "financial stress")], LL: [L("Düşük CVR, düşük EMP", "Low CVR, low EMP"), L("sınırlı carry, düşük baskı", "limited carry, low pressure")] };
    let h = outHead();
    for (const s of ["HL", "HH", "HHr", "HHf", "LH", "LL"]) {
      h += outRow(T[s][0], T[s][1], G[s], s.length > 2, s === "HH");
    }
    $("empTable").innerHTML = h + "</tbody>";
    $("empTabNote").textContent = L(`${members.length} para birimi · ${k.f} fonlama · ${nf(k.n)} gün${S.empSmp === "prog" ? " · Yalnızca program ayları" : ""}. İşlemler ay sonunda açılır. Yüksek CVR en az ${nf(S.empC, 1)}, yüksek EMP en az ${nf(S.empE, 1)}. Vadeler örtüştüğü için gözlemler bağımsız değildir.`,
      `${members.length} currencies · ${k.f} funding · ${nf(k.n)} days${S.empSmp === "prog" ? " · Program months only" : ""}. Trades open at month-end. High CVR is at least ${nf(S.empC, 1)} and high EMP at least ${nf(S.empE, 1)}. Holding periods overlap, so observations are not independent.`);
    // programlar: çıkıştan önceki 12 ay
    const n1 = (v, d = 1) => (v == null || !isFinite(v) ? "–" : nf(v, d).replace("-", "−")), sm = (s) => (s ? `<br><small class="dim">${s}</small>` : ""), pp = (v) => (v == null ? `<td class="dim">–</td>` : `<td class="${cls(v)}">${pct(v, 0)}</td>`);
    const HP = [L("Program", "Program"), L("CVR (çıkıştan önceki ay)", "CVR (month before exit)"), L("En yüksek EMP", "Highest EMP"), L("CVR ve EMP’nin birlikte yüksek olduğu aylar", "Months with high CVR and high EMP"),
      L("Rezerv değişimi (12 ay)", "Change in reserves (12 months)"), L("Tahmini kur etkisi", "Estimated FX valuation"), L("IMF kredileri hariç rezervler (milyar USD)", "Reserves net of IMF credit (USD bn)")];
    let g = `<thead><tr>${HP.map((x, i) => `<th class="${i ? "" : "l"}">${x}</th>`).join("")}</tr></thead><tbody>`;
    for (const p of S.P) {
      const x = p.cur, X = empOf(x, S.empAdj), cx = emMonthly("cvr", x, k), V = resVal(); let me = p.end ? S.mOf[dnum(p.end)] - 1 : lastDataMonth((m) => X.emp3[m]);
      let best = null, hhN = 0, nn = 0, va = 0, vOk = true;
      for (let m = me - 11; m <= me; m++) { if (m < 0) continue; if (X.emp3[m] != null && (!best || X.emp3[m] > best.v)) best = { v: X.emp3[m], m }; const s = empState(cx[m], X.emp3[m]); if (s) { nn++; if (s === "HH") hhN++; } if (V[m] == null) vOk = false; else va += V[m]; }
      const a = resBnAt(x, me - 12), b = resBnAt(x, me), I = ANN(x, "resExImf"), y1 = +S.mIso[me].slice(0, 4) - (S.mIso[me].slice(5, 7) === "12" ? 0 : 1);
      g += `<tr class="${p.id === k.prog ? "sel" : ""}"><td class="l"><b>${esc(pLabel(p))}</b> <span class="tag ${p.crisis ? "crisis" : p.end ? "ok" : "on"}">${esc(p[isEN() ? "en" : "tr"].outcome)}</span></td>` +
        `<td>${n1(cx[me], 2)}${cx[me] == null ? "" : sm(fmonth(S.mIso[me]))}</td><td>${best ? `<b class="${best.v >= S.empE ? "neg" : ""}">${n1(best.v)}</b>${sm(fmonth(S.mIso[best.m]))}` : "–"}</td>` +
        `<td>${nn ? `${hhN} / ${nn} ${L("ay", "mo")}` : `<span class="dim">${L("CVR yok", "no CVR")}</span>`}</td>` + pp(a && b ? b / a - 1 : null) + pp(a && b && vOk ? Math.expm1(va) : null) +
        `<td>${I[y1] == null ? `<span class="dim">–</span>` : `${n1(I[y1 - 1])} → <b class="${I[y1] < 0 ? "neg" : ""}">${n1(I[y1])}</b>${sm(`${y1 - 1} → ${y1}`)}`}</td></tr>`;
    }
    $("empProg").innerHTML = g + "</tbody>";
  }
  function bindEmp() {
    $("decH").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; S.decH = +b.dataset.v; safeSet("dzc-dec-h", b.dataset.v); renderDec(cfg()); });
    $("empAdj").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; S.empAdj = b.dataset.v === "1"; safeSet("dzc-emp-adj", b.dataset.v); renderEmp(cfg()); });
    $("empSmp").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; S.empSmp = b.dataset.v; safeSet("dzc-emp-smp", b.dataset.v); renderEmp(cfg()); });
    for (const [id, key] of [["empC", "dzc-emp-c"], ["empE", "dzc-emp-e"]]) $(id).addEventListener("change", (e) => { const v = +e.target.value; if (!isFinite(v) || v <= 0) return; S[id] = v; safeSet(key, String(v)); renderEmp(cfg()); });
  }
  // ── Emsallere göre faiz farkı (leave-one-out) ─────────────────────────────
  /* Carry_i = ρ_i − ρ_F,marj (ortak esas: sürekli bileşik ACT/365, yüzde puan; fonlama herkes için aynı)
     Prim_i = Carry_i − ortalama(Carry_j, j ≠ i). Sepet: o ay faizi olan üyeler; i dışında en az iki üye gerekir. */
  function emPremium(k, members) {
    const key = `em|${k.f}|${k.bps}|${k.conv}|${k.proxy}|${members.join(",")}`;
    if (S.cache[key]) return S.cache[key];
    const out = {};
    for (const c of members) out[c] = new Array(S.R.n).fill(null);
    for (let m = 0; m < S.R.n; m++) {
      const [rf, pf] = rateM(k.f, m, k.proxy);
      if (rf == null) continue;
      const fcc = ccRate(k.f, rf + k.bps / 100, convFor(k.f, pf, k.conv, m)), car = {}, prx = {};
      let sum = 0, n = 0;
      for (const c of members) {
        const [r, px] = rateM(c, m, k.proxy);
        if (r == null) continue;
        const v = ccRate(c, r, convFor(c, px, k.conv, m)) - fcc;
        if (!isFinite(v)) continue;
        car[c] = v; prx[c] = px || pf; sum += v; n++;
      }
      for (const c of members) {
        if (car[c] == null || n < 3) continue;
        const bm = (sum - car[c]) / (n - 1);
        out[c][m] = { p: car[c] - bm, carry: car[c], bm, n: n - 1, proxy: prx[c] };
      }
    }
    return (S.cache[key] = out);
  }
  /* Sepet: hedef (ya da programın para birimi) + üstteki bayraklı seçim */
  const basketOf = (c) => [...new Set([c, ...chosen()])];
  function renderPrem(k) {
    const gd = $("premChart"), [lo, hi] = range(k), members = riskCurs(k), E = emPremium(k, members);
    $("premTitle").textContent = L(`Emsallere göre faiz farkı: ${k.c}`, `Interest rate spread over peers: ${k.c}`);
    const m0 = Math.max(0, S.mOf[Math.max(0, lo)]), m1 = S.mOf[Math.min(hi, S.ND - 1)], traces = [];
    for (const c of members) {
      const xs = [], ys = [], fl = [], cd = [];
      for (let m = m0; m <= m1; m++) {
        const q = E[c][m];
        xs.push(S.mIso[m]); ys.push(q ? q.p : null); fl.push(q ? q.proxy : false);
        cd.push(q ? [ppt(q.carry, 2), ppt(q.bm, 2), nf(q.n), fmonth(S.mIso[m])] : null);
      }
      if (!ys.some((v) => v != null)) continue;
      const tgt = c === k.c;
      const base = { type: "scatter", mode: "lines", name: c, legendgroup: c, line: { color: COLOR[c], width: tgt ? 2.6 : 1.4, shape: "hv" }, customdata: cd,
        hovertemplate: `${c}: %{y:.1f} ${L("puan", "pp")} <span style="color:#6b7682">(${L("kendi carry", "own carry")} %{customdata[0]}, ${L("sepet ort.", "basket mean")} %{customdata[1]}, %{customdata[2]} ${L("üye", "members")})</span><extra></extra>` };
      const ts = splitTraces(xs, ys, fl, base, `${c} (${L("vekil faiz", "proxy rate")})`);
      ts.forEach((tr) => { tr.customdata = cd; tr.legendgroup = c; });
      traces.push(...ts);
    }
    if (!traces.length) return msg(gd, L("Karşılaştırma için en az iki emsalin faiz verisi gerekir.", "Fewer than three currencies have rates together in this range. Select more currencies above."));
    clearMsg(gd);
    const layout = baseLayout(L("Emsallere göre faiz farkı (yüzde puan)", "Interest rate spread over peers (pp)"));
    const sh = progShapes(k.c, k.prog);
    layout.shapes = sh.shapes; layout.annotations = sh.ann;
    layout.xaxis.range = [iso(lo), iso(hi)];
    const ax = peerAxis(traces, k.c, iso(lo), iso(hi), { zero: true, unit: L(" puan", " pp") });
    noLegend(layout);
    layout.yaxis.range = ax.range; layout.yaxis.autorange = false;
    S.syncing = true; Plotly.react(gd, [...traces, ...ax.edge], tidyAnn(layout), plotConfig()); S.syncing = false;
    bindZoom(gd);
    $("premNote").textContent = L(
      `Hedef faizden en az iki emsalin eşit ağırlıklı ortalama faizi çıkarılır. Hedef para birimi sepete girmez.`,
      `The spread is the target rate minus the equal-weighted average of at least two peers. The basket excludes the target.`);
  }

  // ── Oynaklık sıkışması (Volatility Compression) ─────────────────────
  /* Daily_FX_Return = ln(FX_t / FX_t−1), günlük kur (fonlama birimi başına hedef)
     FX_Vol_30D  = std(son 30 günlük getiri) · √252,  FX_Vol_252D = std(son 252 günlük getiri) · √252
     Oran = Vol_30D / Vol_252D,  Sıkışma % = (1 − Oran) · 100
     Pencereler gözlem sayısıdır (işlem günü). 31 günden uzun kur boşluğundan geçen değişim sayılmaz; pencerenin en az %90'ı dolu olmalı.
     Vol_252D < %0,5 ise (kur fiilen sabit) oran tanımsız. */
  const COMP_S = 30, COMP_L = 252;
  function volComp(c, f) {
    const key = `vc|${c}|${f}`;
    if (S.cache[key]) return S.cache[key];
    const P = pair(c, f, "d"), N = P.n;
    const cnt = new Float64Array(N + 1), sm = new Float64Array(N + 1), sq = new Float64Array(N + 1);
    for (let t = 0; t < N; t++) {
      const ok = t > 0 && P.d[t] - P.d[t - 1] <= 31, x = ok ? Math.log(P.s[t] / P.s[t - 1]) : 0;
      cnt[t + 1] = cnt[t] + (ok ? 1 : 0); sm[t + 1] = sm[t] + x; sq[t + 1] = sq[t] + x * x;
    }
    const sd = (t, W) => {                     // son W getiri yuvası: t−W+1 … t
      const a = t - W + 1;
      if (a < 1 || P.d[t] - P.d[a - 1] > obsSpan(W)) return NaN;
      const n = cnt[t + 1] - cnt[a];
      if (n < Math.ceil(W * 0.9)) return NaN;
      const s = sm[t + 1] - sm[a], q = sq[t + 1] - sq[a];
      return Math.sqrt(Math.max((q - s * s / n) / (n - 1), 0)) * Math.sqrt(252);
    };
    const v30 = new Float64Array(N).fill(NaN), v252 = new Float64Array(N).fill(NaN), ratio = new Float64Array(N).fill(NaN);
    for (let t = 0; t < N; t++) {
      v30[t] = sd(t, COMP_S); v252[t] = sd(t, COMP_L);
      if (!isNaN(v30[t]) && v252[t] >= PEG) ratio[t] = v30[t] / v252[t];
    }
    return (S.cache[key] = { P, v30, v252, ratio });
  }
  const compPct = (r) => (isNaN(r) ? null : (1 - r) * 100);
  function renderComp(k) {
    const gd = $("compChart"), [lo, hi] = range(k), traces = [];
    $("compTitle").textContent = L(`Oynaklık sıkışması: ${k.f} karşısında, 30 / 252 günlük`, `Volatility compression against ${k.f}, 30 / 252-day`);
    for (const c of riskCurs(k)) {
      const V = volComp(c, k.f), P = V.P;
      if (!P.n) continue;
      const a = firstAtOrAfter(P, lo), b = lastAtOrBefore(P, hi), xs = [], ys = [], cd = [];
      const idx = hi - lo > LONG_SPAN ? monthEndIdx(P, a, b) : Array.from({ length: Math.max(0, b - a + 1) }, (_, q) => a + q);
      for (const i of idx) { xs.push(P.iso[i]); ys.push(compPct(V.ratio[i])); cd.push([pct(V.v30[i], 1), pct(V.v252[i], 1), num(V.ratio[i], 2)]); }
      if (!ys.some((v) => v != null)) continue;
      traces.push({ type: "scatter", mode: "lines", name: c, x: xs, y: ys, customdata: cd, connectgaps: false, line: { color: COLOR[c], width: c === k.c ? 2.4 : 1.3 },
        hovertemplate: `${c}: %{y:.0f}% <span style="color:#6b7682">(30 ${L("gün", "d")} %{customdata[0]} / 252 ${L("gün", "d")} %{customdata[1]}, ${L("oran", "ratio")} %{customdata[2]})</span><extra></extra>` });
    }
    if (!traces.length) return msg(gd, L("Bu dönem için yeterli günlük kur verisi yok.", "No daily FX in this range (cannot be computed where only monthly FX exists, as in the 1978 programs)."));
    clearMsg(gd);
    const layout = baseLayout(L("Sıkışma (%): (1 − Vol30 / Vol252) × 100", "Compression (%): (1 − Vol30 / Vol252) × 100"));
    const sh = progShapes(k.c, k.prog);
    layout.shapes = [...sh.shapes]; layout.annotations = sh.ann;
    layout.xaxis.range = [iso(lo), iso(hi)];
    const ax = peerAxis(traces, k.c, iso(lo), iso(hi), { zero: true, cap: 100, dec: 0, unit: "%", tq: [0.05, 0.95] });
    noLegend(layout);
    layout.yaxis.range = ax.range; layout.yaxis.autorange = false; layout.yaxis.ticksuffix = "%";
    S.syncing = true; Plotly.react(gd, [...traces, ...ax.edge], tidyAnn(layout), plotConfig()); S.syncing = false;
    bindZoom(gd);
    $("compNote").textContent = L(
      `Pozitif değer, 30 gözlemli oynaklığın 252 gözlemli oynaklıktan düşük olduğunu gösterir. Uzun dönem oynaklığı %0,5’in altındaysa oran hesaplanmaz.${offTxt(ax.n, "5–95")}${hi - lo > LONG_SPAN ? " Günlük değerler için yakınlaştırın." : ""}`,
      `Positive values mean 30-observation volatility is below 252-observation volatility. The ratio is omitted if the latter falls below 0.5%.${offTxt(ax.n, "5–95")}${hi - lo > LONG_SPAN ? " Zoom in for daily data." : ""}`);
  }

  function renderVol(k) {
    const gd = $("volChart"), [lo, hi] = range(k), curs = riskCurs(k);
    const W = k.freq === "m" ? Math.max(k.win, 365) : k.win;
    const wTxt = { 30: L("1 ay", "1 month"), 91: L("3 ay", "3 months"), 365: L("1 yıl", "1 year") }[W];
    $("volTitle").textContent = L(`Kur oynaklığı: ${k.f} karşısında, ${wTxt}`, `FX volatility against ${k.f}, ${wTxt}`);
    const traces = [];
    for (const c of curs) {
      const P = pair(c, k.f, k.freq);
      if (!P.n) continue;
      const V = vol(c, k.f, k.freq, k.win), a = firstAtOrAfter(P, lo), b = lastAtOrBefore(P, hi), xs = [], ys = [];
      const idx = hi - lo > LONG_SPAN && k.freq === "d" ? monthEndIdx(P, a, b) : Array.from({ length: Math.max(0, b - a + 1) }, (_, q) => a + q);
      for (const i of idx) { xs.push(P.iso[i]); ys.push(isNaN(V[i]) ? null : V[i] * 100); }
      if (!ys.some((v) => v != null)) continue;
      traces.push({ type: "scatter", mode: "lines", name: c, x: xs, y: ys, line: { color: COLOR[c], width: c === k.c ? 2.4 : 1.4 },
        connectgaps: false, hovertemplate: `${c}: %{y:.1f}%<extra></extra>` });
    }
    if (!traces.length) return msg(gd, L("Bu aralıkta seçili para birimleri için kur verisi yok.", "No FX data for the selected currencies in this range."));
    clearMsg(gd);
    const layout = baseLayout(L("Yıllıklandırılmış oynaklık (%)", "Annualised volatility (%)"));
    const sh = progShapes(k.c, k.prog);
    layout.shapes = sh.shapes; layout.annotations = sh.ann;
    layout.xaxis.range = [iso(lo), iso(hi)];
    const ax = peerAxis(traces, k.c, iso(lo), iso(hi), { zero: true, floor: 0, unit: "%" });
    noLegend(layout);
    layout.yaxis.range = ax.range; layout.yaxis.autorange = false; layout.yaxis.ticksuffix = "%";
    S.syncing = true; Plotly.react(gd, [...traces, ...ax.edge], tidyAnn(layout), plotConfig()); S.syncing = false;
    S.volOff = ax.n;
    bindZoom(gd);
    $("volNote").textContent = L(`Son ${wTxt.toLowerCase()} için logaritmik kur değişimlerinin yıllıklandırılmış standart sapması. Kalın çizgi ${k.c} serisidir.${offTxt(S.volOff)}${hi - lo > LONG_SPAN && k.freq !== "m" ? " Günlük değerler için yakınlaştırın." : ""}`,
      `Annualised standard deviation of log FX changes over the past ${wTxt}. The bold line shows ${k.c}.${offTxt(S.volOff)}${hi - lo > LONG_SPAN && k.freq !== "m" ? " Zoom in for daily data." : ""}`);
  }
  function beRow(label, rows, P) {
    if (!rows.length) return `<tr><td class="l">${label}</td><td colspan="5" class="dim">${L("tamamlanmış pozisyon yok", "no completed trades")}</td></tr>`;
    const be = rows.map((r) => r.gc / r.gf - 1), dep = rows.map((r) => r.fx);
    const over = rows.filter((r) => r.fx > r.gc / r.gf - 1);
    let big = null;
    for (const r of rows) { const ex = r.fx - (r.gc / r.gf - 1); if (!big || ex > big.ex) big = { r, ex }; }
    return `<tr><td class="l">${label}</td><td>${nf(rows.length)}</td><td>${pct(median(be), 1)}</td><td>${pct(median(dep), 1)}</td>` +
      `<td class="${over.length / rows.length > 0.5 ? "neg" : ""}">${share(over.length / rows.length)}</td>` +
      `<td>${big.ex > 0 ? `<span class="neg">${ppt(big.ex * 100, 1)}</span> <span class="note">${fdate(P.iso[big.r.i])} ${L("açılış", "open")}</span>` : "–"}</td></tr>`;
  }
  function renderBe(k) {
    const rows = positions(k), P = pair(k.c, k.f, k.freq), [lo, hi] = range(k);
    let h = `<thead><tr><th class="l">${L("Açılış dönemi", "Opening window")}</th><th>${L("Pozisyon", "Trades")}</th><th>${L("Medyan başa baş eşiği", "Median break-even threshold")}</th>` +
      `<th>${L("Medyan kur değişimi", "Median FX change")}</th><th>${L("Eşiği aşan pozisyon payı", "Share above threshold")}</th><th>${L("En büyük aşım", "Largest excess")}</th></tr></thead><tbody>`;
    h += beRow(L(`Görünen aralık (${fdate(iso(lo))} – ${fdate(iso(hi))})`, `Visible range (${fdate(iso(lo))} – ${fdate(iso(hi))})`), inRange(rows, P, lo, hi), P);
    for (const p of S.P.filter((q) => q.cur === k.c)) h += beRow(esc(pLabel(p)), inRange(rows, P, dnum(p.start), pEnd(p)), P);
    $("beTable").innerHTML = h + "</tbody>";
    $("beNote").textContent = L(
      `Kur artışı başa baş eşiğini aşarsa işlem zarar eder. Eşik, gerçekleşen faizlere dayanır. İşlemler açılış tarihine göre gruplandırılır.`,
      `A trade loses money if the FX increase exceeds the break-even level. The threshold uses realised rates. Trades are grouped by opening date.`);
  }
  function tailRows(k, lo, hi) {
    const key = `t|${k.c}|${k.f}|${k.freq}|${k.bps}|${k.n}|${k.conv}|${k.proxy}|${lo}|${hi}`;
    if (S.cache[key]) return S.cache[key];
    const P = pair(k.c, k.f, k.freq), AC = accr(k.c, 0, k), AF = accr(k.f, k.bps, k), out = [];
    for (const p of inRange(positions(k), P, lo, hi)) {
      let worst = 0;
      for (let t = p.i + 1; t <= p.j; t++) { const v = mtm(P, AC, AF, p.i, t); if (v != null && v < worst) worst = v; }
      out.push(Object.assign({ mae: worst }, p));
    }
    return (S.cache[key] = out);
  }
  function renderTail(k) {
    const gd = $("tailChart"), [lo, hi] = range(k), P = pair(k.c, k.f, k.freq), rows = tailRows(k, lo, hi);
    if (rows.length < 20) { $("tailKpis").innerHTML = ""; $("tailNote").textContent = ""; return msg(gd, L("Bu aralık ve vade için yeterli tamamlanmış pozisyon yok.", "Not enough completed trades for this range and holding period.")); }
    clearMsg(gd);
    k = Object.assign({}, k, { ann: segVal("tailAnnSeg") === "ann" });
    const val = (p) => (k.ann ? p.ann : p.r), rs = rows.map(val).sort((a, b) => a - b);
    const kq = Math.max(1, Math.ceil(0.05 * rs.length)), varq = rs[kq - 1], es = rs.slice(0, kq).reduce((a, b) => a + b, 0) / kq;
    let w = rows[0];
    for (const p of rows) if (p.mae < w.mae) w = p;
    const medMae = median(rows.map((p) => p.mae)), annTxt = k.ann ? L(" · yıllıklandırılmış", " · annualised") : "";
    const tile = (lab, v, sub) => `<div class="kpi"><span class="kpi-l">${lab}</span><b class="kpi-v${v < 0 ? " neg" : v > 0 ? " pos" : ""}">${pct(v)}</b><span class="kpi-s">${sub}</span></div>`;
    $("tailKpis").className = "kpis k3";
    $("tailKpis").innerHTML =
      tile(L("%95 VaR (getiri eşiği)", "95% VaR (return threshold)"), varq, L(`${nf(rows.length)} pozisyonun en kötü %5'i (${nf(kq)})${annTxt}`, `worst 5% of ${nf(rows.length)} trades (${nf(kq)})${annTxt}`)) +
      tile(L("En kötü %5’in ortalama getirisi (ES)", "Mean return in the worst 5% (ES)"), es, L(`en kötü ${nf(kq)} pozisyonun ortalaması${annTxt}`, `average of the worst ${nf(kq)} trades${annTxt}`)) +
      tile(L("Vade içi en büyük zarar (MAE)", "Worst interim P/L (MAE)"), w.mae, L(`${fdate(P.iso[w.i])} açılış, kapanış ${pct(w.r)} · medyan MAE ${pct(medMae)}`, `opened ${fdate(P.iso[w.i])}, closed ${pct(w.r)} · median MAE ${pct(medMae)}`));
    // histogram: sıfır her zaman kutu sınırı; %0,5–%99,5 dışı kenar kutularında
    const xs = rows.map((p) => val(p) * 100), xsS = [...xs].sort((a, b) => a - b), q = (v, z) => v[Math.min(v.length - 1, Math.max(0, Math.floor(z * (v.length - 1))))];
    const lo0 = Math.min(q(xsS, 0.005), es * 100, 0), hi0 = Math.max(q(xsS, k.ann && k.n < 365 ? 0.95 : 0.995), 0);
    const raw = Math.max((hi0 - lo0) / 70, 1e-6), mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const size = [1, 2, 2.5, 5, 10].map((f) => f * mag).find((v) => v >= raw) || raw;
    const start = Math.floor(lo0 / size) * size, nb = Math.max(1, Math.ceil((hi0 - start) / size + 1e-9)), cnt = new Array(nb).fill(0);
    for (const x of xs) cnt[Math.min(nb - 1, Math.max(0, Math.floor((x - start) / size)))]++;
    const ctr = cnt.map((_, b) => start + (b + 0.5) * size), vq = varq * 100;
    const col = ctr.map((c) => (c >= 0 ? css("--gain") : c + size / 2 <= vq + 1e-9 ? "#9b1c1c" : css("--loss")));
    const layout = baseLayout(L("Pozisyon sayısı", "Number of trades"));
    Object.assign(layout, { hovermode: "closest", showlegend: false, dragmode: false });
    layout.xaxis = { showgrid: false, zeroline: true, zerolinecolor: css("--ink"), fixedrange: true, ticksuffix: "%", exponentformat: "none", separatethousands: true, linecolor: css("--ink-2"),
      title: { text: k.ann ? L("Yıllıklandırılmış getiri", "Annualised return") : L(`${nf(k.n)} günlük getiri`, `${nf(k.n)}-day return`), font: { color: css("--muted"), size: 12 } } };
    layout.shapes = [[vq, css("--loss"), "dash"], [es * 100, "#9b1c1c", "dot"]].map(([x, c, d]) => ({ type: "line", xref: "x", yref: "paper", x0: x, x1: x, y0: 0, y1: 1, line: { color: c, width: 1.4, dash: d } }));
    layout.annotations = [[vq, "VaR"], [es * 100, "ES"]].map(([x, t]) => ({ x, y: 1, xref: "x", yref: "paper", yanchor: "bottom", showarrow: false, text: t, font: { size: 11, color: css("--loss") } }));
    Plotly.react(gd, [{ type: "bar", x: ctr, y: cnt, width: size * 0.92, marker: { color: col },
      customdata: ctr.map((c) => [pct((c - size / 2) / 100), pct((c + size / 2) / 100)]),
      hovertemplate: L("%{customdata[0]} – %{customdata[1]}: %{y} pozisyon<extra></extra>", "%{customdata[0]} – %{customdata[1]}: %{y} trades<extra></extra>") }], tidyAnn(layout), plotConfig());
    $("tailNote").textContent = L(
      `Kesikli çizgi %95 VaR eşiğini, noktalı çizgi en düşük %5’lik dilimin ortalama getirisini (ES) gösterir. MAE yıllıklandırılmaz. Vadeler örtüşebilir.`,
      `The dashed line marks 95% VaR. The dotted line marks the mean return in the bottom 5% (ES). MAE is not annualised. Holding periods may overlap.`);
  }

  // ── CVR ısı haritası (günlük sitenin risk sayfasıyla aynı: satırlar fonlama, sütunlar hedef, renk sınırı ±1,5) ──
  const HM_FUND = ["USD", "EUR", "JPY", "CHF", "GBP", "FRF", "NLG"];
  /* Ay m için CVR: önce günlük kur (3 aylık pencere), o ay günlük yoksa ay sonu kuru (1 yıllık pencere) */
  function cvrAt(c, f, m, k) {
    for (const freq of ["d", "m"]) {
      const key = `cm|${c}|${f}|${freq}|${k.bps}|${k.conv}|${k.proxy}`;
      let map = S.cache[key];
      if (!map) {
        map = new Map();
        for (const q of cvrM(Object.assign({}, k, { c, f, freq, win: freq === "m" ? 365 : 91 }))) map.set(q.m, q);
        S.cache[key] = map;
      }
      const q = map.get(m);
      if (q && (q.y != null || q.peg)) return Object.assign({ freq }, q);
    }
    return null;
  }
  const lastMonth = () => Math.min(S.R.n - 1, S.mOf[Math.min(S.lastDay, S.ND - 1)]);
  function setHeatMonth(m) {
    const sl = $("hmSlider");
    sl.value = Math.max(0, Math.min(+sl.max, m));
    $("hmDate").value = S.mIso[+sl.value].slice(0, 7);
  }
  function renderHeat(k) {
    const gd = $("heat"), m = +$("hmSlider").value, mi = S.mIso[m];
    $("hmLabel").textContent = fmonth(mi);
    const funds = HM_FUND.filter((f) => !((f === "FRF" || f === "NLG") && mi >= "1999-01"));
    const flab = (f) => (f === "EUR" && mi < "1999-01" ? "DEM" : f);
    const cells = funds.map((f) => TARGETS.map((c) => cvrAt(c, f, m, k)));
    const sel = new Set(riskCurs(k));
    const keep = TARGETS.map((c, j) => sel.has(c) && cells.some((r) => r[j]));
    const curs = TARGETS.filter((_, j) => keep[j]);
    if (!curs.length) {
      Plotly.react(gd, [], { paper_bgcolor: "rgba(0,0,0,0)", plot_bgcolor: "rgba(0,0,0,0)", xaxis: { visible: false }, yaxis: { visible: false },
        annotations: [{ text: L("Bu ay seçili para birimleri için faiz ve kur birlikte yok.", "No overlapping rate and FX data for the selected currencies this month."), showarrow: false, xref: "paper", yref: "paper", x: 0.5, y: 0.5,
          font: { color: css("--muted"), size: 14 } }] }, Object.assign(plotConfig(), { displayModeBar: false }));
      $("heatNote").textContent = "";
      return;
    }
    clearMsg(gd);
    let lim = 0.5;
    const z = [], text = [], cd = [];
    funds.forEach((f, r) => {
      const zr = [], tr = [], cr = [];
      TARGETS.forEach((c, j) => {
        if (!keep[j]) return;
        const p = cells[r][j];
        zr.push(p && !p.peg ? p.y : null);
        tr.push(!p ? "" : p.peg ? L("σ düşük", "low σ") : num(p.y) + (p.freq === "m" ? "*" : "") + (p.proxy ? "°" : ""));
        cr.push(p ? [p.peg ? L("gösterilmez (σ < %0,5)", "omitted (σ < 0.5%)") : num(p.y, 2), ppt(p.carry, 2), pct(p.vol, 1), rateTxt(p.rc), rateTxt(p.rf),
          p.freq === "m" ? L("aylık kur (ay sonu ya da BIS aylık ortalaması), 1 yıllık pencere", "monthly FX (month-end or BIS monthly average), 1-year window") : L("günlük kur, 3 aylık pencere", "daily FX, 3-month window"),
          p.proxy ? L(" · vekil faiz", " · proxy rate") : ""] : ["–", "–", "–", "–", "–", "", ""]);
        if (p && !p.peg && p.y != null && Math.abs(p.y) > lim) lim = Math.abs(p.y);
      });
      z.push(zr); text.push(tr); cd.push(cr);
    });
    lim = Math.min(lim, 1.5);            // uç değerler ölçeği sıkıştırmasın; değer hücrede yazılı
    const ink = css("--ink");
    const trace = { type: "heatmap", x: curs, y: funds.map(flab), z, text, customdata: cd, texttemplate: "%{text}", textfont: { size: narrow() ? 10 : 12.5, color: ink },
      colorscale: [[0, css("--loss")], [0.5, "#f7f7f7"], [1, css("--gain")]], zmid: 0, zmin: -lim, zmax: lim, xgap: 3, ygap: 3, hoverongaps: false,
      hovertemplate: `<b>%{x} / %{y}</b> · ${fmonth(mi)}<br>CVR: %{customdata[0]}<br>${L("Faiz farkı (marj sonrası, ortak esas)", "Rate differential (after margin, common basis)")}: %{customdata[1]}` +
        `<br>${L("Kotasyon", "Quoted")}: %{x} %{customdata[3]} · %{y} %{customdata[4]}<br>${L("Kur oynaklığı", "FX volatility")}: %{customdata[2]} (%{customdata[5]})%{customdata[6]}<extra></extra>`,
      colorbar: { title: { text: "CVR", side: "right" }, thickness: 12, len: 0.9 } };
    const layout = { paper_bgcolor: "rgba(0,0,0,0)", plot_bgcolor: "rgba(0,0,0,0)", font: { family: css("--sans") || "IBM Plex Sans, sans-serif", color: ink, size: 12.5 },
      margin: { l: 48, r: 10, t: 34, b: 20 }, xaxis: { side: "top", fixedrange: true, type: "category" }, yaxis: { autorange: "reversed", fixedrange: true, type: "category" },
      hoverlabel: { bgcolor: "#ffffff", bordercolor: css("--rule"), font: { color: ink, size: 12.5 } } };
    // seçili hedef sütunu çerçeveli
    const xi = curs.indexOf(k.c);
    if (xi >= 0) layout.shapes = [{ type: "rect", xref: "x", yref: "paper", x0: xi - 0.5, x1: xi + 0.5, y0: 0, y1: 1, line: { color: ink, width: 1.5 }, fillcolor: "rgba(0,0,0,0)" }];
    Plotly.react(gd, [trace], tidyAnn(layout), Object.assign(plotConfig(), { displayModeBar: false }));
    if (!gd.__heatBound) {
      gd.__heatBound = true;
      gd.on("plotly_click", (ev) => {
        const p = ev && ev.points && ev.points[0];
        if (!p) return;
        const f = p.y === "DEM" ? "EUR" : p.y, c = p.x, pr = progById($("prog").value);
        if (pr && pr.cur !== c) $("prog").value = "";
        const ck = $("ck_" + c); if (ck) ck.checked = true;
        $("target").value = c; $("fund").value = f;
        const d = S.mStart[+$("hmSlider").value];
        S.range = [Math.max(0, d - 3 * 365), Math.min(S.lastDay, d + 2 * 365)];
        stopPlay(); renderAll();
        $("cvrChart").scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
    const mTxt = k.bps ? L(` · fonlama faizine +${k.bps} bps marj`, ` · +${k.bps} bps margin on funding`) : "";
    $("heatNote").textContent = L(
      `${fmonth(mi)}${mTxt} · Günlük kurda 3 ay, aylık kurda (*) 1 yıl kullanılır. ° vekil faiz · σ düşük: oynaklık %0,5’in altında. Parite seçmek için hücreye tıklayın.`,
      `${fmonth(mi)}${mTxt} · Windows are 3 months for daily FX and 1 year for monthly FX (*). ° proxy rate · low σ: volatility below 0.5%. Click a cell to select a pair.`);
  }
  /* Oynat: yaklaşık 15 saniyede seçili aydan sona (sondaysa baştan) */
  function startPlay() {
    const sl = $("hmSlider");
    if (+sl.value >= +sl.max) sl.value = sl.min;
    const step = Math.max(1, Math.round((+sl.max - +sl.min) / 380));
    S.play = setInterval(() => {
      const v = Math.min(+sl.max, +sl.value + step);
      setHeatMonth(v); renderHeat(cfg());
      if (v >= +sl.max) stopPlay();
    }, 40);
    $("hmPlay").innerHTML = '<span data-lang="tr">❚❚ Durdur</span><span data-lang="en">❚❚ Pause</span>';
  }
  function stopPlay() {
    if (!S.play) return;
    clearInterval(S.play); S.play = null;
    $("hmPlay").innerHTML = '<span data-lang="tr">▶ Oynat</span><span data-lang="en">▶ Play</span>';
  }

  // ── Carry Divergence Index (CDI) ──────────────────────────────────────
  /* Amaç: yüksek carry, düşük kur volatilitesi ve EM7'ye göre yüksek carry priminin aynı anda görüldüğü dönemleri bulmak.
     Bir ayrışma göstergesidir; kalibre edilmiş bir kriz olasılığı değildir.
       Carry_i          = ρ_i − ρ_F,marj (ortak esas, yüzde puan; aylık faiz, o ayın her gününe)
       FX_Vol_63D       = std(son 63 günlük log kur getirisi) · √252 (pencerenin %90'ı dolu olmalı; gerçek sıfır korunur, taban yok)
       EM7_Premium      = Carry_i − ortalama(Carry_j, j ≠ i), sepet EM-8 (ya da üstteki seçim), kendisi hariç
       Carry_Score      = PR(Carry_i) · 100
       Volatility_Score = (1 − PR(FX_Vol_63D)) · 100
       Premium_Score    = PR(EM7_Premium) · 100
     PR: geriye dönük yüzdelik sıra (yalnızca t ve öncesi; ileriye bakma yok). Pencere: 3, 5, 10 yıl ya da genişleyen.
     Eşit değerlerde ortalama sıra: PR = (ortalama sıra − 1) / (n − 1), 0–1.
     Kapsam yetersizse (pencere veriyle tam dolmamış ya da geçerli gözlem payı eşiğin altında) değer eksik bırakılır; eksik veri sıfır sayılmaz. */
  const EM8 = ["BRL", "HUF", "IDR", "INR", "MXN", "PLN", "TRY", "ZAR"];
  const CDI_WINS = ["3", "5", "10", "exp"];
  const winLabel = (w) => (w === "exp" ? L("genişleyen", "expanding") : L(`${w} yıl`, `${w}-year`));
  function cdiCfg() {
    const num0 = (id, d) => { const v = parseFloat($(id).value); return isFinite(v) ? v : d; };
    let wC = Math.max(0, num0("cdiWc", 0.25)), wV = Math.max(0, num0("cdiWv", 0.5)), wP = Math.max(0, num0("cdiWp", 0.25));
    const s = wC + wV + wP || 1;
    return { win: $("cdiWin").value, ver: segVal("cdiVer"), basket: segVal("cdiBasket"),
      wC: wC / s, wV: wV / s, wP: wP / s, hi: num0("cdiHi", 80), ex: num0("cdiEx", 90),
      volN: Math.max(5, Math.round(num0("cdiVolN", 63))), minCov: Math.min(1, Math.max(0, num0("cdiCov", 80) / 100)), minExpY: 3 };
  }
  const cdiMembers = (c, cc) => (cc.basket === "sel" ? basketOf(c) : [...new Set([c, ...EM8])]);
  /* Gözlem sayısı pencereli yıllık volatilite (sıkışmadaki gibi): std(son W getiri) · √252 */
  /* W gözlemlik pencerenin en fazla yayılabileceği takvim süresi: W işlem günü ≈ W·7/5 takvim günü, %25 pay.
     Uruguay 1993–99'da BIS "günlük" serisi haftalıktı: 63 gözlem 420 güne yayılıyor, √252 ile yıllıklandırınca volatilite ≈ √5 kat büyük çıkıyordu. */
  const obsSpan = (W) => Math.ceil(W * 7 / 5 * 1.25);
  function obsVol(P, W) {
    const N = P.n, cnt = new Float64Array(N + 1), sm = new Float64Array(N + 1), sq = new Float64Array(N + 1), out = new Float64Array(N).fill(NaN);
    for (let t = 0; t < N; t++) {
      const ok = t > 0 && P.d[t] - P.d[t - 1] <= 31, x = ok ? Math.log(P.s[t] / P.s[t - 1]) : 0;
      cnt[t + 1] = cnt[t] + (ok ? 1 : 0); sm[t + 1] = sm[t] + x; sq[t + 1] = sq[t] + x * x;
    }
    const maxSpan = obsSpan(W);
    for (let t = 0; t < N; t++) {
      const a = t - W + 1;
      if (a < 1) continue;
      if (P.d[t] - P.d[a - 1] > maxSpan) continue;       // W gözlem W işlem gününe sığmıyorsa (ör. haftalık veri) tanımsız
      const n = cnt[t + 1] - cnt[a];
      if (n < Math.ceil(W * 0.9) || n < 2) continue;
      const s = sm[t + 1] - sm[a], q = sq[t + 1] - sq[a];
      out[t] = Math.sqrt(Math.max((q - s * s / n) / (n - 1), 0)) * Math.sqrt(252);
    }
    return out;
  }
  /* Ham bileşenler, hedef c'nin günlük kur gözlemlerinde */
  /* pit (o gün bilinen): aylık ortalama faiz ay bitince yayımlanır; t günündeki CDI bir önceki ayın faizini ve primini kullanır.
     Varsayılan (betimleyici) ayın kendi ortalamasını kullanır: ayın tamamını ayın başından biliyormuş gibi. "Yüksek CDI'dan sonra ne oldu"
     testi (ileri kur tablosu) pit ile hesaplanır. */
  function cdiRaw(c, k, cc, pit = false) {
    const members = cdiMembers(c, cc);
    const key = `cr|${c}|${k.f}|${k.bps}|${k.conv}|${k.proxy}|${cc.volN}|${members.join(",")}|${pit ? 1 : 0}`;
    if (S.cache[key]) return S.cache[key];
    const P = pair(c, k.f, "d"), N = P.n, E = emPremium(k, members)[c];
    const carry = new Float64Array(N).fill(NaN), prem = new Float64Array(N).fill(NaN), peers = new Int16Array(N);
    for (let t = 0; t < N; t++) {
      const m = S.mOf[P.d[t]], mr = pit ? m - 1 : m;
      if (mr < 0) continue;
      const [rc, pc] = rateM(c, mr, k.proxy), [rf, pf] = rateM(k.f, mr, k.proxy);
      if (rc != null && rf != null) { const v = ccRate(c, rc, convFor(c, pc, k.conv, mr)) - ccRate(k.f, rf + k.bps / 100, convFor(k.f, pf, k.conv, mr)); if (isFinite(v)) carry[t] = v; }
      const q = E[mr];
      if (q) { prem[t] = q.p; peers[t] = q.n; }
    }
    return (S.cache[key] = { P, carry, prem, peers, vol: obsVol(P, cc.volN), members });
  }
  /* Geriye dönük yüzdelik sıra, Fenwick ağacıyla (eşit değerlerde ortalama sıra) */
  function pctRank(d, x, win, cc) {
    const N = x.length, out = new Float64Array(N).fill(NaN);
    const vals = [...new Set(Array.from(x).filter((v) => !isNaN(v)))].sort((a, b) => a - b);
    if (!vals.length) return out;
    const id = new Map(vals.map((v, i) => [v, i + 1])), M = vals.length, bit = new Float64Array(M + 1);
    const add = (i, v) => { for (; i <= M; i += i & -i) bit[i] += v; };
    const sum = (i) => { let s = 0; for (; i > 0; i -= i & -i) s += bit[i]; return s; };
    const W = win === "exp" ? null : +win * 365.25;
    let a = 0, nValid = 0, nAll = 0, first = -1, sinceFirst = 0;
    for (let t = 0; t < N; t++) {
      const ok = !isNaN(x[t]);
      nAll++;
      if (first >= 0) sinceFirst++;
      if (ok) { add(id.get(x[t]), 1); nValid++; if (first < 0) { first = t; sinceFirst = 1; } }
      if (W) while (d[a] <= d[t] - W) { nAll--; if (!isNaN(x[a])) { add(id.get(x[a]), -1); nValid--; } a++; }
      if (!ok) continue;
      if (W) { if (d[0] > d[t] - W + 31 || nValid < cc.minCov * nAll) continue; }
      else if (d[t] - d[first] < cc.minExpY * 365.25 || nValid < cc.minCov * sinceFirst) continue;
      if (nValid < 2) continue;
      const r = id.get(x[t]), less = sum(r - 1), eq = sum(r) - less;
      out[t] = (less + (eq + 1) / 2 - 1) / (nValid - 1);
    }
    return out;
  }
  /* Skorlar ve üç CDI sürümü, verilen pencere için */
  function cdiSeries(c, k, cc, win, pit = false) {
    const R = cdiRaw(c, k, cc, pit);
    const key = `cs|${c}|${k.f}|${k.bps}|${k.conv}|${k.proxy}|${cc.volN}|${R.members.join(",")}|${win}|${cc.minCov}|${cc.wC}|${cc.wV}|${cc.wP}|${pit ? 1 : 0}`;
    if (S.cache[key]) return S.cache[key];
    const d = R.P.d, N = R.P.n;
    const pc = pctRank(d, R.carry, win, cc), pv = pctRank(d, R.vol, win, cc), pp = pctRank(d, R.prem, win, cc);
    const sC = new Float64Array(N).fill(NaN), sV = new Float64Array(N).fill(NaN), sP = new Float64Array(N).fill(NaN);
    const A = new Float64Array(N).fill(NaN), G = new Float64Array(N).fill(NaN), Wt = new Float64Array(N).fill(NaN);
    for (let t = 0; t < N; t++) {
      if (isNaN(pc[t]) || isNaN(pv[t]) || isNaN(pp[t])) continue;
      sC[t] = pc[t] * 100; sV[t] = (1 - pv[t]) * 100; sP[t] = pp[t] * 100;
      A[t] = (sC[t] + sV[t] + sP[t]) / 3;
      G[t] = Math.cbrt(sC[t] * sV[t] * sP[t]);
      Wt[t] = Math.pow(sC[t], cc.wC) * Math.pow(sV[t], cc.wV) * Math.pow(sP[t], cc.wP);
    }
    return (S.cache[key] = { R, sC, sV, sP, A, G, W: Wt });
  }
  const cdiOf = (X, ver) => (ver === "g" ? X.G : ver === "a" ? X.A : X.W);
  const verLabel = (v) => (v === "g" ? L("geometrik", "geometric") : v === "a" ? L("aritmetik", "arithmetic") : L("ağırlıklı geometrik", "weighted geometric"));
  /* Rejim dönemleri: art arda eşik üstü gözlemler; eksik değer ya da 10 günden uzun kur boşluğu dönemi böler */
  function episodes(d, y, th) {
    const out = [];
    let s = -1, mx = -Infinity, n = 0;
    const close = (e) => { if (s >= 0) out.push({ a: s, b: e, days: d[e] - d[s] + 1, obs: n, max: mx }); s = -1; mx = -Infinity; n = 0; };
    for (let t = 0; t < y.length; t++) {
      const on = !isNaN(y[t]) && y[t] >= th;
      if (on && s >= 0 && d[t] - d[t - 1] > 10) close(t - 1);
      if (on) { if (s < 0) s = t; n++; if (y[t] > mx) mx = y[t]; }
      else if (s >= 0) close(t - 1);
    }
    if (s >= 0) close(y.length - 1);
    return out;
  }
  const HORIZONS = [1, 3, 6, 12, 24];
  const BUCKETS = (cc) => [[0, 50, "< 50"], [50, cc.hi, `50 – ${nf(cc.hi)}`], [cc.hi, cc.ex, `${nf(cc.hi)} – ${nf(cc.ex)}`], [cc.ex, 100.0001, `≥ ${nf(cc.ex)}`]];
  /* Sonraki kur performansı: t'den h ay sonraki ilk gözleme kur değişimi (pozitif = hedef para birimi değer kaybetti) */
  function forwardFx(P, t, h) {
    const target = P.d[t] + Math.round(h * 30.4375), j = firstAtOrAfter(P, target);
    return j < P.n && P.d[j] - target <= 10 ? P.s[j] / P.s[t] - 1 : null;
  }

  function renderCdi(k) {
    const cc = cdiCfg(), X = cdiSeries(k.c, k, cc, cc.win), R = X.R, P = R.P, [lo, hi] = range(k), y = cdiOf(X, cc.ver);
    const fTxt = k.bps ? `${k.f} + ${k.bps} bps` : k.f;
    $("cdiTitle").textContent = L(`Carry Divergence Index: ${k.c} / ${fTxt}, ${verLabel(cc.ver)}, ${winLabel(cc.win)} pencere`,
      `Carry Divergence Index: ${k.c} / ${fTxt}, ${verLabel(cc.ver)}, ${winLabel(cc.win)} window`);
    const gd = $("cdiChart"), gd2 = $("cdiCompChart");
    const a = firstAtOrAfter(P, lo), b = lastAtOrBefore(P, hi);
    const xs = [], yv = [], cd = [], c1 = [], c2 = [], c3 = [];
    for (let t = a; t <= b; t++) {
      xs.push(P.iso[t]); yv.push(isNaN(y[t]) ? null : y[t]);
      c1.push(isNaN(X.sC[t]) ? null : X.sC[t]); c2.push(isNaN(X.sV[t]) ? null : X.sV[t]); c3.push(isNaN(X.sP[t]) ? null : X.sP[t]);
      cd.push([num(X.W[t], 1), num(X.G[t], 1), num(X.A[t], 1), num(X.sC[t], 0), num(X.sV[t], 0), num(X.sP[t], 0),
        isNaN(R.carry[t]) ? "–" : ppt(R.carry[t], 2), isNaN(R.vol[t]) ? "–" : pct(R.vol[t], 1), isNaN(R.prem[t]) ? "–" : ppt(R.prem[t], 2), R.peers[t] ? nf(R.peers[t]) : "–"]);
    }
    const sh = progShapes(k.c, k.prog);
    const thLines = [[cc.hi, css("--real")], [cc.ex, css("--loss")]].map(([v, col]) => ({ type: "line", xref: "paper", x0: 0, x1: 1, y0: v, y1: v, line: { color: col, width: 1.2, dash: "dash" } }));
    if (!yv.some((v) => v != null)) {
      const why = !P.n ? L("Bu çift için günlük kur yok (1978 programları gibi yalnızca aylık kur olan dönemlerde CDI hesaplanamaz).", "No daily FX for this pair (CDI cannot be computed where only monthly FX exists, as in the 1978 programs).")
        : L("Bu aralıkta CDI için tarihsel kapsam yetersiz (pencere dolmamış ya da faiz/EM7 verisi eksik). Daha kısa bir pencere ya da daha geç bir dönem deneyin.", "Insufficient historical coverage for CDI in this range (window not filled, or rate/EM7 data missing). Try a shorter window or a later period.");
      msg(gd, why); msg(gd2, why);
    } else {
      clearMsg(gd); clearMsg(gd2);
      const hov = `<b>CDI %{y:.1f}</b> <span style="color:#6b7682">(${L("ağırlıklı", "weighted")} %{customdata[0]} · ${L("geometrik", "geometric")} %{customdata[1]} · ${L("aritmetik", "arithmetic")} %{customdata[2]})</span><br>` +
        `${L("Skorlar", "Scores")}: carry %{customdata[3]} · vol %{customdata[4]} · ${L("prim", "premium")} %{customdata[5]}<br>` +
        `${L("Ham", "Raw")}: carry %{customdata[6]} · vol63 %{customdata[7]} · EM ${L("primi", "premium")} %{customdata[8]} (%{customdata[9]} ${L("eş", "peers")})<extra></extra>`;
      const tr = { type: "scatter", mode: "lines", name: "CDI", x: xs, y: yv, customdata: cd, connectgaps: false, line: { color: css("--accent"), width: 2 }, hovertemplate: hov,
        fill: "tozeroy", fillcolor: "rgba(36,116,176,0.08)" };
      const layout = baseLayout(L("CDI (0–100)", "CDI (0–100)"));
      layout.shapes = [...sh.shapes, ...thLines]; layout.annotations = sh.ann; layout.showlegend = false;
      layout.xaxis.range = [iso(lo), iso(hi)]; layout.yaxis.range = [0, 102]; layout.yaxis.autorange = false;
      S.syncing = true; Plotly.react(gd, [tr], tidyAnn(layout), plotConfig()); S.syncing = false;
      bindZoom(gd);
      const mk = (yy, name, col) => ({ type: "scatter", mode: "lines", name, x: xs, y: yy, connectgaps: false, line: { color: col, width: 1.5 }, hovertemplate: `${name}: %{y:.0f}<extra></extra>` });
      const l2 = baseLayout(L("Skor (0–100)", "Score (0–100)"));
      l2.shapes = sh.shapes; l2.annotations = sh.ann; l2.xaxis.range = [iso(lo), iso(hi)]; l2.yaxis.range = [0, 102]; l2.yaxis.autorange = false;
      S.syncing = true;
      Plotly.react(gd2, [mk(c1, L("Carry skoru", "Carry score"), css("--accent")), mk(c2, L("Volatilite skoru", "Volatility score"), css("--gain")),
        mk(c3, L("EM prim skoru", "EM premium score"), css("--real"))], tidyAnn(l2), plotConfig());
      S.syncing = false;
      bindZoom(gd2);
    }
    const peersTxt = cc.basket === "sel" ? L("üstte seçili para birimleri", "the currencies selected above") : L("EM-8 sepeti (BRL, HUF, IDR, INR, MXN, PLN, TRY, ZAR)", "the EM-8 basket (BRL, HUF, IDR, INR, MXN, PLN, TRY, ZAR)");
    $("cdiNote").textContent = L(
      `${winLabel(cc.win)} · Ağırlıklar: faiz farkı ${nf(cc.wC, 2)}, düşük oynaklık ${nf(cc.wV, 2)}, prim ${nf(cc.wP, 2)}. Sepet: ${peersTxt}. Eşikler: ${nf(cc.hi)} ve ${nf(cc.ex)}.`,
      `${winLabel(cc.win)} · Weights: carry ${nf(cc.wC, 2)}, low volatility ${nf(cc.wV, 2)}, spread ${nf(cc.wP, 2)}. Peers: ${peersTxt}. Thresholds: ${nf(cc.hi)} and ${nf(cc.ex)}.`);
    { let ii = P.n - 1; while (ii >= 0 && isNaN(y[ii])) ii--;
      $("cdiNote").textContent += " " + L(`Son CDI değeri: ${ii >= 0 ? fdate(P.iso[ii]) : "–"} (günlük kur ve o ayın ortalama faiziyle; "Sonraki kur performansı" tablosu o gün bilinen faizle hesaplanır).`,
        `Latest CDI value: ${ii >= 0 ? fdate(P.iso[ii]) : "–"} (daily FX and the month's average rate; the "Subsequent FX performance" table uses the rate known on the day).`); }
    // rejim dönemleri
    const inR = (e) => P.d[e.b] >= lo && P.d[e.a] <= hi;
    const eh = episodes(P.d, y, cc.hi).filter(inR), ee = episodes(P.d, y, cc.ex).filter(inR);
    const lastT = P.n - 1;
    const row = (e, lab) => {
      const ma = S.mOf[P.d[e.a]], mb = S.mOf[P.d[e.b]], rc = reerCum(k.c, ma, mb), r0 = resMAt(k.c, ma), r1 = resMAt(k.c, mb), c0 = caAt(k.c, ma), c1 = caAt(k.c, mb);
      return `<tr><td class="l">${lab}</td><td>${fdate(P.iso[e.a])}</td><td>${e.b === lastT && !isNaN(y[lastT]) ? `<b>${L("sürüyor", "ongoing")}</b>` : fdate(P.iso[e.b])}</td>` +
        `<td>${nf(e.days)}</td><td>${nf(e.obs)}</td><td>${num(e.max, 1)}</td><td class="${cls(rc)}">${rc == null ? "–" : pct(rc / 100, 1)}</td>` +
        `<td>${r0 == null || r1 == null ? "–" : `${nf(r0, 1)} → ${nf(r1, 1)}`}</td><td>${c0 == null ? "–" : `${pct(c0 / 100, 1)}${c1 != null && S.mIso[mb].slice(0, 4) !== S.mIso[ma].slice(0, 4) ? ` → ${pct(c1 / 100, 1)}` : ""}`}</td></tr>`;
    };
    const top = (arr) => [...arr].sort((p, q) => q.days - p.days).slice(0, 12).sort((p, q) => p.a - q.a);
    const sumDays = (arr) => arr.reduce((s, e) => s + e.days, 0), longest = (arr) => arr.reduce((m, e) => Math.max(m, e.days), 0);
    let h = `<thead><tr><th class="l">${L("Rejim", "Regime")}</th><th>${L("Başlangıç", "Start")}</th><th>${L("Bitiş", "End")}</th><th>${L("Süre (gün)", "Duration (days)")}</th><th>${L("Gözlem", "Observations")}</th><th>${L("En yüksek CDI", "Max CDI")}</th><th>${L("Reel değerlenme (dönem içinde)", "Real appreciation (within period)")}</th><th>${L("Rezerv (ay ithalat)", "Reserves (months of imports)")}</th><th>${L("Cari denge (% GSYH)", "Current account (% of GDP)")}</th></tr></thead><tbody>`;
    h += top(ee).map((e) => row(e, `<span class="tag crisis">≥ ${nf(cc.ex)}</span>`)).join("") + top(eh).map((e) => row(e, `<span class="tag on">≥ ${nf(cc.hi)}</span>`)).join("");
    if (!eh.length) h += `<tr><td colspan="9" class="dim">${L("Görünen aralıkta eşik üstü dönem yok.", "No period above the threshold in the visible range.")}</td></tr>`;
    $("cdiEpTable").innerHTML = h + "</tbody>";
    const curHi = eh.length && eh[eh.length - 1].b === lastT ? eh[eh.length - 1] : null, curEx = ee.length && ee[ee.length - 1].b === lastT ? ee[ee.length - 1] : null;
    $("cdiEpNote").textContent = L(
      `CDI ≥ ${nf(cc.hi)} · ${nf(eh.length)} dönem, ${nf(sumDays(eh))} gün, en uzun ${nf(longest(eh))} gün. CDI ≥ ${nf(cc.ex)} · ${nf(ee.length)} dönem, ${nf(sumDays(ee))} gün, en uzun ${nf(longest(ee))} gün.${curHi ? ` Devam eden dönem ${nf(curHi.days)} gün${curEx ? `, üst eşikte ${nf(curEx.days)} gün` : ""}.` : ""} En uzun 12 dönem takvim günüyle gösterilir. 10 günü aşan veri kesintileri dönemi sona erdirir.`,
      `CDI ≥ ${nf(cc.hi)} · ${nf(eh.length)} periods, ${nf(sumDays(eh))} days, longest ${nf(longest(eh))} days. CDI ≥ ${nf(cc.ex)} · ${nf(ee.length)} periods, ${nf(sumDays(ee))} days, longest ${nf(longest(ee))} days.${curHi ? ` Current run: ${nf(curHi.days)} days${curEx ? `, ${nf(curEx.days)} at the higher threshold` : ""}.` : ""} The table shows the 12 longest runs in calendar days. Gaps over 10 days end a run.`);
    renderCdiFwd(k, cc, lo, hi);
    renderMacro(k, cc);
  }
  function renderCdiFwd(k, cc, lo, hi) {
    const pool = $("cdiPool").checked, curs = pool ? TARGETS : [k.c], B = BUCKETS(cc);
    const acc = B.map(() => HORIZONS.map(() => []));
    for (const c of curs) {
      const X = cdiSeries(c, k, cc, cc.win, true), P = X.R.P, y = cdiOf(X, cc.ver);   // o gün bilinen faizle (ileriye bakmadan)
      const a = pool ? 0 : firstAtOrAfter(P, lo), b = pool ? P.n - 1 : lastAtOrBefore(P, hi);
      for (let t = a; t <= b; t++) {
        if (isNaN(y[t])) continue;
        const bi = B.findIndex(([x0, x1]) => y[t] >= x0 && y[t] < x1);
        if (bi < 0) continue;
        HORIZONS.forEach((h, hi2) => { const v = forwardFx(P, t, h); if (v != null) acc[bi][hi2].push(v); });
      }
    }
    let h = `<thead><tr><th class="l">CDI</th>${HORIZONS.map((m) => `<th>${nf(m)} ${L("ay", "mo")}</th>`).join("")}</tr></thead><tbody>`;
    B.forEach(([, , lab], bi) => {
      h += `<tr><td class="l">${lab}</td>` + HORIZONS.map((_, hi2) => {
        const v = acc[bi][hi2];
        if (v.length < 20) return `<td class="dim">${v.length ? `n=${nf(v.length)}` : "–"}</td>`;
        const md = median(v), big = v.filter((x) => x > 0.1).length / v.length;
        return `<td><b class="${cls(-md)}">${pct(md, 1)}</b><br><small class="dim">&gt;%10: ${pct(big, 0)} · n=${nf(v.length)}</small></td>`;
      }).join("") + "</tr>";
    });
    $("cdiFwdTable").innerHTML = h + "</tbody>";
    $("cdiFwdNote").textContent = L(
      `${pool ? "Tüm para birimleri ve dönemler." : `${k.c}, seçili dönem.`} CDI önceki ayın faizlerine dayanır. Hücreler medyan kur değişimini, %10’u aşan artışların payını ve gözlem sayısını gösterir. Vadeler örtüşür. 20’den az gözlemde yalnızca sayı verilir.`,
      `${pool ? "All currencies and dates." : `${k.c}, selected dates.`} CDI uses prior-month rates. Cells show median FX change, the share of increases above 10% and the count. Horizons overlap. Only the count appears below 20 observations.`);
    { const endD = Math.max(...curs.map((c) => { const P = cdiSeries(c, k, cc, cc.win, true).R.P; return P.n ? P.d[P.n - 1] : 0; }));
      $("cdiFwdNote").textContent += " " + L(`Son veri tarihini (${fdate(iso(endD))}) aşan vadeler hariçtir.`,
        `Horizons beyond the last observation (${fdate(iso(endD))}) are excluded.`); }
  }
  /* CSV: dört pencere, üç sürüm, skorlar ve ham bileşenler (madde 13) */
  function dlCdi() {
    const k = cfg(), cc = cdiCfg(), base = cdiSeries(k.c, k, cc, "3"), R = base.R, P = R.P;
    const per = Object.fromEntries(CDI_WINS.map((w) => [w, cdiSeries(k.c, k, cc, w)]));
    const head = ["date", `fx_${k.c}_per_${k.f}`, "carry_pp", "fx_vol_" + cc.volN + "d", "em7_premium_pp", "em7_peers",
      ...CDI_WINS.flatMap((w) => [`carry_score_${w}`, `vol_score_${w}`, `premium_score_${w}`, `cdi_weighted_${w}`, `cdi_geometric_${w}`, `cdi_arithmetic_${w}`])];
    const f = (v, dd) => (v == null || !isFinite(v)) ? "" : isEN() ? v.toFixed(dd) : v.toFixed(dd).replace(".", ",");
    const rows = [];
    for (let t = 0; t < P.n; t++) {
      rows.push([P.iso[t], f(P.s[t], 8), f(R.carry[t], 4), f(R.vol[t], 6), f(R.prem[t], 4), R.peers[t] || "",
        ...CDI_WINS.flatMap((w) => { const X = per[w]; return [f(X.sC[t], 2), f(X.sV[t], 2), f(X.sP[t], 2), f(X.W[t], 2), f(X.G[t], 2), f(X.A[t], 2)]; })]);
    }
    download(`cdi_${k.c}_${k.f}${k.bps ? `_m${k.bps}` : ""}_${cc.basket}.csv`, head, rows);
  }

  // ── Reel kur, rezervler ve cari denge (CDI ile birlikte) ──────────────
  /* REER_12M_Change = (REER_t / REER_t−12 − 1) · 100
     Cumulative_REER_Appreciation = (REER_t / REER_rejim başı − 1) · 100      (endeks yükselişi = reel değerlenme)
     Rezerv yeterliliği = altın hariç rezervler / son 12 ayın ortalama aylık ithalatı (ay). Cari denge: % GSYH, yıllık. */
  const MAC = (c) => S.MAC && S.MAC.cur[c];
  const mIdx = (k) => k - S.macOff;                   // rates ayı → macro ayı (aynı başlangıç: fark 0)
  const reerAt = (c, m) => { const e = MAC(c); const v = e ? e.reer[mIdx(m)] : null; return v == null ? null : v; };
  const reer12 = (c, m) => { const a = reerAt(c, m), b = reerAt(c, m - 12); return a == null || b == null ? null : (a / b - 1) * 100; };
  const reerCum = (c, m0, m1) => { const a = reerAt(c, m0), b = reerAt(c, m1); return a == null || b == null ? null : (b / a - 1) * 100; };
  const resMAt = (c, m) => { const e = MAC(c); const v = e ? e.resM[mIdx(m)] : null; return v == null ? null : v; };
  const caAt = (c, m) => { const e = MAC(c); if (!e) return null; const v = e.ca[S.mIso[m].slice(0, 4)]; return v == null ? null : v; };
  const SRC = (c, m) => { const e = MAC(c); const v = e ? e.reerSrc[mIdx(m)] : 0; return v === 1 ? "BIS" : v === 2 ? "IMF" : v >= 3 ? L("TÜFE vekili", "CPI proxy") : ""; };
  /* Aylık CDI: ayın son günlük değeri */
  function cdiMonthly(c, k, cc, pit = false) {
    const X = cdiSeries(c, k, cc, cc.win, pit), y = cdiOf(X, cc.ver), P = X.R.P, out = new Array(S.R.n).fill(null);
    for (let t = 0; t < P.n; t++) { const m = S.mOf[P.d[t]]; if (m >= 0) out[m] = isNaN(y[t]) ? null : y[t]; }   // ayın son gözlemi kazanır
    return out;
  }
  function renderMacro(k, cc) {
    const [lo, hi] = range(k), m0 = Math.max(0, S.mOf[Math.max(0, lo)]), m1 = S.mOf[Math.min(hi, S.ND - 1)], c = k.c;
    const X = cdiSeries(c, k, cc, cc.win), y = cdiOf(X, cc.ver), P = X.R.P;
    const eps = episodes(P.d, y, cc.hi).filter((e) => P.d[e.b] >= lo && P.d[e.a] <= hi);
    const sh = progShapes(c, k.prog);
    const regimeRects = eps.map((e) => ({ type: "rect", xref: "x", yref: "paper", x0: P.iso[e.a], x1: P.iso[e.b], y0: 0, y1: 1, layer: "below", line: { width: 0 }, fillcolor: "rgba(230,126,34,0.16)" }));
    const prog = progById(k.prog), pm0 = prog && prog.cur === c ? S.mOf[dnum(prog.start)] : null;
    const xs = [], r12 = [], cum = [], cd = [], rm = [], ca = [], cdC = [];
    for (let m = m0; m <= m1; m++) {
      xs.push(S.mIso[m]); r12.push(reer12(c, m)); rm.push(resMAt(c, m)); ca.push(caAt(c, m));
      const cu = pm0 != null && m >= pm0 ? reerCum(c, pm0, m) : null;
      cum.push(cu);
      cd.push([SRC(c, m), reerAt(c, m) == null ? "–" : nf(reerAt(c, m), 1), cu == null ? "–" : pct(cu / 100, 1)]);
      cdC.push([resMAt(c, m) == null ? "–" : nf(resMAt(c, m), 1), MAC(c) && MAC(c).resBn[mIdx(m)] != null ? nf(MAC(c).resBn[mIdx(m)], 1) : "–"]);
    }
    const draw = (id, traces, ytitle, note, extra = {}) => {
      const gd = $(id);
      if (!traces.some((t) => t.y.some((v) => v != null))) return msg(gd, L("Bu aralıkta veri yok.", "No data in this range."));
      clearMsg(gd);
      const layout = baseLayout(ytitle);
      layout.shapes = [...sh.shapes, ...regimeRects]; layout.annotations = sh.ann; layout.xaxis.range = [iso(lo), iso(hi)];
      const yr = yRange(traces, iso(lo), iso(hi), true);
      layout.yaxis.range = yr; layout.yaxis.autorange = false;
      Object.assign(layout.yaxis, extra);
      S.syncing = true; Plotly.react(gd, traces, tidyAnn(layout), plotConfig()); S.syncing = false;
      bindZoom(gd);
    };
    const tr12 = { type: "scatter", mode: "lines", name: L("REER 12 aylık değişim", "REER 12-month change"), x: xs, y: r12, customdata: cd, connectgaps: false, line: { color: css("--accent"), width: 1.8 },
      hovertemplate: `REER 12${L("a", "m")}: %{y:.1f}% · ${L("endeks", "index")} %{customdata[1]} (%{customdata[0]})${pm0 != null ? ` · ${L("program başından beri", "since program start")} %{customdata[2]}` : ""}<extra></extra>` };
    const traces = [tr12];
    if (pm0 != null) traces.push({ type: "scatter", mode: "lines", name: L("Program başından kümülatif reel değerlenme", "Cumulative real appreciation since program start"), x: xs, y: cum, connectgaps: false,
      line: { color: css("--real"), width: 1.8, dash: "dot" }, hoverinfo: "skip" });
    draw("reerChart", traces, L("Reel değerlenme (%)", "Real appreciation (%)"), "", { ticksuffix: "%" });
    $("reerChart").layout && Plotly.relayout($("reerChart"), { showlegend: true });
    draw("resChart", [{ type: "scatter", mode: "lines", name: L("İthalat karşılama süresi (ay)", "Reserves (months of imports)"), x: xs, y: rm, customdata: cdC, connectgaps: false,
      line: { color: css("--gain"), width: 1.8 }, hovertemplate: L("%{customdata[0]} aylık ithalat · %{customdata[1]} mlr $<extra></extra>", "%{customdata[0]} months of imports · $%{customdata[1]} bn<extra></extra>") }],
      L("Altın hariç rezervler / aylık ithalat (ay)", "Reserves ex gold / monthly imports (months)"));
    draw("caChart", [{ type: "scatter", mode: "lines", name: L("Cari denge (% GSYH)", "Current account (% of GDP)"), x: xs, y: ca, connectgaps: false,
      line: { color: css("--loss"), width: 1.8, shape: "hv" }, hovertemplate: `%{y:.1f}% ${L("GSYH", "of GDP")}<extra></extra>` }], L("Cari denge (% GSYH, yıllık)", "Current account (% of GDP, annual)"), "", { ticksuffix: "%" });
    const lk = S.MAC.links[c];
    $("macroNote").textContent = L(
      `Turuncu alanlar CDI ≥ ${nf(cc.hi)} dönemleri, mavi gölgeler ${c} programları. REER: BIS geniş sepet (1994+)${lk ? `; öncesi ${lk.src === 2 ? "IMF REER" : "TÜFE'ye dayalı ABD'ye karşı reel kur (vekil)"} ile zincirlendi (BIS döneminde 12 aylık değişim korelasyonu ${num(lk.corr12m, 2)})` : c === "UYU" ? "; Uruguay için yalnızca IMF REER" : ""}. Endeksin yükselmesi reel değerlenmedir. ${pm0 != null ? `Noktalı çizgi seçili programın başından (${fmonth(S.mIso[pm0])}) kümülatif reel değerlenme. ` : ""}Rezervler: IMF, altın hariç, son 12 ayın ortalama aylık ithalatına oranı. Cari denge: Dünya Bankası, yıllık, yalnızca gerçekleşen.`,
      `Orange areas are CDI ≥ ${nf(cc.hi)} periods, blue shading marks ${c} programs. REER: BIS broad basket (1994+)${lk ? `; earlier chained with ${lk.src === 2 ? "IMF REER" : "a CPI-based real rate against USD (proxy)"} (12-month change correlation in the BIS period ${num(lk.corr12m, 2)})` : c === "UYU" ? "; IMF REER only for Uruguay" : ""}. A rising index is real appreciation. ${pm0 != null ? `The dotted line is cumulative real appreciation since the selected program's start (${fmonth(S.mIso[pm0])}). ` : ""}Reserves: IMF, excluding gold, relative to average monthly imports over the last 12 months. Current account: World Bank, annual, actual data only.`);
    // CDI gruplarına göre makro göstergeler (madde 18)
    const pool = $("cdiPool").checked, curs = pool ? TARGETS : [c], B = BUCKETS(cc);
    const acc = B.map(() => ({ n: 0, r: [], rm: [], ca: [] }));
    for (const cu of curs) {
      const cm = cdiMonthly(cu, k, cc, true);                   // o gün bilinen faizle
      for (let m = pool ? 0 : m0; m <= (pool ? S.R.n - 1 : m1); m++) {
        const v = cm[m];
        if (v == null) continue;
        const bi = B.findIndex(([x0, x1]) => v >= x0 && v < x1);
        if (bi < 0) continue;
        const a = acc[bi]; a.n++;
        const ref = mEnd(m), r = pubM((mm) => reer12(cu, mm), ref, "reer").v, q = pubM((mm) => resMAt(cu, mm), ref, "resM").v, w = pubY(MAC(cu) ? MAC(cu).ca : {}, ref, "ann").v;   // ay sonunda yayımlanmış son değerler
        if (r != null) a.r.push(r); if (q != null) a.rm.push(q); if (w != null) a.ca.push(w);
      }
    }
    const cell = (v, f) => (v.length < 6 ? `<td class="dim">${v.length ? `n=${v.length}` : "–"}</td>` : `<td>${f(median(v))}<br><small class="dim">n=${nf(v.length)}</small></td>`);
    let h = `<thead><tr><th class="l">CDI</th><th>${L("Ay", "Months")}</th><th>${L("Medyan REER 12 aylık değişim", "Median REER 12-month change")}</th><th>${L("Medyan rezerv (ay ithalat)", "Median reserves (months of imports)")}</th><th>${L("Medyan cari denge (% GSYH)", "Median current account (% of GDP)")}</th></tr></thead><tbody>`;
    B.forEach(([, , lab], bi) => { const a = acc[bi]; h += `<tr><td class="l">${lab}</td><td>${nf(a.n)}</td>${cell(a.r, (x) => pct(x / 100, 1))}${cell(a.rm, (x) => nf(x, 1))}${cell(a.ca, (x) => pct(x / 100, 1))}</tr>`; });
    $("macroTable").innerHTML = h + "</tbody>";
    $("macroTableNote").textContent = L("CDI önceki ayın faizlerine dayanır. ", "CDI uses prior-month rates. ") + lagTxt() + ". " + L(
      `${pool ? "Tüm para birimleri ve dönemler" : `${c}, seçili dönem`} · Ay sonu CDI düzeyine göre medyan ve gözlem sayısı. En az 6 gözlem gerekir.`,
      `${pool ? "All currencies and dates" : `${c}, selected dates`} · Median and count by month-end CDI. At least 6 observations are required.`);
  }

  // ── Makro sekmesi: kriz ile normalleşmeyi ayıran göstergeler (A grubu, 2026-12-14) ──
  const ANN = (c, k) => (S.MAC && S.MAC.ann && S.MAC.ann[c] && S.MAC.ann[c][k]) || {};
  const QQ = (c, k) => (S.MAC && S.MAC.q && S.MAC.q[c] && S.MAC.q[c][k]) || {};
  const yMid = (y) => `${y}-07-01`;
  const qMid = (q) => `${q.slice(0, 4)}-${String(+q.slice(-1) * 3 - 1).padStart(2, "0")}-15`;
  const annS = (c, k) => { const o = ANN(c, k), ys = Object.keys(o).sort(); return { x: ys.map(yMid), y: ys.map((y) => o[y]), k: ys, f: "A" }; };
  const qS = (c, k) => { const o = QQ(c, k), qs = Object.keys(o).sort(); return { x: qs.map(qMid), y: qs.map((q) => o[q]), k: qs, f: "Q" }; };
  /* Grafiğin altına her serinin son gözlem dönemi: "son yayımlanan makro veri" grafiğin neden erken bittiğini gösterir */
  /* Gözlemin dönem etiketi: yıllık "2024", çeyreklik "2024 Q2", aylık "Haz 2024", günlük tarih (çizimdeki yıl ortası / çeyrek ortası tarihler yapaydır) */
  const perLab = (f, x) => { x = String(x); return f === "A" ? x.slice(0, 4) : f === "Q" ? `${x.slice(0, 4)} Q${Math.floor((+x.slice(5, 7) - 1) / 3) + 1}` : f === "D" ? fdate(x) : fmonth(x.slice(0, 7) + "-01"); };
  /* Makro grafiklerinde üzerine gelince her seri kendi dönemini yazar; üst başlık en ince sıklığa göre yıl / çeyrek / ay / gün */
  function periodHover(layout, traces) {
    const fs = new Set();
    for (const t of traces) {
      if (!t.x || !t.y || !t.y.some((v) => v != null)) continue;
      const f = t.meta || "M"; fs.add(f);
      t.customdata = t.x.map((x) => perLab(f, x));
      if (t.hovertemplate) t.hovertemplate = t.hovertemplate.replace("<extra></extra>", ` <span style="color:#6b7682">(%{customdata})</span><extra></extra>`);
    }
    layout.xaxis.hoverformat = fs.has("D") ? L("%d.%m.%Y", "%d %b %Y") : fs.has("M") ? "%b %Y" : fs.has("Q") ? "%Y Q%q" : "%Y";
  }
  function lastObsNote(gd, traces) {
    let el = $(gd.id + "Last");
    if (!el) { el = document.createElement("p"); el.id = gd.id + "Last"; el.className = "chart-note lastobs"; gd.after(el); }
    const per = (t, x) => perLab(t.meta || "M", x);
    const seen = new Set(), parts = [];
    for (const t of traces) {
      if (!t.x || !t.y || seen.has(t.name)) continue;
      let i = t.y.length - 1; while (i >= 0 && (t.y[i] == null || !isFinite(t.y[i]))) i--;
      if (i < 0) continue;
      seen.add(t.name); parts.push(`${t.name.replace(/ \(.*?\)$/, "")}: ${per(t, String(t.x[i]))}`);
    }
    el.textContent = parts.length ? L("Son gözlemler · ", "Latest observations · ") + parts.join("; ") + "." : "";
  }
  function renderMakro(k) {
    const c = k.c, [lo, hi] = range(k), A0 = iso(lo - 400), B0 = iso(hi + 400), sh = progShapes(c, k.prog);
    $("mkTitle").textContent = L(`${c} · ${nm(c)}: dış kırılganlık, büyüme, maliye ve kredi`, `${c} · ${nm(c)}: external vulnerability, growth, fiscal and credit`);
    setSeg("lagSeg", String(S.lagMul));
    const clip = (s) => { const x = [], y = [], kk = []; s.x.forEach((d, i) => { if (d >= A0 && d <= B0) { x.push(d); y.push(s.y[i]); kk.push(s.k ? s.k[i] : d); } }); return { x, y, k: kk, f: s.f }; };
    const line = (s, name, color, extra = {}) => Object.assign({ type: "scatter", mode: "lines+markers", name, x: s.x, y: s.y, meta: s.f || "M", line: { color, width: 2 }, marker: { size: 4 }, connectgaps: false,
      hovertemplate: `${name}: %{y:,.2f}<extra></extra>` }, extra);
    const bar = (s, name, color, unit = "") => ({ type: "bar", name, x: s.x, y: s.y, meta: s.f || "M", marker: { color }, width: 300 * 864e5, hovertemplate: `${name}: %{y:,.2f}${unit}<extra></extra>` });
    const draw = (id, traces, ytitle, opts = {}) => {
      const gd = $(id);
      if (!traces.some((t) => t.y && t.y.some((v) => v != null))) return msg(gd, L(`Bu aralıkta ${c} için veri yok.`, `No ${c} data in this range.`));
      clearMsg(gd);
      const layout = baseLayout(ytitle);
      let xEnd = iso(hi);                                     // tam dönemde eksen grafiğin kendi son verisine kadar (ör. haftalık rezerv)
      if (!S.range) for (const t of traces) for (let i = t.x.length - 1; i >= 0; i--) if (t.y[i] != null) { if (String(t.x[i]) > xEnd) xEnd = String(t.x[i]); break; }
      layout.xaxis.range = [iso(lo), xEnd];
      layout.yaxis.autorange = true; layout.barmode = "relative"; layout.bargap = 0.1;
      layout.legend = { orientation: "h", x: 0, xref: "paper", yref: "container", y: 0, yanchor: "bottom", font: { size: 12 } }; layout.margin.b = 82; layout.margin.t = 18;   // lejant kutunun en altında: yıl etiketlerine binmez   // lejant altta: üstteki olay işaretleri ve program etiketleri açık kalsın
      layout.shapes = [...sh.shapes, ...(opts.shapes || [])]; layout.annotations = sh.ann;
      if (opts.y2) layout.yaxis2 = Object.assign({ overlaying: "y", side: "right", showgrid: false, zeroline: false, fixedrange: true, title: { text: opts.y2, font: { color: css("--muted"), size: 12 } } }, opts.y2x || {});
      if (opts.suffix) layout.yaxis.ticksuffix = opts.suffix;
      if (opts.zero) layout.yaxis.rangemode = "tozero";
      if (opts.log) { layout.yaxis.type = "log"; layout.yaxis.exponentformat = "none"; layout.yaxis.separatethousands = true; }
      layout.margin.r = opts.y2 ? 60 : layout.margin.r;
      periodHover(layout, traces);
      S.syncing = true; Plotly.react(gd, traces, tidyAnn(layout), plotConfig()); S.syncing = false;
      bindZoom(gd);
      lastObsNote(gd, traces);
    };
    // 0) enflasyon: hedef ve fonlama dövizinin 12 aylık TÜFE enflasyonu (aylık); %300'ü aşarsa log ölçek
    {
      const mi0 = Math.max(0, S.mOf[Math.max(0, lo - 400)]), mi1 = S.mOf[Math.min(hi, S.ND - 1)], ix = [], ic = [], iFd = [];
      for (let m = mi0; m <= mi1; m++) { ix.push(S.mIso[m]); ic.push(infAt(c, m)); iFd.push(infAt(k.f, m)); }
      const big = ic.some((v) => v != null && v > 300);
      draw("mkInf", [line({ x: ix, y: ic }, L(`${c} enflasyonu (12 ay)`, `${c} inflation (12m)`), css("--accent"), { mode: "lines" }),
        Object.assign(line({ x: ix, y: iFd }, L(`${k.f} enflasyonu (12 ay)`, `${k.f} inflation (12m)`), css("--loss"), { mode: "lines" }), { line: { color: css("--loss"), width: 1.5, dash: "dot" } })],
        L("Yıllık TÜFE değişimi, %", "CPI, % y/y") + (big ? L(" · log ölçek", " · log scale") : ""), { suffix: "%", ...(big ? { log: true } : {}) });
      $("mkInfNote").textContent = big ? L("Enflasyon %300'ü aştığı için ölçek logaritmik; sıfır ve negatif değerler bu ölçekte görünmez.", "Log scale because inflation exceeds 300%; zero and negative values do not show on it.") : "";
    }
    // 1) dış tampon: rezerv / kısa vadeli dış borç (yıllık) ve rezervler ithalat ayı (aylık)
    const rs = clip(annS(c, "resStd")), m0 = Math.max(0, S.mOf[Math.max(0, lo - 400)]), m1 = S.mOf[Math.min(hi, S.ND - 1)], rx = [], ry = [];
    for (let m = m0; m <= m1; m++) { rx.push(S.mIso[m]); ry.push(resMAt(c, m)); }
    const rsq = clip(qS(c, "resStdQ")), rdu = clip(qS(c, "resDue"));
    draw("mkExt", [line(rs, L("Rezerv / kısa vadeli dış borç (kat, yıllık, Dünya Bankası IDS)", "Reserves / short-term external debt (×, annual, World Bank IDS)"), css("--accent")),
      line(rsq, L("Rezerv / kısa vadeli dış borç (çeyreklik, QEDS)", "Reserves / short-term external debt (quarterly, QEDS)"), "#6a3fb5", { mode: "lines" }),
      line(clip(qS(c, "resBis")), L("Rezerv / yabancı bankaların 1 yıla kadar vadeli alacakları (BIS)", "Reserves / foreign banks’ claims due within 1 year (BIS)"), "#ef8a00", { mode: "lines" }),
      line(rdu, L("Rezerv / 12 ayda vadesi gelen anapara (QEDS)", "Reserves / principal due within 12 months (QEDS)"), "#1b9e4b", { mode: "lines" }),
      Object.assign(line({ x: rx, y: ry }, L("İthalat karşılama süresi (ay, sağ eksen)", "Reserves, months of imports (right axis)"), css("--muted"), { mode: "lines", yaxis: "y2" }), { line: { color: css("--muted"), width: 1.3, dash: "dot" } })],
      L("Rezerv / kısa vadeli dış borç", "Reserves / short-term debt"), { y2: L("Ay", "Months of imports"),
        shapes: [{ type: "line", xref: "paper", x0: 0, x1: 1, yref: "y", y0: 1, y1: 1, line: { color: css("--loss"), width: 1, dash: "dash" } }] });
    // 1a) rezerv düzeyi (milyar USD, sol) ve ekonomiye göre büyüklüğü (%, sağ)
    const y2l = (s, name, col, dash) => Object.assign(line(s, name, col, { yaxis: "y2", hovertemplate: `${name}: %{y:,.1f}%<extra></extra>` }), { line: { color: col, width: 1.6, dash } });
    draw("mkRes", [line({ x: rx, y: rx.map((_, i) => resBnAt(c, m0 + i)) }, L("Altın hariç rezervler (aylık)", "Reserves excluding gold (monthly)"), css("--accent"), { mode: "lines" }),
      Object.assign(line(clip(annS(c, "resTot")), L("Altın dâhil rezervler (yıl sonu)", "Reserves including gold (year-end)"), "#c9a227"), { line: { color: "#c9a227", width: 1.6 } }),
      y2l(clip(annS(c, "resM2")), L("Rezerv / geniş para (sağ eksen)", "Reserves / broad money (right axis)"), "#6a3fb5", "dot"),
      y2l(clip(annS(c, "resGdp")), L("Rezerv / GSYH (sağ eksen)", "Reserves / GDP (right axis)"), "#1b9e4b", "dot")],
      L("Milyar USD", "USD billion"), { zero: true, y2: "%", y2x: { ticksuffix: "%", rangemode: "tozero" } });
    // 1b) Türkiye: TCMB brüt, net (Stand-By) ve swap hariç net rezerv tahmini
    const trBox = $("mkTrBox");
    trBox.hidden = c !== "TRY";
    if (c === "TRY" && S.MAC.trres) {
      const T = S.MAC.trres, xs = [], g = [], n = [], e = [], so = [], sr = [], rg = [], re = [];
      for (let m = m0; m <= m1; m++) {
        const q = mIdx(m); xs.push(S.mIso[m]); g.push(T.gross[q]); n.push(T.nir[q]); e.push(T.exSwap[q]);
        const o = T.stOrig ? T.stOrig[q] : null, r = T.stRem ? T.stRem[q] : null;
        so.push(o); sr.push(r); rg.push(r && T.gross[q] != null ? T.gross[q] / r : null); re.push(r && T.exSwap[q] != null ? T.exSwap[q] / r : null);
      }
      const hasKv = sr.some((v) => v != null);
      const TW = S.MAC.trresW || {}, wk = TW.dates ? { x: TW.dates, f: "D" } : null;   // haftalık / günlük: son gözleme kadar
      draw("mkTr", [line(wk ? { ...wk, y: TW.gross } : { x: xs, y: g }, L("Brüt rezerv (haftalık)", "Gross reserves (weekly)"), css("--accent"), { mode: "lines" }),
        line(wk ? { ...wk, y: TW.nir } : { x: xs, y: n }, L("Net rezerv, Stand-By tanımı (haftalık)", "Net reserves, Stand-By definition (weekly)"), css("--ink"), { mode: "lines" }),
        Object.assign(line(TW.exDates ? { x: TW.exDates, y: TW.exSwap, f: "D" } : { x: xs, y: e }, L("Swap hariç net rezerv (günlük tahmin)", "Net reserves excluding swaps (daily estimate)"), css("--loss"), { mode: "lines" }), { line: { color: css("--loss"), width: 2, dash: "dot" } }),
        ...(hasKv ? [Object.assign(line({ x: xs, y: sr }, L("Kısa vadeli dış borç, kalan vadeye göre (TCMB)", "Short-term external debt, remaining maturity (CBRT)"), "#6a3fb5", { mode: "lines" }), { line: { color: "#6a3fb5", width: 2 } }),
          Object.assign(line({ x: xs, y: so }, L("Kısa vadeli dış borç, orijinal vadeye göre (TCMB)", "Short-term external debt, original maturity (CBRT)"), "#6a3fb5", { mode: "lines" }), { line: { color: "#6a3fb5", width: 1.3, dash: "dash" } })] : [])],
        L("Milyar USD (ay sonu)", "USD billion (month-end)"));
      // rezerv bileşimi (açılır panel): altın ve döviz yığılmış çubuk (ay sonu, milyar USD), altın payı sağ eksende çizgi
      if (T.gold) {
        const gx = [], gg = [], gf = [], gs = [];
        for (let m = m0; m <= m1; m++) { const q = mIdx(m), a = T.gold[q], b = T.fx[q]; gx.push(S.mIso[m]); gg.push(a); gf.push(b); gs.push(a != null && b != null && a + b > 0 ? (100 * a) / (a + b) : null); }
        const bn = L(" mlr $", " bn $"), mb = (y, name, col) => Object.assign(bar({ x: gx, y, f: "M" }, name, col, bn), { width: 25 * 864e5 });
        draw("mkGold", [mb(gg, L("Altın", "Gold"), "#c9a227"), mb(gf, L("Döviz", "Foreign currency"), css("--accent")),
          Object.assign(line({ x: gx, y: gs, f: "M" }, L("Altının payı (sağ eksen)", "Gold share (right axis)"), css("--ink"), { mode: "lines" }),
            { yaxis: "y2", hovertemplate: `${L("Altının payı", "Gold share")}: %{y:.1f}%<extra></extra>` })],
          L("Milyar USD (ay sonu)", "USD billion (month-end)"), { y2: L("Altının payı, %", "Gold share, %"), y2x: { ticksuffix: "%", rangemode: "tozero" } });
      }
      $("mkTrRatioBox").hidden = !hasKv;
      if (hasKv) draw("mkTrRatio", [line({ x: xs, y: rg }, L("Brüt rezerv / kalan vadeye göre KVDB", "Gross reserves / ST debt by remaining maturity"), css("--accent"), { mode: "lines" }),
        Object.assign(line({ x: xs, y: re }, L("Swap hariç net rezerv / kalan vadeye göre KVDB", "Net reserves ex swaps / ST debt by remaining maturity"), css("--loss"), { mode: "lines" }), { line: { color: css("--loss"), width: 2, dash: "dot" } })],
        L("Kat", "Ratio (×)"), { shapes: [{ type: "line", xref: "paper", x0: 0, x1: 1, yref: "y", y0: 1, y1: 1, line: { color: css("--loss"), width: 1, dash: "dash" } }] });
    }
    // 2) cari denge ve finansmanı (% GSYH): çubuklar net girişler, çizgi cari açık
    const fin = [["fdi", L("Doğrudan yatırım", "FDI"), "#1b9e4b"], ["pf", L("Portföy", "Portfolio"), "#2474b0"], ["oi", L("Diğer yatırım (kredi, mevduat)", "Other investment (loans, deposits)"), "#ef8a00"],
      ["resUse", L("Rezerv kullanımı", "Reserve use"), "#d62728"], ["eo", L("Net hata ve noksan", "Errors and omissions"), "#9aa3ad"]];
    // birim: % GSYH (varsayılan) ya da değer, milyar USD (grafiğin sol üstündeki seçim; veri anahtarlarının sonunda "U")
    const usd = S.mkCaUnit === "usd", U = usd ? "U" : "", uTxt = usd ? L(" mlr $", " bn $") : L(" % GSYH", " % of GDP");
    setSeg("mkCaUnit", usd ? "usd" : "pct");
    const q12 = Object.keys(QQ(c, "ca12")).length > 0, use12 = S.mkFreq !== "ann" && q12;
    setSeg("mkFreq", use12 ? "q" : "ann");
    const lineU = (s, name) => line(s, name, css("--ink"), { mode: use12 ? "lines" : "lines+markers", line: { color: css("--ink"), width: 2 }, hovertemplate: `${name}: %{y:,.2f}${uTxt}<extra></extra>` });
    if (use12) {
      const ca12 = clip(qS(c, "ca12" + U));
      draw("mkCa", [...fin.map(([kk, name, col]) => Object.assign(bar(clip(qS(c, (kk === "resUse" ? "res" : kk) + "12" + U)), name, col, uTxt), { width: 80 * 864e5 })),
        lineU({ x: ca12.x, y: ca12.y.map((v) => (v == null ? null : -v)), f: "Q" }, L("Cari açık, son dört çeyrek", "Current-account deficit, latest four quarters"))],
        usd ? L("Son 12 ay, milyar USD (pozitif = net giriş)", "Last 12 months, USD bn (positive = net inflow)") : L("Son 12 ay, % GSYH (pozitif = net giriş)", "Last 12 months, % of GDP (positive = net inflow)"));
    }
    const caLine = (() => { const o = {}; for (const [kk] of fin) { const s = ANN(c, kk + U); for (const y in s) o[y] = (o[y] || 0) + s[y]; } const ys = Object.keys(o).sort().filter((y) => yMid(y) >= A0 && yMid(y) <= B0); return { x: ys.map(yMid), y: ys.map((y) => o[y]), f: "A" }; })();
    if (!use12) draw("mkCa", [...fin.map(([kk, name, col]) => bar(clip(annS(c, kk + U)), name, col, uTxt)),
      lineU(caLine, L("Yıllık cari açık", "Annual current-account deficit"))],
      usd ? L("Milyar USD (pozitif = net giriş)", "USD bn (positive = net inflow)") : L("% GSYH (pozitif = net giriş)", "% of GDP (positive = net inflow)"), { suffix: "" });
    // 3) büyüme ve harcama bileşenlerinin katkısı
    const gc = [["cTot", L("Toplam tüketim (hane + kamu; ayrım yok)", "Total consumption (household + government; no split)"), "#7fb2dc"], ["cCons", L("Hane tüketimi", "Household consumption"), "#2474b0"], ["cGov", L("Kamu tüketimi", "Government consumption"), "#6a3fb5"], ["cInv", L("Yatırım", "Investment"), "#ef8a00"], ["cNx", L("Net ihracat", "Net exports"), "#1b9e4b"]];
    draw("mkGrowth", [...gc.map(([kk, name, col]) => bar(clip(annS(c, kk)), name, col, L(" puan", " pp"))), line(clip(annS(c, "gdpG")), L("Reel GSYH büyümesi", "Real GDP growth"), css("--ink"))],
      L("% / katkı, puan", "% / contribution, pp"));
    // 4) ihracat ve ithalat hacmi
    draw("mkTrade", [line(clip(annS(c, "xVol")), L("İhracat hacmi (sabit fiyatlı mal ve hizmet), yıllık %", "Export volume (constant-price goods and services), % y/y"), "#1b9e4b"),
      line(clip(annS(c, "mVol")), L("İthalat hacmi, yıllık %", "Import volume, % y/y"), "#d62728")], L("Yıllık değişim, %", "Change, % y/y"), { suffix: "%" });
    // 5) maliye
    draw("mkFisc", [bar(clip(annS(c, "pb")), L("Faiz dışı denge", "Primary balance"), "#2474b0", "% GSYH"), line(clip(annS(c, "intr")), L("Faiz gideri", "Interest expense"), "#d62728"),
      Object.assign(line(clip(annS(c, "gdebt")), L("Kamu brüt borcu (sağ eksen)", "Gross public debt (right axis)"), css("--muted")), { yaxis: "y2", line: { color: css("--muted"), width: 1.5, dash: "dot" } })],
      L("% GSYH", "% of GDP"), { y2: L("Borç, % GSYH", "Debt, % of GDP") });
    // 6) kredi ve bankaların dış borcu
    const crR = clip(qS(c, "crReal")), crG = clip(qS(c, "cr")), pcw = clip(annS(c, "pcW"));
    draw("mkCredit", [line(crR, L("Özel sektöre kredi, reel yıllık %", "Private credit, real % y/y"), css("--accent"), { mode: "lines" }),
      Object.assign(line(crG.x.length ? crG : pcw, crG.x.length ? L("Kredi / GSYH (BIS, sağ eksen)", "Credit / GDP (BIS, right axis)") : L("Özel kredi / GSYH (Dünya Bankası, sağ eksen)", "Private credit / GDP (World Bank, right axis)"), css("--muted"), { mode: crG.x.length ? "lines" : "lines+markers" }), { yaxis: "y2", line: { color: css("--muted"), width: 1.5, dash: "dot" } })],
      L("Reel kredi büyümesi, %", "Real credit growth, %"), { y2: L("% GSYH", "% of GDP") });
    const fl = clip(qS(c, "fgnLCflow"));
    draw("mkFgn", [Object.assign(bar(fl, L("Yabancıların tahvil stokundaki değişim (kur etkisi hariç)", "Change in foreign bond holdings net of FX valuation"), "#2474b0", L(" mlr $", " bn $")), { width: 80 * 864e5, yaxis: "y2" }),
      line(clip(qS(c, "fgnLC")), L("Yabancı payı: yerel para cinsi merkezi yönetim tahvili, %", "Foreign share: local-currency central government bonds, %"), "#d62728", { mode: "lines" }),
      Object.assign(line(clip(qS(c, "fgnShare")), L("Yabancı payı: toplam kamu borcu, %", "Foreign share: total government debt, %"), css("--muted"), { mode: "lines" }), { line: { color: css("--muted"), width: 1.5, dash: "dot" } })],
      L("Pay, %", "Share, %"), { y2: L("Milyar USD", "USD billion"), suffix: "%" });
    draw("mkBank", [line(clip(qS(c, "bankExt")), L("Bankalardan sınır ötesi alacaklar (BIS)", "Cross-border claims on banks (BIS)"), "#8c5a2b", { mode: "lines" })], L("Milyar USD", "USD billion"));
    renderEvents(k);
    renderExitTable(k);
    renderResTable(k);
    renderSameMonth(k);
    renderMkTable(k);
  }
  /* Olay takvimi: seçili para biriminin programları */
  function renderEvents(k) {
    const rows = [];
    for (const p of S.P) if (p.cur === k.c) for (const e of p.events || []) rows.push([e, p]);
    rows.sort((a, b) => (a[0].d < b[0].d ? -1 : 1));
    $("mkEvents").innerHTML = rows.length ? `<thead><tr><th class="l">${L("Tarih", "Date")}</th><th class="l">${L("Program", "Program")}</th><th class="l">${L("Olay", "Event")}</th><th class="l">${L("Kaynak", "Source")}</th></tr></thead><tbody>` +
      rows.map(([e, p]) => `<tr><td class="l">${e.d.length === 7 ? fmonth(e.d + "-01") : fdate(e.d)}</td><td class="l">${esc(pLabel(p))}</td><td class="l"><span class="evdot" style="background:${EVT[e.type][2]}"></span><b>${EVT[e.type][isEN() ? 1 : 0]}</b>: ${esc(e[isEN() ? "en" : "tr"])}</td>` +
        `<td class="l"><a href="${esc(e.src.url)}" target="_blank" rel="noopener">${esc(e.src.label)}</a></td></tr>`).join("") + "</tbody>"
      : `<tbody><tr><td class="l dim">${L("Bu para biriminin programı yok.", "No program for this currency.")}</td></tr></tbody>`;
  }
  // ── Yayın gecikmeleri: gözlem dönemi ile yayımlanma tarihi ayrı (2026-12-14) ──
  /* Gözlem döneminin bitişinden sonra, değerin yayımlanmış sayıldığı gün sayısı. Tarihsel yayın tarihleri ve o gün bilinen veri
     sürümleri (vintage) elimizde yok: bunlar seri başına VARSAYIMDIR ve en son revize edilmiş değerler kullanılır.
       inf   TÜFE (aylık)                       20 gün   gelişen ülkelerin çoğu izleyen ayın ilk üç haftasında yayımlar
       res   rezervler (IMF IL, ay sonu)        30 gün   SDDS: bir ay içinde
       reer  REER (BIS/IMF, aylık)              30 gün   BIS izleyen ayın ortasında
       resM  rezerv / 12 aylık ithalat          45 gün   ithalat istatistiği rezervden geç gelir
       gdpQ  çeyreklik reel GSYH                90 gün   SDDS üst sınırı (bir çeyrek)
       bopQ  çeyreklik ödemeler dengesi         90 gün   SDDS üst sınırı
       qeds  çeyreklik dış borç                 90 gün
       bis   BIS kredi ve bankacılık           120 gün
       ann   yıllık veriler (WDI, IMF FM)      180 gün   yıllık milli gelir ve ödemeler dengesi izleyen yılın ilk yarısında
       ib    yabancı yatırımcı tabanı          180 gün   IMF yılda iki kez günceller
       trres TCMB haftalık rezerv                7 gün
     S.lagMul: 0 = gecikme yok (eski davranış), 1 = varsayılan, 2 = iki katı (duyarlılık). */
  const PUB_LAG = { inf: 20, res: 30, reer: 30, resM: 45, gdpQ: 90, bopQ: 90, qeds: 90, bis: 120, ann: 180, ib: 180, trres: 7 };
  S.lagMul = [0, 1, 2].includes(+safeGet("dzc-lagmul")) && safeGet("dzc-lagmul") !== null ? +safeGet("dzc-lagmul") : 1;
  const lagOf = (key) => Math.round(PUB_LAG[key] * S.lagMul);
  const mEnd = (m) => (m + 1 < S.R.n ? dnum(S.mIso[m + 1]) - 1 : dnum(S.mIso[m]) + 30);
  const qEndDay = (q) => { const y = +q.slice(0, 4), n = +q.slice(-1); return n === 4 ? dnum(`${y + 1}-01-01`) - 1 : dnum(`${y}-${String(n * 3 + 1).padStart(2, "0")}-01`) - 1; };
  const fq = (q) => `${q.slice(0, 4)} Q${q.slice(-1)}`;            // çeyrek etiketi: 2024 Q2 (her iki dilde)
  const qOfMonth = (m) => { const s = S.mIso[m]; return `${s.slice(0, 4)}-Q${Math.floor((+s.slice(5, 7) - 1) / 3) + 1}`; };
  /* referans gününde yayımlanmış en son aylık / çeyreklik / yıllık değer */
  function pubM(get, refDay, key, maxBack = 36) {
    const lag = lagOf(key), m0 = S.mOf[Math.max(0, Math.min(refDay, S.ND - 1))];
    if (m0 < 0) return { v: null };
    for (let i = 0; i <= maxBack && m0 - i >= 0; i++) {
      const m = m0 - i;
      if (mEnd(m) + lag > refDay) continue;
      const v = get(m);
      if (v != null && isFinite(v)) return { v, m, lab: fmonth(S.mIso[m]) };
    }
    return { v: null };
  }
  function pubQ(obj, refDay, key) {
    const lag = lagOf(key);
    let best = null;
    for (const q in obj) if (obj[q] != null && qEndDay(q) + lag <= refDay && (!best || q > best)) best = q;
    return best ? { v: obj[best], q: best, lab: fq(best) } : { v: null };
  }
  function pubY(obj, refDay, key) {
    const lag = lagOf(key);
    let best = null;
    for (const y in obj) if (obj[y] != null && dnum(`${+y + 1}-01-01`) - 1 + lag <= refDay && (!best || +y > +best)) best = y;
    return best ? { v: obj[best], y: best, lab: best } : { v: null };
  }
  const resBnAt = (c, m) => { const e = MAC(c); return e && m >= 0 && m < S.R.n ? e.resBn[mIdx(m)] : null; };
  const lastDataMonth = (get) => { for (let m = S.R.n - 1; m >= 0; m--) { const v = get(m); if (v != null && isFinite(v)) return m; } return -1; };
  const cell2 = (v, lab, cls0 = "", fmt = (x) => nf(x, 1)) => (v == null || !isFinite(v) ? `<td class="dim">${lab || "–"}</td>`
    : `<td class="${cls0}">${fmt(v)}${lab ? `<br><small class="dim">${lab}</small>` : ""}</td>`);
  const NOT_YET = () => `<td class="dim"><small>${L("henüz gözlenmedi", "not yet observed")}</small></td>`;
  const lagTxt = () => (S.lagMul === 0 ? L("Gecikme uygulanmadı. Sonradan açıklanan veriler hesaba girebilir", "No lag applied. Later releases may be included")
    : L(`Yayım gecikmesi (gün) · TÜFE ${lagOf("inf")} · Rezervler ve REER ${lagOf("res")} · Çeyreklik GSYH ve ödemeler dengesi ${lagOf("gdpQ")} · Yıllık veriler ${lagOf("ann")}`,
      `Assumed lags (days) · CPI ${lagOf("inf")} · Reserves and REER ${lagOf("res")} · Quarterly GDP and balance of payments ${lagOf("gdpQ")} · Annual data ${lagOf("ann")}`));

  /* Çıkış sonrası: "önce" = çıkış gününden önce yayımlanmış son değer; +6/+12/+24 = o ayda gerçekleşen değer (dönemi yazılı) */
  function renderExitTable(k) {
    const H = [6, 12, 24];
    let h = `<thead><tr><th class="l" rowspan="2">${L("Program", "Program")}</th><th colspan="4">${L("Yıllık TÜFE enflasyonu, %", "CPI inflation, % y/y")}</th>` +
      `<th colspan="4">${L("Reel GSYH, yıllık %", "Real GDP, % y/y")}</th><th colspan="3">${L("Rezervler, çıkış öncesine göre %", "Reserves, % vs before exit")}</th></tr><tr>` +
      [0, 1].map(() => `<th>${L("Referans", "Baseline")}</th>` + H.map((x) => `<th>+${x} ${L("ay", "mo")}</th>`).join("")).join("") +
      H.map((x) => `<th>+${x} ${L("ay", "mo")}</th>`).join("") + `</tr></thead><tbody>`;
    for (const p of S.P) {
      if (!p.end) continue;
      const c = p.cur, ref = dnum(p.end) - 1, me = S.mOf[dnum(p.end)];
      const lastInf = lastDataMonth((m) => infAt(c, m)), lastRes = lastDataMonth((m) => resBnAt(c, m));
      const i0 = pubM((m) => infAt(c, m), ref, "inf");
      const gq0 = pubQ(QQ(c, "rgdpQ"), ref, "gdpQ"), gy0 = gq0.v == null ? pubY(ANN(c, "gdpG"), ref, "ann") : null;
      const g0 = gq0.v != null ? gq0 : { v: gy0.v, lab: gy0.lab ? `${gy0.lab} (${L("yıllık", "annual")})` : null };
      const r0 = pubM((m) => resBnAt(c, m), ref, "res");
      const gAfter = (m) => {
        const qk = qOfMonth(m), v = QQ(c, "rgdpQ")[qk];
        if (v != null) return [v, fq(qk)];
        const y = S.mIso[m].slice(0, 4), a = ANN(c, "gdpG")[y];
        return [a == null ? null : a, a == null ? null : `${y} (${L("yıllık", "annual")})`];
      };
      h += `<tr class="${p.id === k.prog ? "sel" : ""}"><td class="l"><b>${esc(pLabel(p))}</b> <span class="tag ${p.crisis ? "crisis" : "ok"}">${esc(p[isEN() ? "en" : "tr"].outcome)}</span><br><small class="dim">${L("çıkış", "exit")} ${fdate(p.end)}</small></td>` +
        cell2(i0.v, i0.lab, i0.v > 50 ? "neg" : "") + H.map((x) => { const m = me + x; return m > lastInf ? NOT_YET() : cell2(infAt(c, m), fmonth(S.mIso[m]), infAt(c, m) > 50 ? "neg" : ""); }).join("") +
        cell2(g0.v, g0.lab, cls(g0.v)) + H.map((x) => { const m = me + x; if (m >= S.R.n) return NOT_YET(); const [v, lab] = gAfter(m); return cell2(v, lab, cls(v)); }).join("") +
        H.map((x) => { const m = me + x; if (m > lastRes) return NOT_YET(); const r = resBnAt(c, m), ch = r0.v && r != null ? r / r0.v - 1 : null; return cell2(ch, ch == null ? null : `${fmonth(S.mIso[m])} / ${r0.lab}`, cls(ch), (x0) => pct(x0, 0)); }).join("") + "</tr>";
    }
    $("mkExit").innerHTML = h + "</tbody>";
    $("mkExitLag").textContent = L(`Referans, çıkış öncesinde mevcut olduğu varsayılan son veridir. Diğer sütunlar çıkıştan 6, 12 ve 24 ay sonrasını gösterir. ${lagTxt()}.`,
      `The baseline is the latest observation assumed available before exit. Other columns show outcomes 6, 12 and 24 months later. ${lagTxt()}.`);
  }

  /* Rezervler program boyunca: başta ve çıkıştan hemen önce YAYIMLANMIŞ son değer; zirve, ikisi arasındaki en yüksek ay sonu */
  function renderResTable(k) {
    const sm = (s) => (s ? `<br><small class="dim">${s}</small>` : ""), n1 = (v, d = 1) => (v == null || !isFinite(v) ? "–" : nf(v, d));
    const H = [L("Program", "Program"), L("Rezervler (milyar USD): başlangıç → zirve → çıkış öncesi", "Reserves (USD bn): start → peak → before exit"), L("Zirveden çıkışa", "Peak to exit"), L("Çıkıştan önceki 12 ay", "12 months before exit"),
      L("İthalat karşılama süresi (ay)", "Import cover (months)"), L("Rezerv / kısa vadeli dış borç", "Reserves / short-term external debt"), L("Rezerv / yabancı bankaların 1 yıla kadar vadeli alacakları", "Reserves / foreign banks’ claims due within 1 year"),
      L("Rezerv / geniş para (%)", "Reserves / broad money (%)"), L("Rezerv / GSYH (%)", "Reserves / GDP (%)"), L("Altının payı (%)", "Gold share (%)")];
    let h = `<thead><tr>${H.map((x, i) => `<th class="${i ? "" : "l"}">${x}</th>`).join("")}</tr></thead><tbody>`;
    const pair2 = (a, b, d, low) => a.v == null && b.v == null ? `<td class="dim">–</td>` : `<td>${n1(a.v, d)} → <b class="${low != null && b.v != null && b.v < low ? "neg" : ""}">${n1(b.v, d)}</b>${sm(a.v == null && b.v == null ? "" : `${a.lab || "–"} → ${b.lab || "–"}`)}</td>`;
    for (const p of S.P) {
      const c = p.cur, s0 = dnum(p.start), e0 = p.end ? dnum(p.end) - 1 : S.lastDay, A = (key) => [pubY(ANN(c, key), s0, "ann"), pubY(ANN(c, key), e0, "ann")];
      const get = (m) => resBnAt(c, m), r0 = pubM(get, s0, "res"), r1 = pubM(get, e0, "res");
      let pk = null;
      if (r0.v != null && r1.v != null) for (let m = r0.m; m <= r1.m; m++) { const v = get(m); if (v != null && (!pk || v > pk.v)) pk = { v, m }; }
      const dd = pk ? r1.v / pk.v - 1 : null, b12 = r1.v != null ? get(r1.m - 12) : null, c12 = b12 ? r1.v / b12 - 1 : null;
      const mv = (v, lab) => `<td class="${v == null ? "dim" : v < 0 ? "neg" : cls(v)}">${v == null ? "–" : pct(v, 0)}${v == null ? "" : sm(lab)}</td>`;
      const gm = (m) => resMAt(c, m);
      h += `<tr class="${p.id === k.prog ? "sel" : ""}"><td class="l"><b>${esc(pLabel(p))}</b> <span class="tag ${p.crisis ? "crisis" : p.end ? "ok" : "on"}">${esc(p[isEN() ? "en" : "tr"].outcome)}</span>${p.end ? "" : `<br><small class="dim">${L("çıkış yerine son gözlem", "latest observation instead of exit")}</small>`}</td>` +
        `<td>${n1(r0.v)} → ${pk ? n1(pk.v) : "–"} → <b>${n1(r1.v)}</b>${sm(`${r0.lab || "–"} → ${pk ? fmonth(S.mIso[pk.m]) : "–"} → ${r1.lab || "–"}`)}</td>` +
        mv(dd, pk ? `${fmonth(S.mIso[pk.m])} → ${r1.lab}` : "") + mv(c12, b12 ? `${fmonth(S.mIso[r1.m - 12])} → ${r1.lab}` : "") +
        pair2(pubM(gm, s0, "resM"), pubM(gm, e0, "resM"), 1, 3) + pair2(...A("resStd"), 2, 1) +
        pair2(pubQ(QQ(c, "resBis"), s0, "bis"), pubQ(QQ(c, "resBis"), e0, "bis"), 2, 1) +
        pair2(...A("resM2"), 0) + pair2(...A("resGdp"), 1) + pair2(...A("goldSh"), 0) + "</tr>";
    }
    $("mkResT").innerHTML = h + "</tbody>";
    $("mkResLag").textContent = L(`Başlangıç ve çıkış öncesi değerler, o tarihte mevcut olduğu varsayılan son verilerdir. ${lagTxt()} · BIS ${lagOf("bis")}. Kırmızı değerlerde ithalat karşılama süresi 3 aydan kısa veya borç oranı 1’in altındadır.`,
      `Start and pre-exit values are the latest observations assumed available on that date. ${lagTxt()} · BIS ${lagOf("bis")}. Red marks import cover below 3 months or a debt ratio below 1.`);
  }

  /* Bugünkü Türkiye, tarihsel programların aynı ayında: program başlangıcından bu yana aynı sayıda ay */
  function renderSameMonth(k) {
    const cur = S.P.find((p) => !p.end && p.cur === "TRY") || S.P.find((p) => !p.end);
    if (!cur) return;
    const ms0 = S.mOf[dnum(cur.start)], mLast = lastDataMonth((m) => infAt(cur.cur, m)), N = S.mOf[Math.min(S.lastDay, S.ND - 1)] - ms0;
    const cc = CDI_ON ? cdiCfg() : null;
    let h = `<thead><tr><th class="l">${L("Program", "Program")}</th><th class="l">${L("Durum", "Status")}</th><th>${L("Enflasyon, %", "Inflation, %")}</th>` +
      `<th>${L("Enflasyon değişimi, puan", "Inflation change, pp")}</th><th>${L("Reel değerlenme, %", "Real appreciation, %")}</th><th>${L("Rezerv değişimi, %", "Reserve change, %")}</th>` +
      `<th>${L("Cari denge, % GSYH", "Current account, % of GDP")}</th><th>${L("Kümülatif getiri, %", "Cumulative return, %")}</th>${CDI_ON ? "<th>CDI</th>" : ""}</tr></thead><tbody>`;
    for (const p of S.P) {
      const c = p.cur, ms = S.mOf[dnum(p.start)], mt = ms + N;
      if (ms < 0) continue;
      const me = p.end ? S.mOf[dnum(p.end)] : null, beyond = mt >= S.R.n;
      const ref = beyond ? S.lastDay : Math.min(mEnd(mt), S.lastDay);
      const st = beyond ? `<span class="dim">${L("bu aya henüz gelmedi", "not reached yet")}</span>` : me != null && mt >= me
        ? `<span class="tag crisis">${L(`çıkıştan ${mt - me} ay sonra`, `${mt - me} months after exit`)}</span><br><small class="dim">${L(`program ${me - ms}. ayda bitti`, `ended in month ${me - ms}`)}</small>`
        : `<span class="tag on">${L("program sürüyor", "program running")}</span>`;
      if (beyond) { h += `<tr><td class="l"><b>${esc(pLabel(p))}</b></td><td class="l">${st}</td>${'<td class="dim">–</td>'.repeat(CDI_ON ? 7 : 6)}</tr>`; continue; }
      const i1 = pubM((m) => infAt(c, m), ref, "inf"), i0 = pubM((m) => infAt(c, m), dnum(p.start), "inf");
      const rr1 = pubM((m) => reerAt(c, m), ref, "reer"), rr0 = reerAt(c, ms);
      const rs1 = pubM((m) => resBnAt(c, m), ref, "res"), rs0 = resBnAt(c, ms);
      let ca = pubQ(QQ(c, "ca12"), ref, "bopQ");
      if (ca.v == null) { const y = pubY(MAC(c) ? MAC(c).ca : {}, ref, "ann"); ca = { v: y.v, lab: y.lab ? `${y.lab} (${L("yıllık", "annual")})` : null }; } else ca.lab = `${ca.lab} (${L("son 4 çeyrek", "last 4 quarters")})`;
      const ci = cumIndex(p, k), cpt = ci.find((z) => z.m === N);
      const cm = CDI_ON ? cdiMonthly(c, k, cc, true)[mt] : null;
      h += `<tr class="${p === cur ? "sel" : ""}"><td class="l"><b>${esc(pLabel(p))}</b>${p === cur ? `<br><small class="dim">${L("bugün", "today")}</small>` : ""}</td><td class="l">${st}</td>` +
        cell2(i1.v, i1.lab) + cell2(i1.v != null && i0.v != null ? i1.v - i0.v : null, i0.lab ? `${L("başta", "at start")} ${nf(i0.v, 1)} (${i0.lab})` : null, cls(i0.v != null && i1.v != null ? i0.v - i1.v : null)) +
        cell2(rr1.v != null && rr0 ? (rr1.v / rr0 - 1) * 100 : null, rr1.lab, "", (x) => pct(x / 100, 0)) +
        cell2(rs1.v != null && rs0 ? rs1.v / rs0 - 1 : null, rs1.lab, "", (x) => pct(x, 0)) +
        cell2(ca.v, ca.lab, cls(ca.v)) +
        cell2(cpt ? cpt.x - 1 : null, cpt ? fmonth(iso(cpt.d)) : null, cls(cpt ? cpt.x - 1 : null), (x) => pct(x, 0)) +
        (CDI_ON ? cell2(cm, cm == null ? null : L("o gün bilinen faizle", "with the rate known then"), "", (x) => nf(x, 0)) : "") + "</tr>";
    }
    $("mkSame").innerHTML = h + "</tbody>";
    $("mkSameTitle").textContent = L(`Türkiye ve diğer programlar · ${N}. ay (${fmonth(S.mIso[ms0 + N])})`,
      `Türkiye and other programs · Month ${N} (${fmonth(S.mIso[ms0 + N])})`);
    $("mkSameNote").textContent = L(
      `Her program başlangıcından ${N} ay sonra karşılaştırılır. Reel kur ve rezerv değişimleri başlangıç ayına göredir. ${k.f} fonlamalı işlemler her ay yenilenir. ${lagTxt()}.`,
      `Each program is measured ${N} months after launch. Changes in real exchange rates and reserves use the start month as the base. Trades funded in ${k.f} roll monthly. ${lagTxt()}.`);
  }
  /* Programlar: giriş, program ortalaması ve çıkış (yıllık; kredi ve banka dış borcu çeyreklik) */
  function renderMkTable(k) {
    const yr = (d) => +String(d).slice(0, 4), f1 = (v, d = 1) => (v == null || !isFinite(v) ? "–" : nf(v, d));
    const avg = (o, a, b) => { const v = []; for (let y = a; y <= b; y++) if (o[y] != null) v.push(o[y]); return v.length ? mean(v) : null; };
    const at = (o, y) => (o[y] != null ? o[y] : null);
    const qAt = (o, y) => { for (const q of [`${y}-Q4`, `${y}-Q3`, `${y}-Q2`, `${y}-Q1`]) if (o[q] != null) return o[q]; return null; };
    const qAvg = (o, a, b) => { const v = Object.entries(o).filter(([q]) => +q.slice(0, 4) >= a && +q.slice(0, 4) <= b).map(([, x]) => x); return v.length ? mean(v) : null; };
    const sm = (s) => (s ? `<br><small class="dim">${s}</small>` : "");
    const H = [L("Program", "Program"), L("Enflasyon, % (12 ay): başta → çıkışta → çıkış +12 ay", "Inflation, % (12m): at start → at exit → exit +12 months"), L("GSYH büyümesi: önce / ort. / çıkış yılı / sonra", "GDP growth: before / avg / exit year / after"), L("Cari denge, % GSYH: önce → çıkış yılı", "Current account, % GDP: before → exit year"),
      L("Rezerv / KV dış borç: önce → çıkış yılı", "Reserves / ST debt: before → exit year"), L("Faiz dışı denge, ort.", "Primary balance, avg"), L("Kamu borcu: önce → çıkış yılı", "Public debt: before → exit year"),
      L("Reel kredi büyümesi, ort.", "Real credit growth, avg"), L("Bankalardan sınır ötesi alacaklar, değişim", "Change in cross-border claims on banks")];
    let h = `<thead><tr>${H.map((x, i) => `<th class="${i ? "" : "l"}">${x}</th>`).join("")}</tr></thead><tbody>`;
    for (const p of S.P) {
      const c = p.cur, a = yr(p.start), s0 = dnum(p.start), lastY = yr(S.mIso[S.R.n - 1]) - 1, b = p.end ? yr(p.end) : lastY, g = ANN(c, "gdpG"), caO = {}, rs = ANN(c, "resStd");
      for (const kk of ["fdi", "pf", "oi", "resUse", "eo"]) { const s = ANN(c, kk); for (const y in s) caO[y] = (caO[y] || 0) - s[y]; }
      const ca = Object.keys(caO).length ? caO : (MAC(c) && MAC(c).ca) || {};
      // "önce": program başladığı gün yayımlanmış son yıllık değer (eskiden başlangıçtan önceki takvim yılı, yayımlanmış olsun olmasın)
      const g0 = pubY(g, s0, "ann"), ca0 = pubY(ca, s0, "ann"), rs0 = pubY(rs, s0, "ann"), d0 = pubY(ANN(c, "gdebt"), s0, "ann");
      const be = QQ(c, "bankExt"), b0 = pubQ(be, s0, "bis"), b1 = qAt(be, b);
      // enflasyon: başta ve çıkışta o gün yayımlanmış son değer; çıkıştan 12 ay sonra gerçekleşen (süren programda son yayımlanan)
      const eDay = p.end ? dnum(p.end) - 1 : S.lastDay, iS = pubM((m) => infAt(c, m), s0, "inf"), iE = pubM((m) => infAt(c, m), eDay, "inf");
      const m12 = p.end ? S.mOf[dnum(p.end)] + 12 : null, lastInfM = lastDataMonth((m) => infAt(c, m));
      const i12 = !p.end ? null : m12 > lastInfM ? "nyo" : infAt(c, m12);
      const fI = (v) => (v == null || !isFinite(v) ? "–" : nf(v, Math.abs(v) >= 100 ? 0 : 1));
      const infCell = `<td>${fI(iS.v)} → <b class="${iE.v > 50 ? "neg" : ""}">${fI(iE.v)}</b> → ${!p.end ? "–" : i12 === "nyo" ? `<small class="dim">${L("henüz gözlenmedi", "not yet observed")}</small>` : `<b class="${i12 > 50 ? "neg" : ""}">${fI(i12)}</b>`}${sm(`${iS.lab || "–"} → ${iE.lab || "–"}${p.end && i12 !== "nyo" && m12 < S.R.n ? ` → ${fmonth(S.mIso[m12])}` : !p.end ? ` (${L("sürüyor", "ongoing")})` : ""}`)}</td>`;
      const after = p.end ? (b + 1 > lastY ? `<small class="dim">${L("henüz gözlenmedi", "not yet observed")}</small>` : `<b class="${cls(at(g, b + 1))}">${f1(at(g, b + 1))}</b>`) : "–";
      h += `<tr class="${p.id === k.prog ? "sel" : ""}"><td class="l"><b>${esc(pLabel(p))}</b> <span class="tag ${p.crisis ? "crisis" : p.end ? "ok" : "on"}">${esc(p[isEN() ? "en" : "tr"].outcome)}</span>${p.end ? "" : `<br><small class="dim">${L(`çıkış yerine son tam yıl (${b})`, `last full year (${b}) instead of exit`)}</small>`}</td>` +
        infCell +
        `<td>${f1(g0.v)} / ${f1(avg(g, a, b))} / <b class="${cls(at(g, b))}">${f1(at(g, b))}</b> / ${after}${sm(`${g0.lab || "–"} / ${a}–${b} / ${b} / ${b + 1}`)}</td>` +
        `<td>${f1(ca0.v)} → <b class="${cls(at(ca, b))}">${f1(at(ca, b))}</b>${sm(`${ca0.lab || "–"} → ${b}`)}</td><td>${f1(rs0.v, 2)} → <b>${f1(at(rs, b), 2)}</b>${sm(`${rs0.lab || "–"} → ${b}`)}</td>` +
        `<td class="${cls(avg(ANN(c, "pb"), a, b))}">${f1(avg(ANN(c, "pb"), a, b))}${sm(`${a}–${b}`)}</td><td>${f1(d0.v, 0)} → ${f1(at(ANN(c, "gdebt"), b), 0)}${sm(`${d0.lab || "–"} → ${b}`)}</td>` +
        `<td class="${cls(qAvg(QQ(c, "crReal"), a, b))}">${f1(qAvg(QQ(c, "crReal"), a, b))}${sm(`${a}–${b}`)}</td><td>${b0.v != null && b1 != null ? pct(b1 / b0.v - 1, 0) : "–"}${b1 != null ? sm(`${b0.lab || "–"} → ${b} · ${nf(b1, 1)} ${L("mlr $", "bn $")}`) : ""}</td></tr>`;
    }
    $("mkTable").innerHTML = h + "</tbody>";
    $("mkTableLag").textContent = L(`“Önce” sütunu, başlangıçta mevcut olduğu varsayılan son yıllık veriyi gösterir. ${lagTxt()}.`,
      `“Before” shows the latest annual observation assumed available at launch. ${lagTxt()}.`);
  }

  // ── Pivot: herhangi bir göstergeyi herhangi bir para birimi için aynı grafikte ──
  /* Her satır: gösterge × para birimi × eksen (sol/sağ) × dönüşüm (değer / başlangıç = 100).
     Fonlama dövizi, marj, vade, faiz varsayımları ve CDI ayarları üstteki ve CDI sekmesindeki seçimlerden gelir. */
  const PV_KEY = "dzc-pivot";
  const PV_METRICS = [
    // key, tr, en, birim, kapsam ("t" hedef, "a" hedef + fonlama), seviye mi (100'e endekslenebilir)
    ["carry", "Carry getirisi (n gün, açılışa göre)", "Carry return (n days, by opening date)", "%", "t", false],
    ["cum", "Kümülatif carry endeksi (aylık yenilenen)", "Cumulative carry index (rolled monthly)", "idx", "t", true],
    ["rate", "Faiz (para piyasası)", "Interest rate (money market)", "%", "a", false],
    ["inf", "Enflasyon (12 aylık TÜFE)", "Inflation (12-month CPI)", "%", "a", false],
    ["real", "Geçmiş 12 aylık TÜFE’ye göre reel faiz", "Real rate using trailing 12-month inflation", "%", "a", false],
    ["fx", "Kur (fonlama dövizi başına)", "Exchange rate (per funding unit)", "lvl", "t", true],
    ["fx12", "Kur değişimi (12 ay, + = değer kaybı)", "FX change (12 months, + = depreciation)", "%", "t", false],
    ["vol", "Kur oynaklığı (yıllık)", "FX volatility (annualised)", "%", "t", false],
    ["cvr", "Faiz farkı / kur oynaklığı (CVR)", "Carry-to-volatility ratio (CVR)", "x", "t", false],
    ["diff", "Faiz farkı (yıllık)", "Interest differential (annual)", "pp", "t", false],
    ["be", "Başa baş kur değişimi (vade boyunca)", "Break-even FX change (over the holding period)", "%", "t", false],
    // diğer EM'lere göre: sepet üstteki para birimi seçimidir, para biriminin kendisi hariç
    ["premMed", "Emsallere göre faiz farkı (medyan)", "Interest rate spread over peers (median)", "pp", "t", false],
    ["cvr12", "CVR değişimi (12 ay, log × 100)", "CVR change (12 months, log × 100)", "log", "t", false],
    ["cvrD", "CVR değişimine faiz farkının katkısı (12 ay)", "CVR change from the interest differential (12 months)", "log", "t", false],
    ["cvrV", "CVR değişimine kur oynaklığının katkısı (12 ay)", "CVR change from FX volatility (12 months)", "log", "t", false],
    ["prem", "Emsallere göre faiz farkı (ortalama)", "Interest rate spread over peers (mean)", "pp", "t", false],
    ["rank", "Faiz sıralaması (daha düşük faizli emsallerin payı)", "Interest rate rank (share of peers with lower rates)", "%", "t", false],
    ["realPrem", "Emsallere göre reel faiz farkı (medyan)", "Real rate spread over peers (median)", "pp", "t", false],
    ["infPrem", "Emsallere göre enflasyon farkı (medyan)", "Inflation gap to peers (median)", "pp", "t", false],
    ["cvrRel", "Emsallere göre CVR farkı (medyan)", "CVR gap to peers (median)", "x", "t", false],
    ["retRel", "Emsallere göre carry getirisi farkı (medyan)", "Carry return gap to peers (median)", "pp", "t", false],
    ["fxRel", "Emsallere göre değer kaybı farkı (12 ay, medyan)", "Depreciation gap to peers (12 months, median)", "pp", "t", false],
    ["reerRel", "Emsallere göre REER değişimi farkı (12 ay, medyan)", "REER change gap to peers (12 months, median)", "pp", "t", false],
    ["realDiff", "Reel faiz farkı (fonlama ülkesine göre)", "Real rate differential to the funding country", "pp", "t", false],
    ["infDiff", "Enflasyon farkı (fonlama ülkesine göre)", "Inflation differential to the funding country", "pp", "t", false],
    ["emp3", "Kur piyasası baskısı, EMP (3 aylık ortalama)", "Exchange market pressure, EMP (3-month average)", "σ", "t", false],
    ["emp", "Kur piyasası baskısı, EMP (aylık)", "Exchange market pressure, EMP (monthly)", "σ", "t", false],
    ["emp3v", "EMP, rezervlerde kur etkisi hariç (3 aylık ortalama)", "EMP excluding reserve valuation (3-month average)", "σ", "t", false],
    ["resExImf", "IMF kredileri hariç rezervler (milyar USD, yıllık)", "Reserves net of IMF credit (USD bn, annual)", "lvl", "t", false],
    ["gap5", "REER sapması (5 yıllık ortalama)", "REER gap (5-year average)", "%", "t", false],
    ["gap10", "REER sapması (10 yıllık ortalama)", "REER gap (10-year average)", "%", "t", false],
    ["gapHP", "REER sapması (tek taraflı HP trendi)", "REER gap (one-sided HP trend)", "%", "t", false],
    ["reerPct", "REER’in tarihsel yüzdeliği", "REER historical percentile", "%", "t", false],
    ["comp", "Oynaklık sıkışması (30/252)", "Volatility compression (30/252)", "%", "t", false],
    ...(CDI_ON ? [["cdi", "CDI (CDI sekmesi ayarlarıyla)", "CDI (CDI tab settings)", "0–100", "t", false]] : []),
    ["reer", "Reel efektif döviz kuru (REER)", "Real effective exchange rate (REER)", "lvl", "t", true],
    ["reer12", "REER 12 aylık değişim", "REER 12-month change", "%", "t", false],
    ["res", "İthalat karşılama süresi (ay)", "Reserves (months of imports)", "x", "t", false],
    ["resbn", "Rezervler (milyar USD)", "Reserves (USD bn)", "lvl", "t", true],
    ["resCh12", "Rezerv değişimi (12 ay)", "Change in reserves (12 months)", "%", "t", false],
    ["resBis", "Rezerv / yabancı bankaların 1 yıla kadar vadeli alacakları (çeyreklik)", "Reserves / foreign banks’ claims due within 1 year (quarterly)", "x", "t", false],
    ["resM2", "Rezerv / geniş para (yıllık)", "Reserves / broad money (annual)", "%", "t", false],
    ["resGdp", "Rezerv / GSYH (yıllık)", "Reserves / GDP (annual)", "%", "t", false],
    ["resTot", "Altın dâhil rezervler (milyar USD, yıllık)", "Reserves including gold (USD bn, annual)", "lvl", "t", true],
    ["goldSh", "Altının rezervlerdeki payı (yıllık)", "Gold share of reserves (annual)", "%", "t", false],
    ["ca", "Cari denge (% GSYH)", "Current account (% of GDP)", "%", "t", false],
    ["resStd", "Rezerv / kısa vadeli dış borç (yıllık)", "Reserves / short-term external debt (annual)", "x", "t", false],
    ["fdi", "Doğrudan yatırım net girişi (% GSYH, yıllık)", "Net FDI inflow (% of GDP, annual)", "%", "t", false],
    ["pf", "Portföy net girişi (% GSYH, yıllık)", "Net portfolio inflow (% of GDP, annual)", "%", "t", false],
    ["oi", "Diğer yatırım net girişi (% GSYH, yıllık)", "Net other-investment inflow (% of GDP, annual)", "%", "t", false],
    ["resUse", "Rezerv kullanımı (% GSYH, yıllık)", "Reserve use (% of GDP, annual)", "%", "t", false],
    ["gdpG", "Reel GSYH büyümesi (yıllık)", "Real GDP growth (annual)", "%", "t", false],
    ["xVol", "İhracat hacmi, yıllık değişim", "Export volume, annual change", "%", "t", false],
    ["mVol", "İthalat hacmi, yıllık değişim", "Import volume, annual change", "%", "t", false],
    ["pb", "Faiz dışı denge (% GSYH, yıllık)", "Primary balance (% of GDP, annual)", "%", "t", false],
    ["intr", "Faiz gideri (% GSYH, yıllık)", "Interest expense (% of GDP, annual)", "%", "t", false],
    ["gdebt", "Kamu brüt borcu (% GSYH, yıllık)", "Gross public debt (% of GDP, annual)", "%", "t", false],
    ["crReal", "Özel sektöre kredi, reel yıllık (çeyreklik)", "Private credit, real y/y (quarterly)", "%", "t", false],
    ["cr", "Özel sektöre kredi / GSYH (çeyreklik)", "Private credit / GDP (quarterly)", "%", "t", false],
    ["bankExt", "Bankaların yurt dışı banka borcu (milyar USD, çeyreklik)", "Banks' debt to foreign banks (USD bn, quarterly)", "lvl", "t", true],
    ["ca12", "Cari denge, son 12 ay (% GSYH, çeyreklik)", "Current account, last 12 months (% of GDP, quarterly)", "%", "t", false],
    ["resStdQ", "Rezerv / kısa vadeli dış borç (çeyreklik, QEDS)", "Reserves / short-term external debt (quarterly, QEDS)", "x", "t", false],
    ["resDue", "Rezerv / 12 ayda vadesi gelen anapara (QEDS)", "Reserves / principal due within 12 months (QEDS)", "x", "t", false],
    ["fgnLC", "Yabancı payı: yerel para cinsi devlet tahvili (%)", "Foreign share: local-currency government bonds (%)", "%", "t", false],
    ["fgnLCusd", "Yabancıların yerel para cinsi devlet tahvili (milyar USD)", "Foreign holdings of local-currency government bonds (USD bn)", "lvl", "t", true],
    ["fgnLCflow", "Yabancıların tahvil net alımı, yaklaşık (milyar USD, çeyreklik)", "Foreign net bond purchases, approx. (USD bn, quarterly)", "lvl", "t", false],
    ["trStRem", "TCMB kısa vadeli dış borç, kalan vadeye göre (milyar USD)", "CBRT short-term external debt, remaining maturity (USD bn)", "lvl", "t", true],
    ["trNet", "TCMB net rezerv, Stand-By (milyar USD)", "CBRT net reserves, Stand-By (USD bn)", "lvl", "t", false],
    ["trExSwap", "TCMB swap hariç net rezerv, tahmin (milyar USD)", "CBRT net reserves ex swaps, estimate (USD bn)", "lvl", "t", false],
  ];
  /* Kategoriler: Programlar'da kategori düğmeleri, Pivot satırlarında liste başlıkları. Gruba yazılmayan gösterge sona "Diğer" olarak düşer. */
  const PV_GROUPS = [
    ["carry", "Carry ve getiri", "Carry and return", ["cum", "carry", "diff", "be", "cvr", "cvr12", "cvrD", "cvrV", "cdi"]],
    ["em", "Emsal EM’lere göre", "Versus EM peers", ["premMed", "prem", "rank", "realPrem", "infPrem", "cvrRel", "retRel", "fxRel", "reerRel"]],
    ["rate", "Faiz ve enflasyon", "Rates and inflation", ["rate", "real", "realDiff", "inf", "infDiff"]],
    ["fx", "Kur ve REER", "FX and REER", ["fx", "fx12", "vol", "comp", "reer", "reer12", "gap5", "gap10", "gapHP", "reerPct"]],
    ["emp", "Kur piyasası baskısı", "Exchange market pressure", ["emp3", "emp", "emp3v"]],
    ["res", "Rezerv", "Reserves", ["resbn", "resCh12", "resExImf", "res", "resStd", "resBis", "resStdQ", "resDue", "resM2", "resGdp", "resTot", "goldSh"]],
    ["ext", "Dış denge", "External balance", ["ca", "ca12", "fdi", "pf", "oi", "resUse", "xVol", "mVol"]],
    ["gdp", "Büyüme ve maliye", "Growth and fiscal", ["gdpG", "pb", "intr", "gdebt"]],
    ["cred", "Kredi ve yabancı yatırımcı", "Credit and foreign investors", ["crReal", "cr", "bankExt", "fgnLC", "fgnLCusd", "fgnLCflow"]],
    ["tr", "Türkiye (TCMB)", "Türkiye (CBRT)", ["trNet", "trExSwap", "trStRem"]],
  ];
  {
    const seen = new Set(PV_GROUPS.flatMap((g) => g[3])), rest = PV_METRICS.map((m) => m[0]).filter((x) => !seen.has(x));
    if (rest.length) PV_GROUPS.push(["oth", "Diğer", "Other", rest]);
    for (const g of PV_GROUPS) g[3] = g[3].filter((x) => PV_METRICS.some((m) => m[0] === x));
  }
  const pvGroupOf = (key) => PV_GROUPS.find((g) => g[3].includes(key)) || PV_GROUPS[0];
  const pvOpt = (key, sel) => { const m = pvMeta(key); return `<option value="${key}"${key === sel ? " selected" : ""}>${esc(isEN() ? m[2] : m[1])}</option>`; };
  const pvOptions = (sel) => PV_GROUPS.map((g) => `<optgroup label="${esc(isEN() ? g[2] : g[1])}">${g[3].map((x) => pvOpt(x, sel)).join("")}</optgroup>`).join("");

  /* ── Kur piyasası baskısı (EMP) ──
     EMP_t = Δln S_t / σ(Δln S) − Δln R_t / σ(Δln R);  S: ay sonu USD kuru (yukarı = değer kaybı), R: altın hariç rezerv.
     σ: içinde bulunulan ay hariç önceki 36 ay (en az 24), geleceğe bakmaz. Alt sınırlar bölmenin patlamasını önler: kurda aylık
     PEG/√12 (yıllık %0,5; CVR'nin sabit kur eşiği), rezervde aylık %0,5.
     adj: rezerv değişiminden varsayılan bileşimin (USD 65, EUR/DEM 25, JPY 5, GBP 5) kur değerlemesi düşülür. */
  const EMP_W = 36, EMP_MIN = 24, EMP_FS = PEG / Math.sqrt(12), EMP_FR = 0.005, EMP_MIX = { EUR: 0.25, JPY: 0.05, GBP: 0.05 };
  const dLogM = (get) => { const o = new Array(S.R.n).fill(null); for (let m = 1; m < S.R.n; m++) { const a = get(m), b = get(m - 1); if (a > 0 && b > 0) o[m] = Math.log(a / b); } return o; };
  function usdM(c) {
    const key = `usdm|${c}`;
    if (S.cache[key]) return S.cache[key];
    const P = pair(c, "USD", "m"), o = new Array(S.R.n).fill(null);
    for (let i = 0; i < P.n; i++) { const m = S.mOf[P.d[i]]; if (m >= 0) o[m] = P.s[i]; }
    return (S.cache[key] = o);
  }
  /* o ay rezervin yalnız döviz kurları yüzünden değişmesi (log): USD'ye karşı değer kazanan paralar rezervi büyütür */
  function resVal() {
    if (S.cache.resval) return S.cache.resval;
    const o = new Array(S.R.n).fill(0);
    for (const x in EMP_MIX) { const u = usdM(x), d = dLogM((m) => u[m]); for (let m = 0; m < o.length; m++) o[m] = o[m] == null || d[m] == null ? null : o[m] - EMP_MIX[x] * d[m]; }
    return (S.cache.resval = o);
  }
  function trailSd(d) {
    return d.map((_, m) => {
      const v = [];
      for (let i = Math.max(0, m - EMP_W); i < m; i++) if (d[i] != null) v.push(d[i]);
      if (v.length < EMP_MIN) return null;
      const u = mean(v); return Math.sqrt(v.reduce((s, x) => s + (x - u) ** 2, 0) / (v.length - 1));
    });
  }
  function empOf(c, adj) {
    const key = `emp|${c}|${adj ? 1 : 0}`;
    if (S.cache[key]) return S.cache[key];
    const u = usdM(c), dS = dLogM((m) => u[m]), r0 = dLogM((m) => resBnAt(c, m)), val = adj ? resVal() : null;
    const dR = adj ? r0.map((v, m) => (v == null || val[m] == null ? null : v - val[m])) : r0, sS = trailSd(dS), sR = trailSd(dR);
    const fx = dS.map((v, m) => (v == null || sS[m] == null ? null : v / Math.max(sS[m], EMP_FS))), rs = dR.map((v, m) => (v == null || sR[m] == null ? null : -v / Math.max(sR[m], EMP_FR)));
    const emp = fx.map((v, m) => (v == null || rs[m] == null ? null : v + rs[m]));
    const avg3 = (a) => a.map((v, m) => (m < 2 || v == null || a[m - 1] == null || a[m - 2] == null ? null : (v + a[m - 1] + a[m - 2]) / 3));
    return (S.cache[key] = { emp, fx, rs, emp3: avg3(emp), fx3: avg3(fx), rs3: avg3(rs), dS, dR });
  }

  /* ── REER açığı: REER / trend − 1. Trend yalnız o aya kadarki veriyi kullanır (geleceğe bakmaz) ──
     gap5, gap10: içinde bulunulan ay dahil son 60 / 120 ayın geometrik ortalaması (pencere tam değilse boş)
     gapHP: tek taraflı HP = her ay için o aya kadarki örneklemin HP trendinin son noktası. Kalman filtresiyle: durum (τ_t, τ_{t−1}),
            τ_{t+1} = 2τ_t − τ_{t−1} + η, y = τ + ε, var(ε)/var(η) = λ; ilk iki gözlem trendi belirler (yayık başlangıç). */
  const HP_L = 129600;
  function reerTrend(c, kind) {
    const key = `rtr|${c}|${kind}`;
    if (S.cache[key]) return S.cache[key];
    const N = S.R.n, y = new Array(N), out = new Array(N).fill(null);
    for (let m = 0; m < N; m++) { const v = reerAt(c, m); y[m] = v > 0 ? Math.log(v) : null; }
    if (kind === "gapHP") {
      let n = 0, a = 0, b = 0, p11 = 0, p12 = 0, p22 = 0, prev = null;
      for (let m = 0; m < N; m++) {
        if (y[m] == null) { n = 0; prev = null; continue; }        // boşlukta baştan
        n++;
        if (n === 1) { prev = y[m]; continue; }
        if (n === 2) { a = y[m]; b = prev; p11 = HP_L; p12 = 0; p22 = HP_L; continue; }
        const a1 = 2 * a - b, q11 = 4 * p11 - 4 * p12 + p22 + 1, q12 = 2 * p11 - p12, q22 = p11, F = q11 + HP_L, e = y[m] - a1;
        const k1 = q11 / F, k2 = q12 / F;
        b = a + k2 * e; a = a1 + k1 * e;
        p11 = q11 - k1 * q11; p12 = q12 - k1 * q12; p22 = q22 - k2 * q12;
        if (n >= 60) out[m] = Math.exp(a);
      }
    } else {
      const W = kind === "gap10" ? 120 : 60;
      for (let m = 0, s = 0, n = 0; m < N; m++) {
        if (y[m] == null) { s = 0; n = 0; continue; }
        s += y[m]; n++;
        if (n > W) { s -= y[m - W]; n = W; }
        if (n === W) out[m] = Math.exp(s / W);
      }
    }
    return (S.cache[key] = out);
  }
  const reerGap = (c, kind) => reerTrend(c, kind).map((tr, m) => (tr == null ? null : (reerAt(c, m) / tr - 1) * 100));
  function reerPctl(c) {
    const key = `rpc|${c}`;
    if (S.cache[key]) return S.cache[key];
    const past = [], out = new Array(S.R.n).fill(null);
    for (let m = 0; m < S.R.n; m++) {
      const v = reerAt(c, m);
      if (v == null) continue;
      if (past.length >= 60) out[m] = (100 * past.filter((x) => x < v).length) / past.length;
      past.push(v);
    }
    return (S.cache[key] = out);
  }

  /* ── Diğer EM'lerle karşılaştırma: her para birimi için aylık dizi; fark = kendi değeri − diğerlerinin medyanı (en az iki diğer üye) ── */
  const diffM = (c, m, k) => {                         // yıllık faiz farkı, ortak esas (sürekli bileşik ACT/365), marj dahil, yüzde puan
    const [r, a] = rateM(c, m, k.proxy), [rf, b] = rateM(k.f, m, k.proxy);
    return r == null || rf == null ? null : ccRate(c, r, convFor(c, a, k.conv, m)) - ccRate(k.f, rf + k.bps / 100, convFor(k.f, b, k.conv, m));
  };
  function emMonthly(what, c, k) {
    const key = `emm|${what}|${c}|${k.f}|${k.bps}|${k.conv}|${k.proxy}|${k.freq}|${k.win}|${k.n}`;
    if (S.cache[key]) return S.cache[key];
    const out = new Array(S.R.n).fill(null), kk = Object.assign({}, k, { c }), put = (m, v) => { if (m >= 0 && m < out.length && v != null && isFinite(v)) out[m] = v; };
    if (what === "diff") for (let m = 0; m < out.length; m++) put(m, diffM(c, m, k));
    else if (what === "real") for (let m = 0; m < out.length; m++) put(m, realRate(rateM(c, m, k.proxy)[0], infAt(c, m)));
    else if (what === "inf") for (let m = 0; m < out.length; m++) put(m, infAt(c, m));
    else if (what === "reer12") for (let m = 0; m < out.length; m++) put(m, reer12(c, m));
    else if (what === "cvr") { if (pair(c, k.f, k.freq).n || pair(c, k.f, "m").n) for (const p of cvrM(Object.assign(kk, { freq: pair(c, k.f, k.freq).n ? k.freq : "m" }))) put(p.m, p.y); }
    else if (what === "fx12") { const P = pair(c, k.f, "m"); for (let i = 12; i < P.n; i++) if (P.d[i] - P.d[i - 12] < 380) put(S.mOf[P.d[i]], (P.s[i] / P.s[i - 12] - 1) * 100); }
    else if (what === "ret") { const P = pair(c, k.f, "m"); if (P.n) for (const p of positions(Object.assign(kk, { freq: "m" }))) put(S.mOf[P.d[p.i]], (k.ann ? p.ann : p.r) * 100); }
    return (S.cache[key] = out);
  }
  function emRel(what, c, k, rank) {
    const own = emMonthly(what, c, k), oth = basketOf(c).filter((x) => x !== c).map((x) => emMonthly(what, x, k));
    return own.map((v, m) => {
      if (v == null) return null;
      const o = oth.map((a) => a[m]).filter((x) => x != null);
      if (o.length < (rank ? 3 : 2)) return null;
      return rank ? (100 * o.filter((x) => x < v).length) / o.length : v - median(o);
    });
  }
  const pvMeta = (key) => PV_METRICS.find((m) => m[0] === key) || PV_METRICS[0];
  /* Serinin birimi (eksen başlığı ve lejant): % ölçeğinde seviye serileri "% değişim", oran serileri "yüzde puan fark" */
  const PV_USD = ["resbn", "resTot", "resExImf", "bankExt", "fgnLCusd", "fgnLCflow", "trStRem", "trNet", "trExSwap"];
  const pvUnit = (m, mode, k) => {
    const u = pvMeta(m)[3], lvl = pvMeta(m)[5];
    if (mode === "pct") return lvl ? L("% değişim", "% change") : u === "%" || u === "pp" ? L("yüzde puan fark", "pp change") : L("fark", "change");
    if (m === "cum") return L("Endeks (başlangıç = 100)", "Index (start = 100)");
    if (m === "reer") return L("Endeks", "Index");
    if (m === "fx") return L(`Kur (${k.f} başına)`, `Rate (per ${k.f})`);
    if (PV_USD.includes(m)) return L("Milyar USD", "USD bn");
    if (m === "res") return L("Ay (ithalat)", "Months of imports");
    if (u === "%") return "%";
    if (u === "pp") return L("Yüzde puan", "Percentage points");
    if (u === "x") return L("Kat", "Ratio (×)");
    if (u === "log") return L("Log değişim × 100", "Log change × 100");
    if (u === "σ") return L("Standart sapma", "Standard deviations");
    return u;
  };
  const PV_DEFAULT = [{ m: "carry", c: "TRY", pn: "1" }, { m: "reer", c: "TRY", pn: "2" }];
  const pvDefaultFor = (c) => [{ m: "carry", c, pn: "1" }, { m: "reer", c, pn: "2" }];   // Pivot seçili ülkeyle açılır
  S.pvCustom = !!safeGet("dzc-pivot");                    // kullanıcı satırları değiştirene kadar varsayılan satırlar seçili ülkeyi izler
  S.pv = ((rows) => rows.filter((r) => CDI_ON || r.m !== "cdi"))((() => { try { const v = JSON.parse(safeGet(PV_KEY) || "null"); return Array.isArray(v) && v.length ? v : PV_DEFAULT.map((r) => ({ ...r })); } catch (_) { return PV_DEFAULT.map((r) => ({ ...r })); } })());
  const pvSave = () => { S.pvCustom = true; safeSet(PV_KEY, JSON.stringify(S.pv)); };
  /* Bir satırın serisi: { x: ISO tarih[], y: sayı[] } (seviye dönüşümü sonra) */
  function pvSeries(row, k, lo, hi) {
    const c = row.c, kk = Object.assign({}, k, { c }), mx = [], my = [];
    const m0 = 0, m1 = S.R.n - 1;
    const monthly = (fn) => { for (let m = m0; m <= m1; m++) { const v = fn(m); mx.push(S.mIso[m]); my.push(v == null || !isFinite(v) ? null : v); } return { x: mx, y: my }; };
    switch (row.m) {
      case "carry": {
        let P = pair(c, k.f, k.freq), rows = positions(kk);
        if (!rows.length && k.freq === "d") { kk.freq = "m"; P = pair(c, k.f, "m"); rows = positions(kk); }
        const x = [], y = [];
        rows.forEach((p, q) => {
          if (q && P.d[p.i] - P.d[rows[q - 1].i] > (kk.freq === "m" ? 62 : 20)) { x.push(P.iso[p.i]); y.push(null); }
          x.push(P.iso[p.i]); y.push((k.ann ? p.ann : p.r) * 100);
        });
        return { x, y };
      }
      case "cum": {                                   // lo'dan (hizalama ya da baz ayı) ilk faiz/kur boşluğuna kadar; lo yoksa son kesintisiz dönem
        const kmm = Object.assign({}, kk, { freq: "m" }), P = pair(c, k.f, "m"), AC = accr(c, 0, kmm), AF = accr(k.f, k.bps, kmm);
        const x = [], y = [];
        const okAt = (q) => growth(AC, P.d[q], P.d[q + 1]) != null && growth(AF, P.d[q], P.d[q + 1]) != null && P.d[q + 1] - P.d[q] <= 40;
        if (lo == null) { let q = P.n - 2; while (q >= 0 && !okAt(q)) q--; while (q > 0 && okAt(q - 1)) q--; lo = q >= 0 ? P.d[q] : 0; }
        let i = Math.max(0, firstAtOrAfter(P, lo)), v = 100, started = false;
        for (; i + 1 < P.n && P.d[i] <= hi; i++) {
          const gc = growth(AC, P.d[i], P.d[i + 1]), gf = growth(AF, P.d[i], P.d[i + 1]);
          const ok = gc != null && gf != null && P.d[i + 1] - P.d[i] <= 40;
          if (!started) { if (!ok) continue; started = true; x.push(P.iso[i]); y.push(100); }
          if (!ok) break;
          v *= 1 + (P.s[i] / P.s[i + 1] * gc - gf);
          if (v <= 0) { x.push(P.iso[i + 1]); y.push(0); break; }
          x.push(P.iso[i + 1]); y.push(v);
        }
        return { x, y };
      }
      case "rate": return monthly((m) => { const [r] = rateM(c, m, k.proxy); return r; });
      case "inf": return monthly((m) => infAt(c, m));
      case "real": return monthly((m) => { const [r] = rateM(c, m, k.proxy); return realRate(r, infAt(c, m)); });
      case "fx": { const P = pair(c, k.f, k.freq).n ? pair(c, k.f, k.freq) : pair(c, k.f, "m"); return { x: P.iso, y: Array.from(P.s) }; }
      case "fx12": { const P = pair(c, k.f, "m"); return { x: P.iso.slice(12), y: Array.from(P.s).slice(12).map((v, i) => (P.d[i + 12] - P.d[i] < 380 ? (v / P.s[i] - 1) * 100 : null)) }; }
      case "vol": { const fr = pair(c, k.f, k.freq).n ? k.freq : "m", P = pair(c, k.f, fr), V = vol(c, k.f, fr, k.win); return { x: P.iso, y: Array.from(V).map((v) => (isNaN(v) ? null : v * 100)) }; }
      case "cvr": { const fr = pair(c, k.f, k.freq).n ? k.freq : "m", P = pair(c, k.f, fr), C = cvrM(Object.assign({}, kk, { freq: fr })); return { x: C.map((p) => P.iso[p.t]), y: C.map((p) => p.y) }; }
      case "diff": return monthly((m) => diffM(c, m, k));
      case "be": return monthly((m) => { const d = diffM(c, m, k); return d == null ? null : Math.expm1((d / 100) * (k.n / 365)) * 100; });
      case "premMed": case "rank": { const a = emRel("diff", c, k, row.m === "rank"); return monthly((m) => a[m]); }
      case "realPrem": case "infPrem": case "cvrRel": case "retRel": case "fxRel": case "reerRel": {
        const a = emRel({ realPrem: "real", infPrem: "inf", cvrRel: "cvr", retRel: "ret", fxRel: "fx12", reerRel: "reer12" }[row.m], c, k); return monthly((m) => a[m]); }
      case "realDiff": return monthly((m) => { const a = realRate(rateM(c, m, k.proxy)[0], infAt(c, m)), b = realRate(rateM(k.f, m, k.proxy)[0], infAt(k.f, m)); return a == null || b == null ? null : a - b; });
      case "infDiff": return monthly((m) => { const a = infAt(c, m), b = infAt(k.f, m); return a == null || b == null ? null : a - b; });
      case "cvr12": case "cvrD": case "cvrV": { const Q = cvrParts(c, k), x = { cvr12: "t", cvrD: "d", cvrV: "v" }[row.m]; return monthly((m) => { const e = decAt(Q, m, 12); return e ? e[x] : null; }); }
      case "emp": case "emp3": case "emp3v": { const E = empOf(c, row.m === "emp3v"), a = row.m === "emp" ? E.emp : E.emp3; return monthly((m) => a[m]); }
      case "gap5": case "gap10": case "gapHP": { const a = reerGap(c, row.m); return monthly((m) => a[m]); }
      case "reerPct": { const a = reerPctl(c); return monthly((m) => a[m]); }
      case "prem": { const E = emPremium(k, basketOf(c))[c]; return monthly((m) => (E[m] ? E[m].p : null)); }
      case "comp": { const V = volComp(c, k.f); return { x: V.P.iso, y: Array.from(V.ratio).map(compPct) }; }
      case "cdi": { const cc = cdiCfg(), X = cdiSeries(c, k, cc, cc.win), y = cdiOf(X, cc.ver); return { x: X.R.P.iso, y: Array.from(y).map((v) => (isNaN(v) ? null : v)) }; }
      case "reer": return monthly((m) => reerAt(c, m));
      case "reer12": return monthly((m) => reer12(c, m));
      case "res": return monthly((m) => resMAt(c, m));
      case "resbn": return monthly((m) => { const e = MAC(c); return e ? e.resBn[mIdx(m)] : null; });
      case "ca": return monthly((m) => caAt(c, m));
      case "resCh12": return monthly((m) => { const a = resBnAt(c, m), b = m >= 12 ? resBnAt(c, m - 12) : null; return a != null && b ? (a / b - 1) * 100 : null; });
      case "resExImf": case "resTot": case "goldSh": case "resGdp": case "resM2": case "resStd": case "fdi": case "pf": case "oi": case "resUse": case "gdpG": case "xVol": case "mVol": case "pb": case "intr": case "gdebt": { const s = annS(c, row.m); return { x: s.x, y: s.y, f: "A" }; }
      case "crReal": case "cr": case "bankExt": case "ca12": case "resStdQ": case "resBis": case "resDue": case "fgnLC": case "fgnLCusd": case "fgnLCflow": { const s = qS(c, row.m); return { x: s.x, y: s.y, f: "Q" }; }
      case "trNet": case "trExSwap": case "trStRem": { if (c !== "TRY" || !S.MAC.trres) return { x: [], y: [] }; const a = S.MAC.trres[{ trNet: "nir", trExSwap: "exSwap", trStRem: "stRem" }[row.m]]; return a ? monthly((m) => a[mIdx(m)]) : { x: [], y: [] }; }
    }
    return { x: [], y: [] };
  }
  const pvProg = (row) => (row.p ? S.P.find((p) => p.id === row.p) || null : null);   // program karşılaştırması satırı (t = 0 program başı)
  const pvCol = (row, i) => { const p = pvProg(row); return p ? progCol(p, S.P.indexOf(p)) : PCOL[i % PCOL.length]; };   // program satırı: kümülatif carry grafiğiyle aynı renk
  const pvName = (row, k) => {
    const pp = pvProg(row);
    if (pp) return `${pLabel(pp)} · ${isEN() ? pvMeta(row.m)[2] : pvMeta(row.m)[1]}`;
    const mt = pvMeta(row.m), fund = ["carry", "cum", "fx", "fx12", "vol", "cvr", "comp", "cdi", "diff", "be", "realDiff", "infDiff", "cvrRel", "retRel", "fxRel", "cvr12", "cvrD", "cvrV"].includes(row.m) ? ` / ${k.f}` : "";
    return `${row.c}${fund} · ${isEN() ? mt[2] : mt[1]}`;
  };
  /* Kaydırma: her satırın isteğe bağlı hizalama ayı (r.an, "YYYY-MM"). İlk hizalı satır referans; diğer hizalı satırlar
     kendi hizalama aylarını referans ayın üstüne getirecek kadar ay kaydırılır. Olay zamanı ekseninde x = hizalama ayından bu yana ay. */
  const ymN = (s) => +s.slice(0, 4) * 12 + (+s.slice(5, 7) - 1);
  const dimOf = (y, m0) => new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate();
  function shiftIso(d, k) {
    if (!k) return d;
    const y0 = +d.slice(0, 4), m0 = +d.slice(5, 7) - 1, day = +d.slice(8, 10) || 1, n = y0 * 12 + m0 + k, y = Math.floor(n / 12), m = n - y * 12;
    const dd = day === dimOf(y0, m0) ? dimOf(y, m) : Math.min(day, dimOf(y, m));   // ay sonu ay sonuna gider
    return `${String(y).padStart(4, "0")}-${String(m + 1).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
  }
  const evMonths = (d, an) => ymN(d) - ymN(an) + ((+d.slice(8, 10) || 1) - 1) / dimOf(+d.slice(0, 4), +d.slice(5, 7) - 1);
  const pvRef = () => (S.pv.find((r) => r.an) || {}).an || null;
  const pvAutoAn = (r, k) => {                           // olay zamanı tek adımda: hizalama ayı girilmemişse program başı
    const own = S.P.filter((p) => p.cur === r.c), sel = S.P.find((p) => p.id === k.prog);
    const p = (sel && sel.cur === r.c ? sel : own[own.length - 1]) || sel;
    return p ? p.start.slice(0, 7) : null;
  };
  S.pvBase = safeGet("dzc-pivot-base") || null;           // % ölçeğinin baz ayı (takvim, YYYY-AA); yoksa serinin ilk değeri
  S.pvBaseEv = null;                                      // olay zamanında baz ayı (ay sayısı); yoksa 0 = hizalama ayı
  const pvShift = (r, ref) => (r.an && ref ? ymN(ref) - ymN(r.an) : 0);
  S.pvMode = safeGet("dzc-pivot-mode") === "ev" ? "ev" : "cal";
  S.pvEv = null;
  const PV_EV_DEF = [-36, 60];
  function renderPivotRows(k) {
    const opt = (list, v, lab) => list.map((x) => `<option value="${x}"${x === v ? " selected" : ""}>${lab ? lab(x) : x}</option>`).join("");
    const ref = pvRef();
    const rowsHtml = S.pv.map((r, i) => {
      const mt = pvMeta(r.m), curs = mt[4] === "a" ? [...TARGETS, ...FUND.filter((f) => !TARGETS.includes(f))] : TARGETS;
      if (!curs.includes(r.c)) r.c = curs[0];
      const sh = pvShift(r, ref), shTxt = !r.an ? "" : r.an === ref && sh === 0 && S.pv.find((q) => q.an) === r ? L("referans", "reference")
        : sh === 0 ? L("kaydırma yok", "no shift") : `${sh > 0 ? "+" : "−"}${Math.abs(sh) >= 12 ? nf(Math.abs(sh) / 12, Math.abs(sh) % 12 ? 1 : 0) + L(" yıl", " yr") : Math.abs(sh) + L(" ay", " mo")}`;
      const progs = S.P.filter((p) => p.cur === r.c), pp = pvProg(r);
      if (pp) return `<div class="pv-row" data-i="${i}"><span class="swatch" style="background:${pvCol(r, i)};width:18px;height:4px"></span>` +
        `<select data-f="m" aria-label="${L("Gösterge", "Metric")}">${pvOptions(r.m)}</select>` +
        `<b>${esc(pLabel(pp))}</b> <span class="pv-al-l">${pp.cur} · t = 0: ${fmonth(pp.start.slice(0, 7) + "-01")}</span>` +
        `<select data-f="pn" aria-label="${L("Panel", "Pane")}">${PV_PANES.map((p) => `<option value="${p}"${paneOf(r) === p ? " selected" : ""}>${p === "1L" ? L("Panel 1 · sol ölçek", "Pane 1 · left scale") : L(`Panel ${p}`, `Pane ${p}`)}</option>`).join("")}</select>` +
        `<button type="button" class="mini" data-f="rm" title="${L("Kaldır", "Remove")}">✕</button></div>`;
      return `<div class="pv-row" data-i="${i}"><span class="swatch" style="background:${PCOL[i % PCOL.length]};width:18px;height:4px"></span>` +
        `<select data-f="m" aria-label="${L("Gösterge", "Metric")}">${pvOptions(r.m)}</select>` +
        `<select data-f="c" aria-label="${L("Para birimi", "Currency")}">${opt(curs, r.c, (x) => `${x} · ${esc(nm(x))}`)}</select>` +
        `<details class="pv-adv" data-i="${i}"${S.pvAdvOpen && S.pvAdvOpen.has(i) ? " open" : ""}><summary>${L("Ayarlar", "Settings")}${r.an || (r.pn && r.pn !== "1") ? ` <span class="pv-sh">${[r.pn && r.pn !== "1" ? (r.pn === "1L" ? L("sol ölçek", "left scale") : L(`panel ${r.pn}`, `pane ${r.pn}`)) : "", r.an ? L(`hizalı ${r.an}`, `aligned ${r.an}`) : ""].filter(Boolean).join(" · ")}</span>` : ""}</summary><span class="pv-adv-b">` +
        `<select data-f="pn" aria-label="${L("Panel", "Pane")}">${PV_PANES.map((p) => `<option value="${p}"${paneOf(r) === p ? " selected" : ""}>${p === "1L" ? L("Panel 1 · sol ölçek", "Pane 1 · left scale") : L(`Panel ${p}`, `Pane ${p}`)}</option>`).join("")}</select>` +
        `<span class="pv-al"><span class="pv-al-l">${L("Hizala", "Align")}</span>` +
        `<input type="month" data-f="an" value="${r.an || ""}" min="1957-01" max="${S.mIso[S.R.n - 1].slice(0, 7)}" aria-label="${L("Hizalama ayı", "Alignment month")}">` +
        `<button type="button" class="mini" data-f="nudge" data-d="-12" title="${L("1 yıl geri", "1 year back")}">−1${L("y", "y")}</button><button type="button" class="mini" data-f="nudge" data-d="-1" title="${L("1 ay geri", "1 month back")}">−1${L("a", "m")}</button>` +
        `<button type="button" class="mini" data-f="nudge" data-d="1" title="${L("1 ay ileri", "1 month forward")}">+1${L("a", "m")}</button><button type="button" class="mini" data-f="nudge" data-d="12" title="${L("1 yıl ileri", "1 year forward")}">+1${L("y", "y")}</button>` +
        (progs.length ? `<select data-f="anp" aria-label="${L("Program başlangıcına hizala", "Align to a program start")}"><option value="">${L("program başı…", "program start…")}</option>${progs.map((p) => `<option value="${p.start.slice(0, 7)}">${esc(pLabel(p))}</option>`).join("")}</select>` : "") +
        (r.an ? `<button type="button" class="mini" data-f="anx" title="${L("Hizalamayı kaldır", "Clear alignment")}">${L("temizle", "clear")}</button>` : "") +
        (shTxt ? `<span class="pv-sh">${shTxt}</span>` : "") + `</span></span></details>` +
        `<button type="button" class="mini" data-f="rm" title="${L("Kaldır", "Remove")}">✕</button></div>`;
    }).join("");
    // 4'ten fazla seri varsa satırlar kapalı bir panelde (program karşılaştırmasında 13 satır grafiği aşağı itmesin)
    $("pvRows").innerHTML = S.pv.length > 4 ? `<details class="pv-rowsbox"${S.pvRowsOpen ? " open" : ""}><summary>${L(`Seriler (${S.pv.length}) · düzenle`, `Series (${S.pv.length}) · edit`)}</summary><div class="pv-rows">${rowsHtml}</div></details>` : rowsHtml;
    const rb = $("pvRows").querySelector(".pv-rowsbox"); if (rb) rb.addEventListener("toggle", () => { S.pvRowsOpen = rb.open; });
    $("pvRows").querySelectorAll(".pv-adv").forEach((dt) => dt.addEventListener("toggle", () => { S.pvAdvOpen = S.pvAdvOpen || new Set(); dt.open ? S.pvAdvOpen.add(+dt.dataset.i) : S.pvAdvOpen.delete(+dt.dataset.i); }));
  }
  /* ── TradingView tarzı çizim: paneller (1–4, panel 1'de isteğe bağlı sol ölçek), panel başına ölçek (oto / % / log),
     sürükle-kaydır + tekerlek-yakınlaştır, artı imleç, sol üstte imleçteki değerler, sağ eksende son değer etiketleri ── */
  const PV_PANES = ["1", "1L", "2", "3", "4"];
  const paneOf = (r) => (PV_PANES.includes(r.pn) ? r.pn : r.ax === "y2" ? "2" : "1");
  S.pvScale = (() => { try { return Object.assign({ 1: "n", 2: "n", 3: "n", 4: "n" }, JSON.parse(safeGet("dzc-pivot-scale") || "{}")); } catch (_) { return { 1: "n", 2: "n", 3: "n", 4: "n" }; } })();
  const pvLater = () => { clearTimeout(S.pvT); S.pvT = setTimeout(renderAll, 90); };
  function pivotData(k) {
    const [lo, hi] = S.range || [0, S.lastDay], ref = pvRef(), ev = S.pvMode === "ev";
    return S.pv.map((r, i) => {
      const an = r.an || (ev ? ref || pvAutoAn(r, k) : null);    // olay ekseninde hizasız satır: referans ya da kendi programının başı
      const sh = pvShift(r, ref);
      // seri görünen aralıktan bağımsız: kaydırma yalnız görünen tarihleri değiştirir (kümülatif: hizalama / baz ayından ya da son kesintisiz dönem)
      const cumLo = an ? dnum(an + "-01") : S.pvBase ? dnum(S.pvBase + "-01") : null;
      const sr = pvSeries(r, k, r.m === "cum" ? cumLo : 0, S.lastDay);
      const x = ev ? sr.x.map((d) => evMonths(d, an)) : sh ? sr.x.map((d) => shiftIso(d, sh)) : sr.x;
      return { row: r, i, x, orig: sr.x, raw: sr.y.slice(), y: sr.y.slice(), sh, an, pane: paneOf(r), noBase: false, f: sr.f,
        name: pvName(r, k) + (r.p ? "" : ev && an ? ` · 0 = ${an}` : sh ? ` · ${r.an} → ${ref}` : ""), unit: pvMeta(r.m)[3], col: pvCol(r, i), prog: pvProg(r) };
    });
  }
  const bsearch = (xs, X) => { let a = 0, b = xs.length - 1, r = -1; while (a <= b) { const m = (a + b) >> 1; if (xs[m] <= X) { r = m; a = m + 1; } else b = m - 1; } return r; };
  const pvFmt = (v, u) => (v == null || !isFinite(v) ? "–" : (u === "%" || u === "chg%" ? `${nf(v, Math.abs(v) >= 1000 ? 0 : 2)}%` : u === "pp" ? `${nf(v, 2)} ${L("puan", "pp")}` : nf(v, Math.abs(v) >= 1000 ? 0 : 2)));
  function renderPivot(k) {
    if (!S.pvCustom) S.pv = pvDefaultFor(TARGETS.includes(k.c) ? k.c : "TRY");
    renderPivotRows(k);
    setSeg("pvAxSeg", S.pvMode);
    const ev = S.pvMode === "ev", ref = pvRef();
    $("pvEvBox").hidden = !ev;
    const gd = $("pvChart");
    $("pvLeg").innerHTML = "";
    if (ev && !ref && !S.pv.some((r) => pvAutoAn(r, k))) { $("pvNote").textContent = ""; $("pvScales").innerHTML = ""; return msg(gd, L("Olay zamanı ekseni için en az bir satıra hizalama ayı girin (ör. TRY 2001-02, ILS 1973-10).", "For the event-time axis, give at least one row an alignment month (e.g. TRY 2001-02, ILS 1973-10).")); }
    const data = pivotData(k), has = data.filter((d) => d.y.some((v) => v != null));
    // görünen aralık
    let lo, hi, dLo = Infinity, dHi = -Infinity;
    for (const d of has) d.x.forEach((x, q) => { if (d.y[q] != null) { const v = ev ? x : dnum(x); if (v < dLo) dLo = v; if (v > dHi) dHi = v; } });
    S.pvEnd = dHi;
    if (ev) {
      const allProg = has.length && has.every((d) => d.prog);
      // yalnız program satırları: 0'dan, en uzun programın çıkışından 24 ay sonrasına kadar (süren program: son verisine kadar)
      const progEnd = allProg ? Math.max(...has.map((d) => (d.prog.end ? evMonths(d.prog.end, d.an) : Math.max(...d.x.filter((x, q) => d.y[q] != null))))) + 24 : null;
      [lo, hi] = S.pvEv || (isFinite(dLo) ? (allProg ? [0, Math.min(dHi, progEnd)] : [dLo, dHi]) : PV_EV_DEF);
      if (hi - lo < 1) hi = lo + 1;
      $("pvEvFrom").value = Math.round(lo); $("pvEvTo").value = Math.round(hi);
    } else {
      [lo, hi] = S.range || (isFinite(dLo) ? [dLo, dHi] : [0, S.lastDay]);
      $("dFrom").value = iso(Math.max(0, lo)); $("dTo").value = iso(Math.min(S.lastDay, hi));
    }
    if (isFinite(dLo) && hi - lo < (dHi - dLo) * 1.2) {   // kaydırma verinin iki yanında en fazla aralığın %10'u kadar boşluk bırakır
      const w = hi - lo, m = w * 0.1;
      if (hi > dHi + m) { hi = dHi + m; lo = hi - w; }
      if (lo < dLo - m) { lo = dLo - m; hi = lo + w; }
      if (ev) S.pvEv = S.pvEv && [lo, hi]; else S.range = S.range && [Math.round(lo), Math.round(hi)];
    }
    const A = ev ? lo : iso(Math.round(lo)), B = ev ? hi : iso(Math.round(hi));
    // paneller
    const panes = ["1", "2", "3", "4"].filter((p) => has.some((d) => d.pane === p || (p === "1" && d.pane === "1L")));
    renderPvScales(panes);
    const anyPct = panes.some((p) => S.pvScale[p] === "pct");     // baz kutusu yalnız % ölçeğinde
    $("pvBaseBox").hidden = !anyPct;
    $("pvBase").hidden = ev; $("pvBaseEv").hidden = !ev;
    $("pvBase").value = S.pvBase || ""; $("pvBaseEv").value = S.pvBaseEv != null ? S.pvBaseEv : "";
    if (!has.length) return msg(gd, L("Seçili seriler için veri yok. Gösterge ya da para birimini değiştirin.", "No data for the selected series. Change the metric or currency."));
    clearMsg(gd);
    const axId = (pane) => (pane === "1L" ? "y5" : panes.indexOf(pane) === 0 ? "y" : "y" + (panes.indexOf(pane) + 1));
    const axKey = (id) => (id === "y" ? "yaxis" : "yaxis" + id.slice(1));
    // ölçek dönüşümü: % modunda seviye serileri % değişim, diğerleri fark (puan); taban hizalama ayı ya da görünen ilk değer
    for (const d of has) {
      const p = d.pane === "1L" ? "1" : d.pane, mode = S.pvScale[p], lvl = pvMeta(d.row.m)[5];
      if (mode !== "pct") continue;
      // baz sabit, görünen aralıktan bağımsız: seçilen baz ayı; yoksa hizalama ayı; yoksa serinin ilk değeri
      const okv = (q) => d.raw[q] != null && (!lvl || d.raw[q] > 0);
      let j;
      if (ev) { const b0 = S.pvBaseEv != null ? S.pvBaseEv : 0; j = d.x.findIndex((x, q) => x >= b0 - 0.01 && okv(q)); if (j >= 0 && d.x[j] - b0 > 2.1) j = -1; }
      else if (S.pvBase) { j = d.x.findIndex((x, q) => x >= S.pvBase + "-01" && okv(q)); if (j >= 0 && dnum(d.x[j]) - dnum(S.pvBase + "-01") > 62) j = -1; }
      else if (d.row.an) { j = d.orig.findIndex((x, q) => x >= d.row.an + "-01" && okv(q)); if (j >= 0 && dnum(d.orig[j]) - dnum(d.row.an + "-01") > 62) j = -1; }
      else j = d.x.findIndex((x, q) => okv(q));
      const b = j >= 0 ? d.raw[j] : null;
      if (b == null) { d.noBase = true; d.y = d.y.map(() => null); continue; }
      d.y = d.raw.map((v) => (v == null ? null : lvl ? (v / b - 1) * 100 : v - b));
      d.unit = lvl ? "chg%" : d.unit === "%" || d.unit === "pp" ? "pp" : d.unit;
      d.name += lvl ? L(" (% değişim)", " (% change)") : L(" (fark)", " (change)");
    }
    const shown = has.filter((d) => d.y.some((v) => v != null));
    for (const d of has) { const p = d.pane === "1L" ? "1" : d.pane; d.unitLab = pvUnit(d.row.m, S.pvScale[p], k); }
    const baseTxt = ev ? L(`baz: ay ${S.pvBaseEv != null ? S.pvBaseEv : 0}`, `base: month ${S.pvBaseEv != null ? S.pvBaseEv : 0}`) : S.pvBase ? L(`baz: ${S.pvBase}`, `base: ${S.pvBase}`) : L("baz: ilk değer", "base: first value");
    const paneUnit = (p, left) => {
      const us = [...new Set(shown.filter((d) => (left ? d.pane === "1L" : d.pane === p || (p === "1" && d.pane === "1L" && false))).map((d) => d.unitLab))];
      return us.join(" · ") + (S.pvScale[p] === "pct" ? ` (${baseTxt})` : S.pvScale[p] === "log" ? L(" · log", " · log") : "");
    };
    const traces = shown.map((d) => ({ type: "scatter", mode: "lines", name: d.name, x: d.x, y: d.y, yaxis: axId(d.pane), connectgaps: false, hoverinfo: "none",
      line: { color: d.col, width: d.prog && d.prog.id === k.prog ? 2.6 : 1.7 } }));
    const ink = css("--ink"), grid = css("--grid"), muted = css("--muted");
    const n = panes.length, GAP = 0.03, wts = panes.map((p, j) => (j === 0 && n > 1 ? 2 : 1)), tot = wts.reduce((a, b) => a + b, 0) + GAP * (n - 1);
    let top = 1;
    const layout = baseLayout("");
    layout.showlegend = false; layout.dragmode = "pan"; layout.hovermode = "x"; layout.hoversubplots = "axis"; layout.hoverdistance = -1; layout.spikedistance = -1;
    layout.margin = { l: has.some((d) => d.pane === "1L") ? 76 : 10, r: 88, t: 8, b: ev ? 52 : 34 };   // sağda birim başlığı için yer
    const yStyle = { fixedrange: true, side: "right", showgrid: true, gridcolor: grid, griddash: "dot", zeroline: false, ticks: "outside", ticklen: 3, tickcolor: css("--rule"),
      exponentformat: "none", separatethousands: true, automargin: false, showspikes: true, spikemode: "across", spikesnap: "cursor", spikethickness: 1, spikedash: "dot", spikecolor: muted, title: { text: "" } };
    const ranges = {};
    panes.forEach((p, j) => {
      const h = (wts[j] / tot), dom = [Math.max(0, top - h), top]; top = dom[0] - GAP / tot;
      const id = axId(p), mode = S.pvScale[p];
      layout[axKey(id)] = Object.assign({}, yStyle, { domain: dom, anchor: "x", type: mode === "log" ? "log" : "linear", ticksuffix: mode === "pct" ? "%" : "",
        title: { text: paneUnit(p, false), font: { color: muted, size: 11 }, standoff: 4 } });
    });
    if (has.some((d) => d.pane === "1L")) layout.yaxis5 = Object.assign({}, yStyle, { overlaying: "y", side: "left", showgrid: false, type: S.pvScale[1] === "log" ? "log" : "linear", ticksuffix: S.pvScale[1] === "pct" ? "%" : "", showspikes: false,
      title: { text: paneUnit("1", true), font: { color: muted, size: 11 }, standoff: 4 } });
    // y aralıkları: görünen x'e göre
    for (const tr of traces) {
      const key = axKey(tr.yaxis), log = layout[key].type === "log", r = ranges[key] || (ranges[key] = [Infinity, -Infinity]);
      tr.x.forEach((x, q) => { const v = tr.y[q]; if (v == null || !isFinite(v) || x < A || x > B || (log && v <= 0)) return; const w = log ? Math.log10(v) : v; if (w < r[0]) r[0] = w; if (w > r[1]) r[1] = w; });
    }
    for (const key in ranges) { const [a, b] = ranges[key]; if (!isFinite(a)) continue; const pad = Math.max((b - a) * 0.07, Math.abs(b) * 0.005, 0.02); layout[key].range = [a - pad, b + pad]; layout[key].autorange = false; }
    // zaman ekseni en alttaki panele bağlı
    const bottom = axId(panes[n - 1]);
    layout.xaxis = Object.assign(layout.xaxis, { anchor: bottom, domain: [0, 1], showspikes: false });   // dikey imleç çizgisi HTML katmanında, bütün panellerden geçer
    if (ev) Object.assign(layout.xaxis, { type: "linear", range: [lo, hi], dtick: hi - lo > 300 ? 60 : hi - lo > 150 ? 24 : hi - lo > 60 ? 12 : hi - lo > 24 ? 6 : 3,
      title: { text: shown.every((d) => d.prog) ? L("Program başından bu yana ay", "Months since program start") : L("Hizalama ayından bu yana ay", "Months since alignment month"), font: { color: muted, size: 12 } } });
    else layout.xaxis.range = [A, B];
    // son değer etiketleri (sağ ölçekte, seri renginde)
    const tags = [];
    for (const tr of traces) {
      const j = bsearch(tr.x, B); let q = j; while (q >= 0 && (tr.y[q] == null || tr.x[q] < A)) { if (tr.x[q] < A) { q = -1; break; } q--; }
      if (q < 0) continue;
      const key = axKey(tr.yaxis), log = layout[key].type === "log", v = tr.y[q];
      if (log && v <= 0) continue;
      const left = tr.yaxis === "y5";
      tags.push({ xref: "paper", x: left ? 0 : 1, xanchor: left ? "right" : "left", xshift: left ? -2 : 2, yref: tr.yaxis, y: log ? Math.log10(v) : v, showarrow: false,
        text: pvFmt(v, shown[traces.indexOf(tr)].unit), bgcolor: tr.line.color, font: { color: "#fff", size: 11 }, borderpad: 2 });
    }
    // program gölgeleri (tüm panellerde) ve etiketleri altta
    const shapes = [], ann = [], seen = new Set();
    for (const d of shown) {
      if (d.prog) continue;
      const key = `${d.row.c}|${ev ? d.an : d.sh}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const mv = (x) => (ev ? evMonths(x, d.an) : shiftIso(x, d.sh)), sh = progShapes(d.row.c, k.prog);
      for (const s of sh.shapes) shapes.push(Object.assign({}, s, { x0: mv(s.x0), x1: mv(s.x1) }));
      for (const t of sh.ann) ann.push(Object.assign({}, t, { x: mv(t.x), y: 0, yanchor: "bottom", yshift: String(t.name).startsWith("prog|") ? 17 : 2, name: ev ? undefined : t.name && t.name.split("|")[0] + "|" + mv(t.name.split("|")[1]),
        text: d.sh && !ev ? `${t.text} (${L("kaydırılmış", "shifted")})` : t.text }));
    }
    for (let j = 1; j < n; j++) { const y = layout[axKey(axId(panes[j]))].domain[1] + GAP / tot / 2; shapes.push({ type: "line", xref: "paper", yref: "paper", x0: 0, x1: 1, y0: y, y1: y, line: { color: css("--rule"), width: 1 } }); }
    if (ref) {
      const x0 = ev ? 0 : ref + "-01";
      shapes.push({ type: "line", xref: "x", yref: "paper", x0, x1: x0, y0: 0, y1: 1, line: { color: ink, width: 1.2 } });
    }
    layout.shapes = shapes; layout.annotations = [...ann, ...tags];
    // program satırlarında çıkış: ✖ krizle, ● düzenli (kümülatif carry grafiğindeki gibi); değer çıkış ayındaki son gözlem
    for (const d of shown) {
      const p = d.prog; if (!p || !p.end) continue;
      const xe = ev ? evMonths(p.end, d.an) : d.sh ? shiftIso(p.end, d.sh) : p.end;
      let q = bsearch(d.x, xe); while (q >= 0 && d.y[q] == null) q--;
      if (q < 0 || (ev ? xe - d.x[q] > 2 : dnum(xe) - dnum(d.x[q]) > 62)) continue;
      traces.push({ type: "scatter", mode: "markers", x: [d.x[q]], y: [d.y[q]], yaxis: axId(d.pane), showlegend: false, hoverinfo: "skip",
        marker: { symbol: p.crisis ? "x" : "circle", size: 11, color: d.col, line: { width: 2, color: d.col } } });
    }
    const H = n === 1 ? "" : `${Math.round(Math.max(520, Math.min(window.innerHeight - 200, 900)) + 120 * (n - 2))}px`;
    if (gd.style.height !== H) { gd.style.height = H; if (gd.data) Plotly.Plots.resize(gd); }
    S.syncing = true;
    Plotly.react(gd, traces, tidyAnn(layout), Object.assign(plotConfig(), { scrollZoom: true, displayModeBar: false, doubleClick: "reset", showTips: false }));
    S.syncing = false;
    bindZoom(gd);
    S.pvData = shown;
    S.pvView = { A, B, ev, panes, axId, axKey };
    pvLegend(null);
    if (!gd.__pvHover) {
      gd.__pvHover = true;
      gd.on("plotly_hover", (e) => { const p = e && e.points && e.points[0]; if (p) pvLegend(p.x); });
      gd.on("plotly_unhover", () => pvLegend(null));
    }
    const shifted = shown.filter((d) => d.sh), nb = data.filter((d) => d.noBase);
    const nbTr = nb.length ? ` ${nb.map((d) => `${d.row.c} (${isEN() ? pvMeta(d.row.m)[2] : pvMeta(d.row.m)[1]})`).join(", ")}: ${L("% ölçeğinde taban değer yok (hizalama ayında ya da görünen aralığın başında veri yok).", "no base value for the % scale (no data in the alignment month or at the start of the visible range).")}` : "";
    $("pvNote").textContent = L(
      `${shown.some((d) => d.prog) ? "✖ Krizle çıkış · ● Düzenli çıkış. " : ""}${ev ? "0, hizalama ayıdır. " : shifted.length ? `Seriler ${ref} ayına hizalandı. ` : ""}Baz aya göre değişim, düzeylerde yüzde, faiz ve enflasyonda yüzde puan cinsindendir. Baz ayı seçilmezse hizalama ayı veya ilk gözlem kullanılır.${nbTr}`,
      `${shown.some((d) => d.prog) ? "✖ Crisis exit · ● Orderly exit. " : ""}${ev ? "Month 0 is the alignment month. " : shifted.length ? `Series aligned to ${ref}. ` : ""}Changes from the base are in percent for levels and percentage points for rates and inflation. The default base is the alignment month or first observation.${nbTr}`);
  }
  /* Sol üst lejant: imleçteki (yoksa görünen son) değerler, panel başına */
  function pvLegend(X) {
    const gd = $("pvChart"), V = S.pvView, box = $("pvLeg"), fl = gd._fullLayout;
    if (!V || !fl || !S.pvData) { box.innerHTML = ""; return; }
    const at = (d) => {
      let q = bsearch(d.x, X == null ? V.B : X);
      while (q >= 0 && d.y[q] == null && X == null) q--;
      if (q < 0 || (X == null && d.x[q] < V.A)) return [null, null];
      return [d.y[q], d.orig[q]];
    };
    const fset = new Set(S.pvData.map((d) => d.f || "D"));         // yalnız yıllık / çeyreklik seriler varsa başlık da dönem etiketi
    const head = X == null ? "" : V.ev ? `${L("ay", "month")} ${nf(X, 0)}` : [...fset].every((f) => f === "A" || f === "Q") ? perLab(fset.has("Q") ? "Q" : "A", String(X)) : fdate(String(X).slice(0, 10));
    const html = V.panes.map((p, j) => {
      const ya = fl[V.axKey(V.axId(p))];
      if (!ya) return "";
      const rows = S.pvData.filter((d) => d.pane === p || (p === "1" && d.pane === "1L")).map((d) => {
        const [v, o] = at(d), col = d.col;
        const real = v == null || !o ? "" : d.f === "A" || d.f === "Q" ? ` <span class="pv-leg-d">${perLab(d.f, o)}</span>` : V.ev || d.sh ? ` <span class="pv-leg-d">${fdate(o)}</span>` : "";   // yıllık: 2024, çeyreklik: 2024 Q2
        return `<div><span class="pv-leg-dot" style="background:${col}"></span>${esc(d.prog ? pLabel(d.prog) : d.name.split(" · ").slice(0, 2).join(" · "))}${d.pane === "1L" ? ` <span class="pv-leg-d">(${L("sol", "left")})</span>` : ""} <b style="color:${col}">${pvFmt(v, d.unit)}</b>${real}</div>`;
      }).join("");
      const us = [...new Set(S.pvData.filter((d) => d.pane === p || (p === "1" && d.pane === "1L")).map((d) => d.unitLab))].join(" · ");
      return `<div class="pv-leg-p" style="top:${Math.round(ya._offset + 4)}px;left:${Math.round(fl._size.l + 6)}px">${j === 0 && head ? `<div class="pv-leg-h">${head}</div>` : ""}<div class="pv-leg-u">${esc(us)}</div>${rows}</div>`;
    }).join("");
    let cross = "";
    if (X != null && fl.xaxis) {                       // TradingView artı imlecinin dikey çizgisi ve zaman ekseni etiketi
      const xa = fl.xaxis, px = xa._offset + xa.l2p(xa.d2l(X)), t0 = fl._size.t, h = fl._size.h;
      if (px >= fl._size.l && px <= fl._size.l + fl._size.w) cross = `<div class="pv-vline" style="left:${Math.round(px)}px;top:${t0}px;height:${h}px"></div><div class="pv-xlab" style="left:${Math.round(px)}px;top:${t0 + h + 2}px">${head}</div>`;
    }
    box.innerHTML = html + cross;
  }
  function renderPvScales(panes) {
    const lab = { n: L("Oto", "Auto"), pct: "%", log: "Log" };
    $("pvScales").innerHTML = panes.map((p) => `<span class="pv-sc"><span class="pv-al-l">${panes.length > 1 ? L(`Panel ${p}`, `Pane ${p}`) : L("Ölçek", "Scale")}</span>` +
      `<span class="seg seg-sm">${["n", "pct", "log"].map((m) => `<button type="button" data-p="${p}" data-m="${m}" aria-checked="${S.pvScale[p] === m}">${lab[m]}</button>`).join("")}</span></span>`).join("");
  }
  function dlPivot() {
    const d = S.pvData || [];
    if (!d.length) return;
    const ev = S.pvMode === "ev", key = (x) => (ev ? Math.round(x * 1000) / 1000 : x);
    const xs = [...new Set(d.flatMap((s) => s.x.map(key)))].sort((p, q) => (p < q ? -1 : p > q ? 1 : 0));
    const maps = d.map((s) => new Map(s.x.map((x, q) => [key(x), [s.y[q], s.orig[q]]])));
    const showOrig = d.map((s) => ev || !!s.sh);
    const head = [ev ? L("Ay (hizalamaya göre)", "Month (from alignment)") : L("Tarih", "Date")];
    d.forEach((s, q) => { head.push(s.name); if (showOrig[q]) head.push(`${s.name} · ${L("gerçek tarih", "actual date")}`); });
    const rows = xs.map((t) => {
      const r = [ev ? fcsv(t, 3) : t];
      maps.forEach((mp, q) => { const v = mp.get(t); r.push(fcsv(v ? v[0] : null, 4)); if (showOrig[q]) r.push(v ? v[1] : ""); });
      return r;
    }).filter((r) => r.slice(1).some((v) => v !== "" && !/^\d{4}-/.test(v)));
    download(`pivot_${d.map((s) => `${s.row.c}-${s.row.m}${s.row.an ? "@" + s.row.an : ""}`).join("_")}.csv`, head, rows);
  }
  function bindPivot() {
    const setAn = (i, v) => { if (!S.pv[i]) return; S.pv[i].an = v && /^\d{4}-\d{2}$/.test(v) ? v : ""; pvSave(); S.range = null; S.pvEv = null; renderAll(); };
    $("pvRows").addEventListener("change", (e) => {
      const el = e.target, row = el.closest(".pv-row"); if (!row) return;
      const i = +row.dataset.i, f = el.dataset.f;
      if (f === "an" || f === "anp") return setAn(i, el.value);
      if (f && S.pv[i]) { S.pv[i][f] = el.value; pvSave(); renderAll(); }
    });
    $("pvRows").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-f]"); if (!b) return;
      const i = +b.closest(".pv-row").dataset.i, r = S.pv[i];
      if (b.dataset.f === "rm") { S.pv.splice(i, 1); if (!S.pv.length) S.pv.push({ m: "carry", c: "TRY", pn: "1" }); pvSave(); renderAll(); }
      else if (b.dataset.f === "anx") setAn(i, "");
      else if (b.dataset.f === "nudge") {
        const base = r.an || pvRef() || S.mIso[S.R.n - 1].slice(0, 7), n = ymN(base) + +b.dataset.d, y = Math.floor(n / 12);
        setAn(i, `${y}-${String(n - y * 12 + 1).padStart(2, "0")}`);
      }
    });
    $("pvAdd").addEventListener("click", () => {
      if (S.pv.length >= 10) return;
      const used = new Set(S.pv.map(paneOf)), pn = ["2", "3", "4"].find((p) => !used.has(p)) || "1";   // yeni seri boş bir panele
      S.pv.push({ m: "rate", c: $("target").value || "TRY", pn }); pvSave(); renderAll();
    });
    $("pvReset").addEventListener("click", () => { S.pvCustom = false; safeSet(PV_KEY, ""); S.pvBase = null; S.pvBaseEv = null; S.range = null; S.pvEv = null; renderAll(); });
    $("pvScales").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-p]"); if (!b) return;
      S.pvScale[b.dataset.p] = b.dataset.m; safeSet("dzc-pivot-scale", JSON.stringify(S.pvScale)); renderAll();
    });
    $("pvRange").addEventListener("click", (e) => {             // TradingView aralık düğmeleri: son veriden geriye
      const b = e.target.closest("button[data-y]"); if (!b) return;
      const y = +b.dataset.y;
      if (S.pvMode === "ev") S.pvEv = y ? [-Math.min(60, 12 * y / 2), 12 * y] : null;
      else S.range = y && isFinite(S.pvEnd) ? [S.pvEnd - Math.round(y * 365.25), S.pvEnd] : null;
      renderAll();
    });
    window.addEventListener("resize", () => { if (S.tab === "pivot") pvLater(); });
    // tekerlek yakınlaştırması grafiğe tıklayınca açılır, fare çıkınca kapanır: sayfayı kaydırırken grafik yanlışlıkla yakınlaşmaz
    const wrap = $("pvChart").parentElement;
    wrap.addEventListener("wheel", (e) => { if (!S.pvActive) e.stopPropagation(); }, { capture: true });
    wrap.addEventListener("mousedown", () => { S.pvActive = true; wrap.classList.add("pv-active"); });
    wrap.addEventListener("mouseleave", () => { S.pvActive = false; wrap.classList.remove("pv-active"); });
    $("dlPivot").addEventListener("click", dlPivot);
    $("pvAxSeg").addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      S.pvMode = b.dataset.v; safeSet("dzc-pivot-mode", S.pvMode); S.pvEv = null; renderAll();
    });
    const onEv = () => { S.pvEv = [+$("pvEvFrom").value, +$("pvEvTo").value]; renderAll(); };
    $("pvBase").addEventListener("change", (e) => { S.pvBase = /^\d{4}-\d{2}$/.test(e.target.value) ? e.target.value : null; safeSet("dzc-pivot-base", S.pvBase || ""); renderAll(); });
    $("pvBaseEv").addEventListener("change", (e) => { S.pvBaseEv = e.target.value === "" ? null : Math.round(+e.target.value); renderAll(); });
    $("pvBaseX").addEventListener("click", () => { S.pvBase = null; S.pvBaseEv = null; safeSet("dzc-pivot-base", ""); renderAll(); });
    $("pvEvFrom").addEventListener("change", onEv); $("pvEvTo").addEventListener("change", onEv);
  }

  // ── Programlar sekmesi ────────────────────────────────────────────────
  /* Kümülatif carry endeksi: her ay sonunda yenilenen 1 aylık pozisyon, ay sonu kurları (fx_m) */
  function cumIndex(p, k, tail = 366) {                 // tail: çıkıştan sonra kaç gün (program karşılaştırması +24 ay için uzatır)
    const kk = Object.assign({}, k, { c: p.cur, freq: "m" });
    const P = pair(p.cur, k.f, "m"), AC = accr(p.cur, 0, kk), AF = accr(k.f, k.bps, kk);
    const a = dnum(p.start), b = pEnd(p);
    let i = lastAtOrBefore(P, a - 1);                 // başlangıçtan önceki son ay sonu
    if (i < 0) i = 0;
    // programın başında faiz ya da kur yoksa, ilk hesaplanabilir aya kadar ilerle (program içinde kalarak)
    const ok = (q) => q + 1 < P.n && P.d[q + 1] - P.d[q] <= 40 && growth(AC, P.d[q], P.d[q + 1]) != null && growth(AF, P.d[q], P.d[q + 1]) != null;
    while (i + 1 < P.n && P.d[i] < b && !ok(i)) i++;
    if (!ok(i) || P.d[i] >= b) return [];
    const out = [{ m: 0, x: 1, d: P.d[i] }];
    let x = 1, m = 0;
    while (i + 1 < P.n && P.d[i + 1] <= Math.min(b + tail, S.lastDay)) {
      const gc = growth(AC, P.d[i], P.d[i + 1]), gf = growth(AF, P.d[i], P.d[i + 1]);
      if (gc == null || gf == null || P.d[i + 1] - P.d[i] > 40) break;
      const r = P.s[i] / P.s[i + 1] * gc - gf;
      x *= 1 + r;
      m++; i++;
      if (x <= 0) { out.push({ m, x: 0, d: P.d[i], r }); break; }
      out.push({ m, x, d: P.d[i], r, inProg: P.d[i] <= b });
    }
    return out;
  }
  function progStats(p, k) {
    const cov = coverage(p, k), freq = cov.daily ? "d" : "m";
    const kk = Object.assign({}, k, { c: p.cur, freq, win: freq === "m" ? 365 : 91 });
    const a = dnum(p.start), b = pEnd(p), P = pair(p.cur, k.f, freq);
    const C = cvrM(kk).filter((q) => q.day >= a && q.day <= b);
    const carry = mean(C.map((q) => q.carry).filter((v) => v != null)), cv = median(C.map((q) => q.y).filter((v) => v != null));
    const pegShare = C.length ? C.filter((q) => q.peg).length / C.length : 0;
    const vl = mean(C.map((q) => q.vol).filter((v) => v != null));
    const members = basketOf(p.cur), E = emPremium(k, members)[p.cur], pm = [];
    for (let m = S.mOf[a]; m <= S.mOf[Math.min(b, S.ND - 1)]; m++) if (E[m]) pm.push(E[m]);
    const prem = mean(pm.map((q) => q.p)), premN = mean(pm.map((q) => q.n));
    const VC = volComp(p.cur, k.f), ie = lastAtOrBefore(VC.P, p.end ? b - 1 : b);
    const compEnd = ie >= 0 && VC.P.d[ie] >= a ? compPct(VC.ratio[ie]) : null, compEndDay = ie >= 0 ? VC.P.d[ie] : null;
    const cvals = []; for (let i = firstAtOrAfter(VC.P, a); i <= ie; i++) { const v = compPct(VC.ratio[i]); if (v != null) cvals.push(v); }
    const compMed = median(cvals);
    const cc = cdiCfg(), CX = CDI_ON ? cdiSeries(p.cur, k, cc, cc.win) : { R: { P: { d: [], iso: [], n: 0 } } }, CY = CDI_ON ? cdiOf(CX, cc.ver) : [], CP = CX.R.P;
    const ce = lastAtOrBefore(CP, p.end ? b - 1 : b), c0 = firstAtOrAfter(CP, a);
    const cdiEnd = ce >= c0 && !isNaN(CY[ce]) ? CY[ce] : null;
    let cdiN = 0, cdiHiN = 0;
    for (let i = c0; i <= ce; i++) if (!isNaN(CY[i])) { cdiN++; if (CY[i] >= cc.hi) cdiHiN++; }
    // REER: programın ilk ayından (veri yoksa programdaki ilk REER ayından) bitişten önceki son tam aya; sürüyorsa son REER ayına
    let pmA = S.mOf[a], pmB = p.end ? S.mOf[dnum(p.end)] - 1 : S.mOf[Math.min(b, S.ND - 1)];
    while (pmB > pmA && reerAt(p.cur, pmB) == null) pmB--;
    while (pmA < pmB && reerAt(p.cur, pmA) == null) pmA++;
    const reerProg = pmB > pmA ? reerCum(p.cur, pmA, pmB) : null, reerEnd12 = reer12(p.cur, pmB), reerFrom = pmA > S.mOf[a] + 1 ? S.mIso[pmA] : null, reerTo = S.mIso[pmB];
    const cdiLong = episodes(CP.d, CY, cc.hi).filter((e) => CP.d[e.b] >= a && CP.d[e.a] <= b).reduce((m, e) => Math.max(m, e.days), 0);
    const rows = inRange(positions(kk), P, a, b), rs = rows.map((q) => q.r).sort((x, y) => x - y);
    const kq = Math.max(1, Math.ceil(0.05 * rs.length));
    const ci = cumIndex(p, k), inP = ci.filter((q) => q.d <= b), last = inP[inP.length - 1];
    // çıkış şoku: bitişten önceki son ay sonu → 3 ay sonra
    const M = pair(p.cur, k.f, "m");
    let shock = null;
    if (p.end) { const i0 = lastAtOrBefore(M, b - 1), i1 = i0 + 3; if (i0 >= 0 && i1 < M.n) shock = M.s[i1] / M.s[i0] - 1; }
    const late = rows.filter((q) => P.d[q.i] >= b - 182);
    // Program içinde açılan her gün: içeride kapanan / bitişte açık yakalanan / hesaplanamayan (faiz ya da kur boşluğu) / vadesi gelmemiş
    const AC = accr(p.cur, 0, kk), AF = accr(k.f, k.bps, kk), byI = new Map(positions(kk).map((q) => [q.i, q]));
    const exit = { inside: [], cross: [], insideMiss: 0, crossMiss: 0, missRate: 0, missFx: 0, pending: 0, crossN: 0 };
    const iA = firstAtOrAfter(P, a), iB = lastAtOrBefore(P, b);
    for (let i = Math.max(0, iA); i >= 0 && i <= iB; i++) {
      const d0 = P.d[i], d1 = d0 + k.n, crosses = !!p.end && d1 > b, q = byI.get(i);
      if (crosses) exit.crossN++;
      if (q) { (crosses ? exit.cross : exit.inside).push(q.r); continue; }
      if (d1 > P.d[P.n - 1]) { exit.pending++; continue; }
      crosses ? exit.crossMiss++ : exit.insideMiss++;
      const e1 = Math.min(d1, S.ND);
      if (AC.G[e1] - AC.G[d0] > 0 || AF.G[e1] - AF.G[d0] > 0) exit.missRate++; else exit.missFx++;
    }
    const opened = exit.inside.length + exit.cross.length + exit.insideMiss + exit.crossMiss, missShare = opened ? (exit.insideMiss + exit.crossMiss) / opened : 0;
    const carryMed = median(C.map((q) => q.carry).filter((v) => v != null)), fxk = fxKind(p.cur, k.f, freq, a, b);
    const exitThin = !!p.end && exit.crossN > 0 && exit.cross.length < 0.5 * exit.crossN;   // çıkış pozisyonlarının yarısından azı hesaplanabiliyor
    const quality = cov.rate < 0.8 || fxk.k === "avg" || missShare > 0.25 || exitThin ? "weak" : cov.rate >= 0.999 && cov.proxy <= 0.1 && freq === "d" && fxk.k === "d" && missShare <= 0.05 ? "good" : "fair";
    return { exit, missShare, carryMed, fxk, quality, cov, freq, carry, cv, pegShare, vl, prem, premN, compEnd, compEndDay, compMed, cdiEnd, cdiShare: cdiN ? cdiHiN / cdiN : null, cdiCov: cdiN, cdiLong, reerProg, reerEnd12, reerFrom, reerTo, n: rows.length, cumFrom: ci.length ? ci[0].d : null, pos: rs.length ? rows.filter((q) => q.r > 0).length / rows.length : null,
      med: median(rs), var95: rs.length >= 20 ? rs[kq - 1] : null, cum: last && last.m > 0 ? last.x - 1 : null, cumMonths: last ? last.m : 0,
      shock, late: late.length ? mean(late.map((q) => q.r)) : null };
  }
  function renderPrograms(k) {
    $("progTitle").textContent = L(`Programlar: ${k.bps ? `${k.f} + ${k.bps} bps` : k.f} fonlama, ${nf(k.n)} günlük pozisyonlar`,
      `Programs: ${k.bps ? `${k.f} + ${k.bps} bps` : k.f} funding, ${nf(k.n)}-day trades`);
    S.progOpen = S.progOpen || new Set();
    const qTxt = { good: L("iyi", "good"), fair: L("orta", "fair"), weak: L("zayıf", "weak") };
    let h = `<thead><tr><th class="l">${L("Program", "Program")}</th><th class="l">${L("Veri kalitesi", "Data quality")}</th>` +
      `<th>${L("Medyan faiz farkı", "Median interest differential")}</th><th>${L("Vadesi çıkışı aşan işlemler (medyan getiri)", "Median return on trades maturing after exit")}</th><th></th></tr></thead><tbody>`;
    for (const p of S.P) {
      const st = progStats(p, k), t = p[isEN() ? "en" : "tr"], open = S.progOpen.has(p.id), X = st.exit;
      const exitCell = !p.end ? `<span class="dim">${L("sürüyor", "ongoing")}</span>`
        : `${X.cross.length ? `<b class="${cls(median(X.cross))}">${pct(median(X.cross), 1)}</b>` : "–"}<br><small class="${X.cross.length < 0.5 * X.crossN ? "warn" : "dim"}" title="${L("Hedef vadesi bitişi aşan pozisyonlar içinde hesaplanabilenler", "Computable trades with a scheduled maturity after exit")}">${nf(X.cross.length)}/${nf(X.crossN)} ${L("hesaplandı", "computed")}</small>`;
      h += `<tr data-id="${p.id}" class="prog-row${p.id === k.prog ? " sel" : ""}${open ? " open" : ""}">` +
        `<td class="l"><span class="caret">${open ? "▾" : "▸"}</span> <b>${esc(t.country)}</b> <span class="dim">${p.cur}</span> <span class="tag ${p.crisis ? "crisis" : p.end ? "ok" : "on"}">${esc(t.outcome)}</span><br><small>${fdate(p.start)} – ${p.end ? fdate(p.end) : L("sürüyor", "ongoing")}</small></td>` +
        `<td class="l"><span class="q q-${st.quality}">${qTxt[st.quality]}</span> <small class="dim">${L("faiz", "rates")} ${pct(st.cov.rate, 0)}${st.cov.proxy ? ` (${pct(st.cov.proxy, 0)} ${L("vekil", "proxy")})` : ""} · ${esc(st.fxk.t)}${st.missShare > 0.005 ? ` · ${L("hesaplanamayan pozisyon", "uncomputable trades")} ${pct(st.missShare, 0)}` : ""}</small></td>` +
        `<td class="${cls(st.carryMed)}">${st.carryMed == null ? "–" : ppt(st.carryMed, 1)}</td><td>${exitCell}</td>` +
        `<td><button type="button" class="mini prog-pick" data-id="${p.id}">${L("Seç", "Select")}</button></td></tr>`;
      if (open) h += `<tr class="prog-detail"><td colspan="5">${progDetail(p, st, k)}</td></tr>`;
    }
    $("progTable").innerHTML = h + "</tbody>";
    for (const tr of $("progTable").querySelectorAll("tr.prog-row")) tr.addEventListener("click", (e) => {
      if (e.target.closest(".prog-pick")) { selectProgram(tr.dataset.id); setTab("getiri"); return; }
      if (e.target.closest("a")) return;
      S.progOpen.has(tr.dataset.id) ? S.progOpen.delete(tr.dataset.id) : S.progOpen.add(tr.dataset.id);
      renderPrograms(cfg());
    });
    $("progTableNote").textContent = L(
      `Getiri sütunu, program sırasında açılıp vadesi çıkışı aşan işlemlerin medyanını gösterir. Kesir, hesaplanan işlem sayısının toplam işlem sayısına oranıdır. Ayrıntılar için satıra tıklayın.`,
      `The last return column shows the median for trades opened during the program and scheduled to mature after exit. The fraction shows how many of these trades have sufficient data. Click a row for details.`);
    renderCum(k);
    renderReerLevel(k);
  }
  /* Açılan satır: bütün ölçüler ve pozisyonların üçe ayrılışı */
  function progDetail(p, st, k) {
    const t = p[isEN() ? "en" : "tr"], X = st.exit, d = (lab, val, sub) => `<div class="pd"><span class="pd-l">${lab}</span><b>${val}</b>${sub ? `<small class="dim">${sub}</small>` : ""}</div>`;
    const grp = (lab, rs, extra) => `<tr><td class="l">${lab}</td><td>${nf(rs.length + (extra || 0))}</td><td>${nf(rs.length)}</td><td>${rs.length ? share(rs.filter((r) => r > 0).length / rs.length) : "–"}</td><td class="${cls(median(rs))}">${rs.length ? pct(median(rs), 1) : "–"}</td><td class="${cls(rs.length ? Math.min(...rs) : null)}">${rs.length ? pct(Math.min(...rs), 1) : "–"}</td></tr>`;
    const tbl = `<table class="data pd-tbl"><thead><tr><th class="l">${L("Program içinde açılan pozisyonlar", "Trades opened in the program")}</th><th>${L("Açılış günü", "Opening days")}</th><th>${L("Hesaplanan", "Computed")}</th><th>${L("Kârlı işlemler", "Profitable trades")}</th><th>${L("Medyan", "Median")}</th><th>${L("En kötü", "Worst")}</th></tr></thead><tbody>` +
      grp(L("Vadesi program içinde", "Scheduled maturity within program"), X.inside, X.insideMiss) +
      (p.end ? grp(L("Vadesi çıkıştan sonra", "Scheduled maturity after program end"), X.cross, X.crossMiss) : `<tr><td class="l">${L("Vadesi gelmemiş", "Not yet due")}</td><td>${nf(X.pending)}</td><td>–</td><td>–</td><td>–</td><td>–</td></tr>`) +
      `<tr class="dim"><td class="l">${L("Hesaplanamayanlar", "Missing data")}</td><td colspan="5" class="l">${nf(X.insideMiss + X.crossMiss)} ${L("pozisyon", "trades")}: ${nf(X.missRate)} ${L("eksik faiz", "rate gap")}, ${nf(X.missFx)} ${L("eksik kur", "FX gap")}${X.insideMiss + X.crossMiss ? L(" (özete girmez)", " (left out of the summary)") : ""}</td></tr></tbody></table>`;
    return `<div class="pd-wrap"><div class="pd-txt">${esc(t.regime)}${t.controls ? `<br><small class="dim">${L("Sermaye kontrolleri", "Capital controls")}: ${esc(t.controls)}${srcLinks(p)}</small>` : ""}</div>${tbl}<div class="pd-grid">` +
      d(L("Ort. faiz farkı", "Mean differential"), st.carry == null ? "–" : ppt(st.carry, 1)) +
      d(L("Ort. vol.", "Mean vol"), pct(st.vl, 1), esc(st.fxk.t)) +
      d(L("Medyan CVR", "Median CVR"), num(st.cv, 2), st.pegShare > 0.05 ? `${pct(st.pegShare, 0)} ${L("· oynaklığın %0,5’in altında kaldığı ayların payı", "of months below 0.5% volatility")}` : "") +
      d(L("Emsallere göre ortalama faiz farkı", "Mean interest rate spread over peers"), st.prem == null ? "–" : ppt(st.prem, 1), st.premN ? `${L("ort.", "avg.")} ${nf(st.premN, 1)} ${L("üye", "members")}` : "") +
      d(L("Dönem sonu oynaklık sıkışması", "Vol compression (at end)"), st.compEnd == null ? "–" : pct(st.compEnd / 100, 0), st.compMed != null ? `${L("medyan", "median")} ${pct(st.compMed / 100, 0)}` : "") +
      (!CDI_ON ? "" : d(L("CDI (bitişte)", "CDI (at end)"), st.cdiEnd == null ? "–" : num(st.cdiEnd, 0), st.cdiShare == null ? "" : `${pct(st.cdiShare, 0)} ${L("gün eşik üstü", "of days above threshold")}, ${L("en uzun", "longest")} ${nf(st.cdiLong)} ${L("gün", "days")}`)) +
      d(L("Reel değerlenme (program boyunca)", "Real appreciation (over the program)"), st.reerProg == null ? "–" : pct(st.reerProg / 100, 0), st.reerEnd12 != null && st.reerProg != null ? `${fmonth(st.reerTo)}: 12${L("a", "m")} ${pct(st.reerEnd12 / 100, 0)}` : "") +
      d(L("%95 VaR (getiri eşiği)", "95% VaR (return threshold)"), pct(st.var95, 1)) +
      d(L("Son 6 ayda açılanların ortalama getirisi", "Mean return on trades opened in last 6 months"), pct(st.late, 1)) +
      d(L("Kümülatif carry getirisi", "Cumulative carry"), pct(st.cum, 0), `${nf(st.cumMonths)} ${L("ay", "mo")}${st.cum != null && st.cumFrom > dnum(p.start) + 45 ? L(`, ${fmonth(iso(st.cumFrom))}'den`, `, from ${fmonth(iso(st.cumFrom))}`) : ""}`) +
      d(L("Çıkış çevresinde üç aylık kur değişimi", "Three-month FX change around exit"), st.shock == null ? "–" : pct(st.shock, 0), L("pozitif: hedef para değer kaybetti", "positive: target currency depreciated")) +
      `</div></div>`;
  }
  /* Program karşılaştırması (Programlar sekmesi): seçilen gösterge, seçilen programlar; yatay eksen programın başından ay (t = 0),
     her çizgi programın çıkışına kadar (süren program: son veriye kadar); çıkış ✖ krizle, ● düzenli. Kümülatif carry kendi ayrıntılı hesabıyla. */
  S.pcM = safeGet("dzc-progcmp-m") || "cum";
  S.pcScale = safeGet("dzc-progcmp-scale") || "auto";
  S.pcTr = ["raw", "idx", "pct", "diff"].includes(safeGet("dzc-progcmp-tr")) ? safeGet("dzc-progcmp-tr") : "raw";   // değer / t0 = 100 / t0'a göre % / t0'a göre fark
  S.pcAfter = [0, 12, 24].includes(+safeGet("dzc-progcmp-after")) ? +safeGet("dzc-progcmp-after") : 0;   // çizgi çıkışta mı, çıkıştan 12 / 24 ay sonra mı biter
  S.pcSel = null;                                     // program listesi yüklendikten sonra kurulur (renderPcCtl)
  const pcSave = () => { safeSet("dzc-progcmp-m", S.pcM); safeSet("dzc-progcmp-scale", S.pcScale); safeSet("dzc-progcmp-after", String(S.pcAfter)); safeSet("dzc-progcmp-tr", S.pcTr); safeSet("dzc-progcmp-sel", JSON.stringify([...S.pcSel])); };
  const PV_NOTE = {
    diff: ["Hedef faizden marj dâhil fonlama faizinin farkı.", "Target rate less the funding rate including the spread."],
    be: ["O ayın faiz farkı vade boyunca sürerse carry kazancını sıfırlayan değer kaybı.", "Depreciation that would offset carry if that month’s differential lasted for the holding period."],
    premMed: ["Hedef faiz ile emsallerin medyan faizi arasındaki fark. Medyan, hiperenflasyon dönemlerinden ortalamaya göre daha az etkilenir.", "Target rate less the median peer rate. Hyperinflation episodes affect the median less than the mean."],
    prem: ["Hedef faiz ile emsallerin ortalama faizi arasındaki fark.", "Target rate less the mean peer rate."],
    rank: ["%100, aynı aydaki en yüksek faizi gösterir.", "100% marks the highest rate that month."],
    realPrem: ["Reel faiz geçmiş 12 aylık TÜFE’ye göre hesaplanır.", "Real rates use trailing 12-month CPI inflation."],
    infPrem: ["Yıllık TÜFE enflasyonu ile emsallerin medyanı arasındaki fark.", "Year-on-year CPI inflation less the peer median."],
    cvrRel: ["CVR ile emsallerin medyanı arasındaki fark. Oynaklık %0,5’in altındaysa hesaplanmaz.", "CVR less the peer median. Omitted below 0.5% volatility."],
    retRel: ["Ay sonunda açılan işlemlerin vade getirisi ile emsallerin medyanı arasındaki fark.", "Holding-period return on trades opened at month-end, less the peer median."],
    fxRel: ["Pozitif değer, emsallere göre daha fazla değer kaybını gösterir.", "Positive values indicate more depreciation than peers."],
    reerRel: ["Pozitif değer, emsallere göre daha fazla reel değerlenmeyi gösterir.", "Positive values indicate more real appreciation than peers."],
    realDiff: ["Reel faizler geçmiş 12 aylık TÜFE’ye göre hesaplanır. Fonlama marjı dâhil değildir.", "Real rates use trailing 12-month CPI inflation. The funding spread is excluded."],
    infDiff: ["Yıllık TÜFE enflasyonları arasındaki fark.", "Difference between year-on-year CPI inflation rates."],
    cvr12: ["Faiz farkı ve kur oynaklığı katkılarının toplamı.", "Sum of the interest differential and FX volatility contributions."],
    cvrD: ["Pozitif değer, açılan faiz farkının CVR’yi yükselttiğini gösterir.", "Positive values mean a wider differential raises the CVR."],
    cvrV: ["Pozitif değer, düşen kur oynaklığının CVR’yi yükselttiğini gösterir.", "Positive values mean lower FX volatility raises the CVR."],
    emp: ["Pozitif değer para birimi üzerindeki satış baskısını gösterir.", "Positive values indicate selling pressure on the currency."],
    emp3: ["Pozitif değer para birimi üzerindeki satış baskısını gösterir.", "Positive values indicate selling pressure on the currency."],
    emp3v: ["Rezerv değişiminden EUR, JPY ve GBP kurlarının tahmini etkisi çıkarılır.", "The estimated effect of EUR, JPY and GBP moves is removed from the change in reserves."],
    resExImf: ["Altın hariç rezervlerden IMF kredileri ve SDR tahsisatı düşülür. Swap ve diğer resmî borçlar düşülmez.", "Reserves excluding gold less IMF credit and SDR allocations. Swaps and other official debt are not deducted."],
    gap5: ["Son 60 ayın geometrik ortalamasından sapma. Denge kurundan sapma anlamına gelmez.", "Deviation from the geometric mean of the last 60 months. It does not measure deviation from equilibrium."],
    gap10: ["Son 120 ayın geometrik ortalamasından sapma. Denge kurundan sapma anlamına gelmez.", "Deviation from the geometric mean of the last 120 months. It does not measure deviation from equilibrium."],
    gapHP: ["Trend her ay o tarihe kadarki verilerle hesaplanır. Uzun süren değerlenmeyi zamanla içerdiği için sapma daha küçük olabilir. Denge kurundan sapma anlamına gelmez.", "The trend uses data available up to each month. It gradually absorbs long appreciations, so gaps can be smaller. It does not measure deviation from equilibrium."],
    reerPct: ["Daha düşük REER görülen geçmiş ayların payı. En az 60 ay gerekir.", "Share of past months with a lower REER. At least 60 months are required."],
  };
  function renderPcCtl() {
    if (!S.pcSel) S.pcSel = (() => { try { const v = JSON.parse(safeGet("dzc-progcmp-sel") || "null"); return new Set(Array.isArray(v) ? v : S.P.map((p) => p.id)); } catch (_) { return new Set(S.P.map((p) => p.id)); } })();
    if (!PV_METRICS.some((m) => m[0] === S.pcM)) S.pcM = "cum";
    const g = pvGroupOf(S.pcM);
    $("pcCat").innerHTML = PV_GROUPS.map((x) => `<button type="button" role="radio" data-v="${x[0]}" aria-checked="${x === g}">${esc(isEN() ? x[2] : x[1])}</button>`).join("");
    $("pcM").innerHTML = g[3].map((x) => pvOpt(x, S.pcM)).join("");
    $("pcList").innerHTML = S.P.map((p, q) => `<label class="pv-prog"><input type="checkbox" value="${p.id}"${S.pcSel.has(p.id) ? " checked" : ""}>` +
      `<span class="swatch" style="background:${progCol(p, q)};width:12px;height:3px"></span>${esc(pLabel(p))}</label>`).join("");
    setSeg("pcScale", S.pcScale);
    setSeg("pcAfter", String(S.pcAfter));
    setSeg("pcTr", S.pcTr);
  }
  function renderCum(k) {
    renderPcCtl();
    const mt = pvMeta(S.pcM), cum = mt[0] === "cum", lvl = cum || mt[5];
    // t0 = 100 ve % yalnız seviye serilerinde (kümülatif carry, REER, kur, rezerv…); oran serilerinde (enflasyon, faiz, büyüme) fark
    $("pcTr").querySelectorAll('[data-v="idx"],[data-v="pct"]').forEach((b) => { b.disabled = !lvl; b.title = lvl ? "" : L("Oranlarda yalnızca fark gösterilir", "Rates show changes only"); });
    const tr = !lvl && (S.pcTr === "idx" || S.pcTr === "pct") ? "diff" : S.pcTr;
    setSeg("pcTr", tr);
    const gd = $("cumChart"), traces = [], skipped = [];
    // t0 dönüşümü: taban, programın başladığı aydaki değer (yıllık / çeyreklik seride t0'dan sonraki ilk nokta, en geç 12. ay)
    const tf = (v, b) => (v == null ? null : tr === "idx" ? (v / b) * 100 : tr === "pct" ? (v / b - 1) * 100 : tr === "diff" ? v - b : v);
    const aft = S.pcAfter, toTr = aft ? `çıkıştan ${aft} ay sonrasına` : "çıkışına", toEn = aft ? `${aft} months after its exit` : "its exit";
    $("cumTitle").textContent = cum ? L(`Kümülatif carry endeksi, programın başlangıcından ${toTr} (${k.f} fonlama, aylık yenilenen)`, `Cumulative carry index from each program's start to ${toEn} (${k.f} funding, rolled monthly)`)
      : L(`${mt[1]}, programın başlangıcından ${toTr}`, `${mt[2]}, from each program's start to ${toEn}`);
    S.P.forEach((p, q) => {
      if (!S.pcSel.has(p.id)) return;
      const sel = p.id === k.prog, b = pEnd(p), col = progCol(p, q), an = p.start.slice(0, 7);
      const base = { type: "scatter", mode: "lines", name: pLabel(p), line: { color: col, width: sel ? 3 : 1.5 }, opacity: sel || !k.prog ? 1 : 0.8 };
      let xs, ys, endPt = null;
      if (cum) {
        const ci = cumIndex(p, k, aft * 31 + 10);
        if (ci.length < 3) return;
        let endIdx = ci.findIndex((z) => z.d > b);
        if (endIdx < 0 && p.end && b - ci[ci.length - 1].d <= 62) endIdx = ci.length;   // veri çıkıştan birkaç gün önce bitiyorsa son nokta çıkış
        const exM = endIdx > 0 ? ci[endIdx - 1].m : Infinity;
        const keep = ci.filter((z) => z.m <= exM + aft);
        xs = keep.map((z) => z.m); ys = keep.map((z) => Math.max(z.x, 1e-4) * 100);
        if (p.end && endIdx > 0) endPt = [ci[endIdx - 1].m, Math.max(ci[endIdx - 1].x, 1e-4) * 100];
        traces.push(Object.assign(base, { x: xs, y: ys,
          customdata: keep.map((z) => [fmonth(iso(z.d)) + (z.m > exM ? L(" · çıkıştan sonra", " · after exit") : ""), pct(z.x - 1, 1), z.r == null ? L("başlangıç", "start") : pct(z.r, 2), nf(z.m), annualize(z.x - 1, z.d - keep[0].d) == null ? "–" : pct(annualize(z.x - 1, z.d - keep[0].d), 1)]),
          hovertemplate: `<b>${esc(pLabel(p))}</b> · %{customdata[0]}<br>` +
            `${L("Kümülatif getiri", "Cumulative return")}: <b>%{customdata[1]}</b> (%{customdata[3]} ${L("ay", "months")}, ${L("yıllık", "annualised")} %{customdata[4]})<br>` +
            `${L("O ayın getirisi", "That month's return")}: %{customdata[2]} · ${L("endeks", "index")} %{y:.1f}<extra></extra>` }));
      } else {
        const sr = pvSeries({ m: mt[0], c: p.cur, an }, k, 0, S.lastDay);
        const xe = p.end ? evMonths(iso(b), an) : Infinity;
        xs = []; ys = []; const ds = [];
        sr.x.forEach((d, i) => { const x = evMonths(d, an); if (x >= 0 && x <= xe + aft + 0.5 && sr.y[i] != null && isFinite(sr.y[i])) { xs.push(x); ys.push(sr.y[i]); ds.push((sr.f ? perLab(sr.f, d) : fdate(d)) + (x > xe + 0.5 ? L(" · çıkıştan sonra", " · after exit") : "")); } });
        if (!xs.length) return;
        if (p.end) { let q = xs.length - 1; while (q >= 0 && xs[q] > xe + 0.5) q--; if (q >= 0 && xe - xs[q] <= 13) endPt = [xs[q], ys[q]]; }
        traces.push(Object.assign(base, { x: xs, y: ys, customdata: ds,
          hovertemplate: `<b>${esc(pLabel(p))}</b> · %{customdata} (${L("ay", "month")} %{x:.0f})<br>${esc(isEN() ? mt[2] : mt[1])}${tr === "idx" ? " (t0 = 100)" : tr === "pct" ? L(" (başlangıca göre)", " (from start)") : tr === "diff" ? L(" (başlangıca göre fark)", " (change from start)") : ""}: <b>%{y:,.2f}${tr === "pct" ? "%" : tr === "diff" ? (mt[3] === "%" || mt[3] === "pp" ? L(" puan", " pp") : "") : tr === "raw" && mt[3] === "%" ? "%" : mt[3] === "pp" ? L(" puan", " pp") : ""}</b><extra></extra>` }));
      }
      if (tr !== "raw" && xs && xs.length) {
        let q0 = xs.findIndex((x, q) => x >= -0.5 && ys[q] != null);
        const b0 = q0 >= 0 && xs[q0] <= 12.5 ? ys[q0] : null;
        if (b0 == null || ((tr === "idx" || tr === "pct") && b0 <= 0)) { traces.pop(); skipped.push(pLabel(p)); return; }
        for (let q = 0; q < ys.length; q++) ys[q] = tf(ys[q], b0);
        if (endPt) endPt = [endPt[0], tf(endPt[1], b0)];
      }
      if (endPt && aft) {                                // çıkış sonrası: aynı renkte noktalı çizgi (asıl çizgi çıkışta biter, hover ikisinde de)
        const main = traces[traces.length - 1], cut = main.x.findIndex((x) => x > endPt[0]);
        if (cut > 0) {
          const post = Object.assign({}, main, { x: main.x.slice(cut - 1), y: main.y.slice(cut - 1), customdata: main.customdata.slice(cut - 1), showlegend: false,
            line: Object.assign({}, main.line, { dash: "dot" }) });
          Object.assign(main, { x: main.x.slice(0, cut), y: main.y.slice(0, cut), customdata: main.customdata.slice(0, cut) });
          traces.push(post);
        }
      }
      if (endPt) traces.push({ type: "scatter", mode: "markers", x: [endPt[0]], y: [endPt[1]], showlegend: false, hoverinfo: "skip",
        marker: { symbol: p.crisis ? "x" : "circle", size: 10, color: col, line: { width: 2, color: col } } });
    });
    if (!traces.length) return msg(gd, L("Seçili programlar için bu göstergede veri yok.", "No data for this metric in the selected programs."));
    clearMsg(gd);
    const posOnly = traces.every((tr) => tr.y.every((v) => v == null || v > 0));
    const log = S.pcScale === "log" ? posOnly : S.pcScale === "auto" ? cum && (tr === "raw" || tr === "idx") && posOnly : false;
    const yt = tr === "idx" ? L("Endeks (t0 = 100)", "Index (t0 = 100)") : tr === "pct" ? L("Başlangıca göre % değişim", "% change from start")
      : tr === "diff" ? (cum ? L("Başlangıca göre fark (endeks puanı)", "Change from start (index points)") : mt[3] === "%" || mt[3] === "pp" ? L("Başlangıca göre fark (yüzde puan)", "Change from start (pp)") : L("Başlangıca göre fark", "Change from start"))
      : cum ? L("Endeks (başlangıç = 100)", "Index (start = 100)") : pvUnit(mt[0], "raw", k);   // gösterge adı başlıkta; eksende yalnız birim
    const layout = baseLayout(yt + (log ? L(", log ölçek", ", log scale") : ""));
    Object.assign(layout, { hovermode: "closest" });
    layout.xaxis = { title: { text: L("Programın başlangıcından itibaren ay", "Months since program start"), font: { color: css("--muted"), size: 12 } },
      showgrid: true, gridcolor: css("--grid"), griddash: "dot", zeroline: false, rangemode: "tozero" };
    layout.yaxis.type = log ? "log" : "linear"; layout.yaxis.fixedrange = false;
    if (tr === "pct" || (tr === "raw" && mt[3] === "%")) layout.yaxis.ticksuffix = "%";
    layout.legend = { orientation: "v", x: 1.01, xanchor: "left", y: 1, font: { size: 11 } };
    layout.margin.r = narrow() ? 10 : 190;
    layout.shapes = (cum && tr === "raw") || tr === "idx" ? [{ type: "line", xref: "paper", x0: 0, x1: 1, y0: 100, y1: 100, line: { color: css("--ink"), width: 1 } }]
      : [{ type: "line", xref: "paper", x0: 0, x1: 1, y0: 0, y1: 0, line: { color: css("--rule"), width: 1 } }];
    Plotly.react(gd, traces, tidyAnn(layout), plotConfig());
    $("cumNote").textContent = (cum ? L(
      `Endeks, programdan önceki ay sonunda 100’den başlar. Veri eksikse ilk uygun ay kullanılır. Bir aylık işlemler ay sonunda yenilenir. `,
      `The index starts at 100 at the preceding month-end or the first month with data. One-month trades roll at month-end. `)
      : PV_NOTE[mt[0]] ? `${L(...PV_NOTE[mt[0]])} ${pvGroupOf(mt[0])[0] === "em" ? L(`Emsaller üstte seçili diğer para birimleridir. En az ${mt[0] === "rank" ? "üç" : "iki"} emsalin verisi gerekir. `, `Peers are the other currencies selected above. At least ${mt[0] === "rank" ? "three" : "two"} peers need data. `) : ""}`
      : L(`0, programın başladığı aydır. `, `Month 0 marks the start of the program. `)) +
      L(`${aft ? `Çıkıştan sonraki ${aft} ay noktalı çizgiyle gösterilir. ` : ""}✖ Krizle çıkış · ● Düzenli çıkış. Otomatik ölçekte yalnızca kümülatif endeks logaritmiktir.`,
        `${aft ? `Dotted lines cover ${aft} months after exit. ` : ""}✖ Crisis exit · ● Orderly exit. Auto uses a log scale only for the cumulative index.`) + (tr === "raw" ? "" : L(` Baz, başlangıç ayı veya ilk çeyreklik ya da yıllık gözlemdir.`, ` The base is the start month or the first quarterly or annual observation.`))
      + (skipped.length ? L(` t0 değeri olmadığı ya da sıfırın altında olduğu için gösterilmeyen: ${skipped.join(", ")}.`, ` Not shown because t0 is missing or not positive: ${skipped.join(", ")}.`) : "");
  }
  /* REER başlangıç seviyesi: başta = programın başladığı ay, sonda = çıkış ayından önceki ay (çıkıştaki devalüasyon ortalamaya karışmasın).
     Çubuk iki ucu da BAŞLANGIÇTAKİ trende göre ölçer: uzunluğu programdaki reel değerlenme, yeri tarihsel seviyedir. */
  S.rgT = ["gap5", "gap10", "gapHP"].includes(safeGet("dzc-reergap")) ? safeGet("dzc-reergap") : "gap10";
  function renderReerLevel(k) {
    setSeg("rgT", S.rgT);
    const p0 = (v, d = 0) => (v == null || !isFinite(v) ? "–" : pct(v / 100, d)), sm = (s) => (s ? `<br><small class="dim">${s}</small>` : "");
    const srcT = { 1: "BIS", 2: "IMF", 3: L("TÜFE bazlı (USD)", "CPI-based (USD)"), 4: L("TÜFE bazlı (SDR sepeti)", "CPI-based (SDR basket)") };
    const rows = S.P.map((p, q) => {
      const c = p.cur, m0 = S.mOf[dnum(p.start)]; let m1 = p.end ? S.mOf[dnum(p.end)] - 1 : lastDataMonth((m) => reerAt(c, m));
      const tr = reerTrend(c, S.rgT), pc = reerPctl(c), r0 = reerAt(c, m0), r1 = reerAt(c, m1), t0 = tr[m0], t1 = tr[m1], first = MAC(c).reer.findIndex((v) => v != null);
      const e = MAC(c);
      return { p, q, c, m0, m1, r0, r1, g0: t0 && r0 ? (r0 / t0 - 1) * 100 : null, gx: t0 && r1 ? (r1 / t0 - 1) * 100 : null, g1: t1 && r1 ? (r1 / t1 - 1) * 100 : null,
        ap: r0 && r1 ? (r1 / r0 - 1) * 100 : null, pc0: pc[m0], pc1: pc[m1], from: first >= 0 ? S.mIso[first - S.macOff] : null, src: r0 != null ? srcT[e.reerSrc[mIdx(m0)]] : null, n: m0 - (first - S.macOff) };
    });
    const ok = rows.filter((r) => r.g0 != null && r.gx != null), gd = $("rgChart"), names = [...ok].sort((a, b) => a.g0 - b.g0);
    if (!ok.length) msg(gd, L("Bu trend için yeterli veri yok.", "Not enough data for this trend."));
    else {
      clearMsg(gd);
      const traces = [], lab = (r) => pLabel(r.p);
      names.forEach((r) => traces.push({ type: "scatter", mode: "lines", x: [r.g0, r.gx], y: [lab(r), lab(r)], line: { color: progCol(r.p, r.q), width: r.p.id === k.prog ? 6 : 4 }, showlegend: false, hoverinfo: "skip" }));
      const pts = (get, name, marker, txt) => ({ type: "scatter", mode: "markers", name, x: names.map(get), y: names.map(lab), marker, customdata: names.map(txt), hovertemplate: `<b>%{y}</b><br>${name}: <b>%{x:.0f}%</b><br>%{customdata}<extra></extra>` });
      const cols = names.map((r) => progCol(r.p, r.q));
      traces.push(pts((r) => r.g0, L("Başlangıçta", "At start"), { symbol: "circle", size: 11, color: "#fff", line: { width: 2.5, color: cols } }, (r) => `${fmonth(S.mIso[r.m0])} · ${L("tarihsel yüzdelik", "historical percentile")}: ${r.pc0 == null ? "–" : nf(r.pc0, 0)}`));
      traces.push(pts((r) => r.gx, L("Çıkış öncesi", "Before exit"), { symbol: names.map((r) => (r.p.crisis ? "x" : r.p.end ? "circle" : "diamond")), size: 11, color: cols }, (r) => `${fmonth(S.mIso[r.m1])} · ${L("reel değişim", "real change")}: ${p0(r.ap)}`));
      const layout = baseLayout("");
      Object.assign(layout, { hovermode: "closest", dragmode: false, showlegend: false });
      layout.margin = { l: narrow() ? 130 : 210, r: 24, t: 12, b: 58 };
      layout.xaxis = { title: { text: L("Başlangıçtaki trende göre sapma (%)", "Deviation from the trend at the start (%)"), font: { color: css("--muted"), size: 12 } }, ticksuffix: "%", showgrid: true, gridcolor: css("--grid"), griddash: "dot", zeroline: false, fixedrange: true };
      layout.yaxis = { type: "category", categoryarray: names.map(lab), categoryorder: "array", automargin: false, fixedrange: true, ticks: "", showgrid: false };
      layout.shapes = [{ type: "line", yref: "paper", x0: 0, x1: 0, y0: 0, y1: 1, line: { color: css("--ink"), width: 1.2 } }];
      const H = `${names.length * 32 + 80}px`; if (gd.style.height !== H) gd.style.height = H;
      Plotly.react(gd, traces, layout, plotConfig()); Plotly.Plots.resize(gd);
    }
    const lvl = (v) => (v == null ? "" : v < 25 ? L("düşük", "low") : v > 75 ? L("yüksek", "high") : L("orta", "middle"));
    const H = [L("Program", "Program"), L("Başlangıçta tarihsel yüzdelik", "Historical percentile at start"), L("Başlangıçta trendden sapma", "Deviation from trend at start"), L("Program boyunca reel değişim", "Real change during the program"),
      L("Çıkış öncesi, başlangıçtaki trende göre", "Before exit, against the trend at start"), L("Çıkış öncesi, güncel trende göre", "Before exit, against the current trend"), L("Çıkış öncesi yüzdelik", "Percentile before exit")];
    let h = `<thead><tr>${H.map((x, i) => `<th class="${i ? "" : "l"}">${x}</th>`).join("")}</tr></thead><tbody>`;
    const td = (v, s, strong) => `<td class="${v == null ? "dim" : ""}">${strong && v != null ? `<b>${p0(v)}</b>` : p0(v)}${s || ""}</td>`;
    for (const r of rows) h += `<tr class="${r.p.id === k.prog ? "sel" : ""}"><td class="l"><b>${esc(pLabel(r.p))}</b> <span class="tag ${r.p.crisis ? "crisis" : r.p.end ? "ok" : "on"}">${esc(r.p[isEN() ? "en" : "tr"].outcome)}</span></td>` +
      `<td class="${r.pc0 == null ? "dim" : ""}">${r.pc0 == null ? L("yetersiz veri", "insufficient data") : `<b>${nf(r.pc0, 0)}</b> · ${lvl(r.pc0)}`}${sm(r.from && r.n > 0 ? `${r.from.slice(0, 4)}–${fmonth(S.mIso[r.m0])}${r.src ? ` · ${r.src}` : ""}` : "")}</td>` +
      td(r.g0, "", true) + td(r.ap, r.ap == null ? "" : sm(`${fmonth(S.mIso[r.m0])} → ${fmonth(S.mIso[r.m1])}`)) + td(r.gx, "", true) + td(r.g1) + `<td>${r.pc1 == null ? "–" : `${nf(r.pc1, 0)} · ${lvl(r.pc1)}`}</td></tr>`;
    $("rgTable").innerHTML = h + "</tbody>";
    const miss = rows.filter((r) => r.g0 == null).map((r) => pLabel(r.p));
    $("rgMiss").textContent = miss.length ? L(`Yeterli geçmiş veri olmadığı için ${miss.join(" ve ")} gösterilmez.`, `${miss.join(" and ")} are omitted for lack of historical data.`) : "";
  }
  function bindProgCmp() {
    $("rgT").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; S.rgT = b.dataset.v; safeSet("dzc-reergap", S.rgT); renderReerLevel(cfg()); });
    $("pcCat").addEventListener("click", (e) => {           // kategoride en son bakılan gösterge, yoksa ilki
      const b = e.target.closest("button"); if (!b) return;
      S.pcLast = S.pcLast || {}; S.pcLast[pvGroupOf(S.pcM)[0]] = S.pcM;
      S.pcM = S.pcLast[b.dataset.v] || PV_GROUPS.find((g) => g[0] === b.dataset.v)[3][0]; pcSave(); renderCum(cfg());
    });
    $("pcM").addEventListener("change", (e) => { S.pcM = e.target.value; pcSave(); renderCum(cfg()); });
    $("pcList").addEventListener("change", (e) => { const v = e.target.value; if (e.target.checked) S.pcSel.add(v); else S.pcSel.delete(v); pcSave(); renderCum(cfg()); });
    $("pcAll").addEventListener("click", () => { S.pcSel = new Set(S.P.map((p) => p.id)); pcSave(); renderCum(cfg()); });
    $("pcNone").addEventListener("click", () => { S.pcSel = new Set(); pcSave(); renderCum(cfg()); });
    $("pcTr").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; S.pcTr = b.dataset.v; pcSave(); renderCum(cfg()); });
    $("pcAfter").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; S.pcAfter = +b.dataset.v; pcSave(); renderCum(cfg()); });
    $("pcScale").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; S.pcScale = b.dataset.v; pcSave(); renderCum(cfg()); });
  }

  // ── Kapsam tablosu ────────────────────────────────────────────────────
  function renderCoverage() {
    const span = (arr, toIso) => { let a = -1, b = -1, n = 0; arr.forEach((v, i) => { if (v != null) { if (a < 0) a = i; b = i; n++; } }); return a < 0 ? null : [toIso(a), toIso(b), n]; };
    let h = `<thead><tr><th class="l">${L("Para birimi", "Currency")}</th><th>${L("Faiz (ay)", "Rate (months)")}</th><th>${L("Vekil faiz (ay)", "Proxy rate (months)")}</th><th>${L("Günlük kur", "Daily FX")}</th><th>${L("Yalnız aylık ortalama kur", "Monthly-average FX only")}</th></tr></thead><tbody>`;
    for (const c of [...TARGETS, ...FUND]) {
      const r = span(S.R.cur[c].rate, (i) => S.mIso[i].slice(0, 7)), px = S.R.cur[c].proxy ? span(S.R.cur[c].proxy, (i) => S.mIso[i].slice(0, 7)) : null;
      const fx = c === "USD" ? null : span(S.FX[c], (i) => S.days[i]);
      const avg = c === "USD" ? [] : S.M.avg[c] || [];
      h += `<tr><td class="l"><b>${c}</b> <span class="dim">${esc(nm(c))}</span></td><td>${r ? `${r[0]} – ${r[1]} (${nf(r[2])})` : "–"}</td><td>${px ? `${px[0]} – ${px[1]} (${nf(px[2])})` : "–"}</td>` +
        `<td>${c === "USD" ? L("baz", "base") : fx ? `${fdate(iso(fx[0]))} – ${fdate(iso(fx[1]))}` : "–"}</td><td>${avg.length ? `${S.mIso[avg[0]].slice(0, 7)} – ${S.mIso[avg[avg.length - 1]].slice(0, 7)}` : "–"}</td></tr>`;
    }
    $("covTable").innerHTML = h + "</tbody>";
  }

  // ── Kontroller ────────────────────────────────────────────────────────
  function fillSelects() {
    const k0 = { prog: $("prog").value, c: $("target").value, f: $("fund").value };
    $("prog").innerHTML = `<option value="">${L("— Program seçilmedi —", "— No program —")}</option>` +
      S.P.map((p) => `<option value="${p.id}">${esc(pLabel(p))} · ${p.cur}</option>`).join("");
    $("target").innerHTML = TARGETS.map((c) => `<option value="${c}">${c} · ${esc(nm(c))}</option>`).join("");
    $("fund").innerHTML = FUND.map((c) => `<option value="${c}">${c} · ${esc(nm(c))}</option>`).join("");
    $("prog").value = k0.prog || ""; $("target").value = k0.c || "TRY"; $("fund").value = k0.f || "USD";
  }
  function buildChecks() {
    $("curChecks").innerHTML = TARGETS.map((c) =>
      `<label id="lb_${c}" title="${esc(nm(c))}"><input type="checkbox" id="ck_${c}" checked> <span class="swatch" style="background:${COLOR[c]}"></span>${flag(c)}${c}</label>`).join("");
    for (const c of TARGETS) $("ck_" + c).addEventListener("change", renderAll);
  }
  function markTarget(k) { for (const c of TARGETS) { const l = $("lb_" + c); if (l) { l.classList.toggle("tgt", c === k.c); l.title = nm(c); } } }
  function selectProgram(id) {
    $("prog").value = id;
    const p = progById(id);
    if (p) {
      $("target").value = p.cur;
      const k = cfg();
      setSeg("freqSeg", coverage(p, k).daily ? "d" : "m");
      S.range = null;                              // varsayılan görünüm hep tüm dönem (kullanıcı isteği, 2026-12-14); program düğmesi daraltır
      $("cStart").value = p.start;                 // hesaplama programın başlangıcından
      setHeatMonth(p.end ? S.mOf[dnum(p.end) - 1] : lastMonth());
    }
    renderAll();
  }
  function setTab(t) {
    S.tab = t;
    if (t !== "risk") stopPlay();
    $("cursCtl").hidden = !["risk", "programlar", "cdi", "pivot"].includes(t);
    for (const a of $("tabs").querySelectorAll("a")) { if (a.dataset.tab === t) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); }
    for (const id of TABS) $("tab-" + id).hidden = id !== t;
    if (location.hash !== "#" + t) history.replaceState(null, "", "#" + t);
    renderAll();
    window.dispatchEvent(new Event("resize"));
  }
  function renderAll() {
    if (!S.R) return;
    const k = cfg();
    syncInputs(k);
    markTarget(k);
    renderProgNote(k);
    if (S.tab === "getiri") { renderCalc(k); renderMain(k); renderRates(k); renderFx(k); }
    else if (S.tab === "risk") { renderHeat(k); renderCvr(k); renderDec(k); renderEmp(k); renderPrem(k); renderVol(k); renderComp(k); renderBe(k); renderTail(k); }
    else if (S.tab === "cdi" && CDI_ON) renderCdi(k);
    else if (S.tab === "pivot") renderPivot(k);
    else if (S.tab === "makro") renderMakro(k);
    else if (S.tab === "programlar") renderPrograms(k);
    else renderCoverage();
  }
  function applyLanguage() {
    document.documentElement.lang = LANG;
    $("langBtn").textContent = isEN() ? "Türkçe" : "English";
    document.title = L("Dezenflasyon Programlarında Carry Trade", "Carry Trades in Disinflation Programs");
    if (S.R) {
      fillSelects();
      $("metaLine").textContent = L(
        `Faiz ${S.mIso[0].slice(0, 7)}–${S.mIso[S.R.n - 1].slice(0, 7)} · Kur ${fdate(iso(S.days[0]))}–${fdate(iso(S.lastDay))}`,
        `Rates ${S.mIso[0].slice(0, 7)}–${S.mIso[S.R.n - 1].slice(0, 7)} · FX ${fdate(iso(S.days[0]))}–${fdate(iso(S.lastDay))}`);
    }
  }
  function bind() {
    $("langBtn").addEventListener("click", () => { LANG = isEN() ? "tr" : "en"; safeSet("dzc-lang", LANG); applyLanguage(); renderAll(); });
    for (const a of $("tabs").querySelectorAll("a")) a.addEventListener("click", (e) => { e.preventDefault(); setTab(a.dataset.tab); });
    $("prog").addEventListener("change", () => { if ($("prog").value) selectProgram($("prog").value); else renderAll(); });
    $("target").addEventListener("change", () => {
      const p = progById($("prog").value);
      if (p && p.cur !== $("target").value) $("prog").value = "";
      S.range = null; $("cStart").value = ""; renderAll();
    });
    for (const id of ["fund", "margin", "useProxy"]) $(id).addEventListener("change", renderAll);
    const debounce = (fn) => { let t = null; return () => { clearTimeout(t); t = setTimeout(fn, 400); }; };
    $("days").addEventListener("input", debounce(renderAll));
    for (const id of ["freqSeg", "annSeg", "convSeg", "winSeg", "tailAnnSeg", "cdiVer", "cdiBasket"]) $(id).addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return; setSeg(id, b.dataset.v); renderAll();
    });
    const onDate = () => {
      const a = $("dFrom").value, b = $("dTo").value;
      if (a && b) { S.range = [dnum(a), dnum(b)]; S.range = S.tab === "pivot" ? minSpan(S.range) : range(cfg()); renderAll(); }
    };
    $("dFrom").addEventListener("change", onDate); $("dTo").addEventListener("change", onDate);
    $("dAll").addEventListener("click", () => { S.range = null; renderAll(); });
    $("dProg").addEventListener("click", () => { const p = progById($("prog").value); if (p) { S.range = progRange(p); renderAll(); } });
    const calcThenMark = () => { renderCalc(cfg()); renderMain(cfg()); };
    $("cStart").addEventListener("change", calcThenMark);
    $("cDays").addEventListener("input", debounce(calcThenMark));
    $("cAmount").addEventListener("input", debounce(() => renderCalc(cfg())));
    $("dlMain").addEventListener("click", dlMain);
    $("dlCalc").addEventListener("click", dlCalc);
    $("dlCdi").addEventListener("click", dlCdi);
    bindPivot();
    // ayar çubuğu yapışınca (geniş ekran) tek satıra iner: etiketler, para birimi bayrakları ve faiz varsayımları gizlenir.
    // Altındaki içerik zıplamasın diye kaybolan yükseklik alt boşluk olarak korunur.
    {
      const ctl = document.querySelector(".controls"), sen = $("ctlSentinel");
      if (ctl && sen && "IntersectionObserver" in window) new IntersectionObserver(([e]) => {
        const stuck = !e.isIntersecting && e.boundingClientRect.top < 0 && matchMedia("(min-width: 900px)").matches;
        if (stuck === ctl.classList.contains("stuck")) return;
        if (stuck) { const full = ctl.offsetHeight; ctl.classList.add("stuck"); ctl.style.marginBottom = Math.max(0, full - ctl.offsetHeight) + "px"; }
        else { ctl.classList.remove("stuck"); ctl.style.marginBottom = ""; }
      }).observe(sen);
    }
    bindProgCmp();
    bindEmp();
    $("mkFreq").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; S.mkFreq = b.dataset.v; renderAll(); });
    $("mkGoldBox").addEventListener("toggle", () => { if ($("mkGoldBox").open && $("mkGold").data) Plotly.Plots.resize($("mkGold")); });   // kapalıyken çizilen grafik açılınca genişliğe otursun
    $("mkCaUnit").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; S.mkCaUnit = b.dataset.v; renderAll(); });
    $("lagSeg").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; S.lagMul = +b.dataset.v; safeSet("dzc-lagmul", String(S.lagMul)); renderAll(); });
    $("dateSeg").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; S.dateMode = b.dataset.v; renderAll(); });
    for (const id of ["cdiWin", "cdiPool"]) $(id).addEventListener("change", renderAll);
    for (const id of ["cdiWc", "cdiWv", "cdiWp", "cdiHi", "cdiEx", "cdiVolN", "cdiCov"]) $(id).addEventListener("input", debounce(renderAll));
    let raf = 0;
    $("hmSlider").addEventListener("input", () => {
      if (raf) return;
      raf = requestAnimationFrame(() => { raf = 0; $("hmDate").value = S.mIso[+$("hmSlider").value].slice(0, 7); renderHeat(cfg()); });
    });
    $("hmDate").addEventListener("change", () => {
      const v = $("hmDate").value;
      if (!v) return;
      const m = S.mIso.findIndex((s) => s.slice(0, 7) === v);
      if (m >= 0) { stopPlay(); setHeatMonth(m); renderHeat(cfg()); }
    });
    $("hmPlay").addEventListener("click", () => (S.play ? stopPlay() : startPlay()));
    buildChecks();
    $("ckAll").addEventListener("click", () => { for (const c of TARGETS) $("ck_" + c).checked = true; renderAll(); });
    $("ckNone").addEventListener("click", () => { for (const c of TARGETS) $("ck_" + c).checked = false; renderAll(); });
    window.addEventListener("hashchange", () => { const t = location.hash.slice(1); if (TABS.includes(t) && t !== S.tab) setTab(t); });
  }

  async function init() {
    applyLanguage();
    bind();
    try {
      const get = (u) => fetch(u, { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error(u + " " + r.status); return r.json(); });
      const all = [...TARGETS, ...FUND.filter((c) => c !== "USD")];
      const [days, M, R, PR, MAC, ...fx] = await Promise.all([get("data/days.json"), get("data/fx_m.json"), get("data/rates.json"), get("data/programs.json"), get("data/macro.json"),
        ...all.map((c) => get(`data/fx_d/${c}.json`))]);
      S.days = days; S.M = M; S.R = R; S.P = PR.programs; S.FX = {}; S.MAC = MAC;
      try { S.FXP = (await get("data/fx_paths.json")).paths || []; } catch (_) { S.FXP = []; }   // ilan edilen kur patikaları (isteğe bağlı)
      S.macOff = 0;   // macro.json, rates.json ile aynı aydan başlar
      all.forEach((c, i) => { S.FX[c] = fx[i]; });
      S.lastDay = Math.max(days[days.length - 1], M.days[M.days.length - 1]);
      buildCalendar();
      S.lastDay = Math.min(S.lastDay, S.ND);
      $("hmSlider").max = lastMonth();
      $("hmDate").min = S.mIso[0].slice(0, 7); $("hmDate").max = S.mIso[lastMonth()].slice(0, 7);
      setHeatMonth(lastMonth());
      registerLocale();
      applyLanguage();
      const t = location.hash.slice(1);
      if (TABS.includes(t)) S.tab = t;
      const startProg = params.get("p") || "TRY-2023";
      if (progById(startProg)) selectProgram(startProg);
      setTab(S.tab);
    } catch (e) {
      console.error(e);
      $("metaLine").textContent = L("Veri yüklenemedi: ", "Data could not be loaded: ") + e.message;
    }
  }
  init();
})();
