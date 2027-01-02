/* Dezenflasyon programlarında unhedged carry
 * Veri: data/days.json, data/fx_d/<CUR>.json (BIS günlük, USD başına), data/fx_m.json (ay sonu),
 *       data/rates.json (aylık % yıllık), data/programs.json (elle düzenlenir). Üretici: scripts/build_data.py
 *
 * Hesap günlük TRY carry sitesiyle aynı (app.js position, risk.js mtm/cvr/breakeven/tailRows):
 *   R = S(t0)/S(t1) · I_C(t1)/I_C(t0) − I_F(t1)/I_F(t0)
 * Tek fark: faizler aylık. Her takvim günü, içinde bulunduğu ayın faiziyle büyür:
 *   basit yıllık   I(d+1) = I(d) · (1 + r / (100·B))
 *   efektif yıllık I(d+1) = I(d) · (1 + r/100)^(1/365)
 * Faiz olmayan günler endekste "boşluk" sayılır; boşluk içeren işlem hesaplanmaz.
 */
(() => {
  "use strict";
  // ── Dil ───────────────────────────────────────────────────────────────
  const params = new URLSearchParams(location.search);
  const safeGet = (k) => { try { return localStorage.getItem(k); } catch (_) { return null; } };
  const safeSet = (k, v) => { try { localStorage.setItem(k, v); } catch (_) { /* gizli mod */ } };
  let LANG = (params.get("lang") || safeGet("dzc-lang") || "en") === "tr" ? "tr" : "en";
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
  /* Pay (0–1): %100 ve %0 yalnızca tam değerlerde yazılır */
  const share = (x) => (x == null || !isFinite(x) ? "–" : x > 0 && x < 1 && (x >= 0.995 || x < 0.005) ? pct(x >= 0.995 ? Math.min(x, 0.999) : Math.max(x, 0.001), 1) : pct(x, 0));
  const ppt = (x, d = 1) => (x == null || !isFinite(x)) ? "–" : (x < 0 ? "−" : "") + nf(Math.abs(x), d) + L(" puan", " pp");
  const num = (x, d = 2) => (x == null || !isFinite(x)) ? "–" : (x < 0 ? "−" : "") + nf(Math.abs(x), d);
  const rateTxt = (r) => (r == null || !isFinite(r)) ? "–" : pct(r / 100, Math.abs(r) >= 100 ? 0 : 2);
  const LOC = () => (isEN() ? "en-US" : "tr-TR"), SUP = (n) => String(n).replace(/./g, (c) => ({ "-": "⁻" }[c] || "⁰¹²³⁴⁵⁶⁷⁸⁹"[+c]));
  /* 1'den küçük değerler dört anlamlı basamakla; 0,0001'in altında (paradan sıfır atılan ülkeler) 10'un kuvvetiyle */
  const small = (x) => { if (x === 0) return "0"; const a = Math.abs(x); if (a >= 1e-4) return x.toLocaleString(LOC(), { maximumSignificantDigits: 4, minimumSignificantDigits: 4 }); const e = Math.floor(Math.log10(a)); return `${nf(x / 10 ** e, 3)} × 10${SUP(e)}`; };
  const fxTxt = (x) => (x == null || !isFinite(x)) ? "–" : x >= 1000 ? nf(x, 0) : x >= 1 ? nf(x, 4) : small(x);
  const balTxt = (x) => (x == null || !isFinite(x)) ? "–" : Math.abs(x) >= 1000 ? nf(x) : Math.abs(x) >= 1 ? nf(x, 2) : small(x);
  const cls = (x) => (x == null || !isFinite(x) ? "" : x < 0 ? "neg" : x > 0 ? "pos" : "");
  const esc = (s) => String(s).replace(/[&<>"]/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[m]));
  const EPOCH = Date.UTC(1957, 0, 1);
  const iso = (d) => new Date(EPOCH + d * 864e5).toISOString().slice(0, 10);
  const dnum = (s) => Math.round((Date.parse(s.slice(0, 10)) - EPOCH) / 864e5);
  const fdate = (s) => !s ? "–" : isEN()
    ? +s.slice(8, 10) + " " + MONTHS_EN[+s.slice(5, 7) - 1] + " " + s.slice(0, 4)
    : s.slice(8, 10) + "." + s.slice(5, 7) + "." + s.slice(0, 4);
  const fmonth = (s) => (isEN() ? MONTHS_EN : MONTHS_TR)[+s.slice(5, 7) - 1] + " " + s.slice(0, 4);
  /* Zarar borcu aşarsa (R < −%100) yıllık getiri tanımsızdır: negatif sayının kesirli kuvveti alınamaz */
  const annualize = (r, n, N = 365) => (r == null || n <= 0 || 1 + r < 0) ? null : Math.pow(1 + r, N / n) - 1;
  const x100 = (v) => (v == null ? null : v * 100);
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
  const CTRY = { TRY: ["Türkiye", "Türkiye"], ARS: ["Arjantin", "Argentina"], BRL: ["Brezilya", "Brazil"], CLP: ["Şili", "Chile"], COP: ["Kolombiya", "Colombia"], HUF: ["Macaristan", "Hungary"], IDR: ["Endonezya", "Indonesia"],
    ILS: ["İsrail", "Israel"], INR: ["Hindistan", "India"], MXN: ["Meksika", "Mexico"], PLN: ["Polonya", "Poland"], RUB: ["Rusya", "Russia"], UYU: ["Uruguay", "Uruguay"], ZAR: ["Güney Afrika", "South Africa"] };
  const cn = (c) => (CTRY[c] ? CTRY[c][isEN() ? 1 : 0] : c);
  const nm = (c) => (NAME[c] ? NAME[c][isEN() ? 1 : 0] : c);
  /* Gün esası (ACT/360 ya da ACT/365); m: ay sırası. IDR: Mart 2017'den INDONIA (ACT/360), önceki IMF serisinin esası doğrulanamadığı için 365 */
  const BASIS = { USD: 360, EUR: 360, CHF: 360, FRF: 360, NLG: 360, MXN: 360, HUF: 360 };
  const basis = (c, m) => (c === "IDR" && S.mIso[m] >= "2017-03" ? 360 : BASIS[c] || 365);
  // Renk ve bayraklar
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
  /* Program renkleri */
  const PROG_COL = { "TRY-2023": "#e30a17", "CLP-1978": "#bcbd22" };
  const progCol = (p, q) => p.np ? COLOR[p.cur] : PROG_COL[p.id] || PCOL[q % PCOL.length];

  /* Faiz verisi: day = günlük (TRY: TCMB gecelik borçlanma, BRL: Selic, ARS: bankalararası faiz, öbürleri aylık);
     mon = aylık seri, ay boyunca sabit; tlref = TRY'de piyasa faizi (2011'den BIST gecelik repo, 2019'dan TLREF), gerisi day.
     Seçim yalnız Getiri ve Risk'tedir, öbür sekmeler day kullanır. Her seçimin önbelleği ayrıdır. */
  const S = { _c: { day: {}, mon: {}, tlref: {} }, tryRate: "day", get cache() { return this._c[tryMode()]; },
    ranges: {}, get range() { return this.ranges[this.tab] || null; }, set range(v) { this.ranges[this.tab] = v; },      // tarih aralığı her sekmede ayrı
    tab: "getiri", syncing: false, shOff: new Set() };
  /* CDI şimdilik kapalı. Kod duruyor; açmak için true yapın:
     sekme, Programlar ayrıntısındaki CDI, Karşılaştırma'daki CDI göstergesi ve "aynı program ayı" tablosundaki CDI sütunu geri gelir. */
  const CDI_ON = false;
  const TABS = ["getiri", "risk", ...(CDI_ON ? ["cdi"] : []), "makro", "olay", "programlar", "yontem"];
  const PEG = 0.005;   // yıllık σ %0,5'in altında: kur fiilen sabit, CVR tanımsız (oran sonsuza gider)

  // ── Arayüz durumu ─────────────────────────────────────────────────────
  const segVal = (id) => document.querySelector(`#${id} [aria-checked=true]`).dataset.v;
  const setSeg = (id, v) => { for (const b of $(id).querySelectorAll("button")) b.setAttribute("aria-checked", String(b.dataset.v === v)); };
  /* Karşılaştırma sekmesinde üst panel yok: fonlama kutudan seçilir, öbürleri varsayılan değerde sabit.
     Makro yalnız ülke ve tarihe bağlıdır: orada görünmeyen ayarlar (fonlama, vade, marj, kur sıklığı) sonucu değiştirmesin */
  const cfg = () => Object.assign({
    prog: $("prog").value, c: $("target").value, f: $("fund").value,
    n: Math.max(1, Math.min(3650, Math.round(parseFloat($("days").value) || 91))),
    bps: parseInt($("margin").value, 10) || 0,
    freq: segVal("freqSeg"), ann: segVal("annSeg") === "ann", conv: segVal("convSeg"), proxy: $("useProxy").checked,
    win: parseInt(segVal("winSeg"), 10) || 91,
  }, S.tab === "makro" ? { f: "USD", ann: false, bps: 0, freq: "m", proxy: true } : S.tab === "olay" ? { n: 365, ann: false, bps: 0, freq: "d", conv: "mix", proxy: true, win: 91 } : S.tab === "programlar" ? { ann: false, bps: 0, freq: "d", conv: "mix", proxy: true, win: 91 } : null);
  const chosen = () => S.tab === "olay" || S.tab === "programlar" ? TARGETS.slice() : TARGETS.filter((c) => { const x = $("ck_" + c); return x && x.checked; });
  /* Risk grafiklerinde çizilecekler: hedef her zaman başta, sonra seçili olanlar */
  const riskCurs = (k) => [k.c, ...chosen().filter((c) => c !== k.c)];
  const progById = (id) => S.P.find((p) => p.id === id) || null;
  const pEnd = (p) => (p.end ? dnum(p.end) : S.lastDay);
  const pLabel = (p) => p.np ? cn(p.cur) : p.m0 != null ? `${p[isEN() ? "en" : "tr"].country}, ${fmonth(S.mIso[p.m0])}` : `${p[isEN() ? "en" : "tr"].country} ${p.start.slice(0, 4)}–${p.end ? p.end.slice(0, 4) : L("bugün", "present")}`;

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
  /* k ayının faizi (yıllık %) ve alternatif seriden gelip gelmediği */
  const tryMode = () => (S.tab === "getiri" || S.tab === "risk" ? S.tryRate : "day");
  /* TRY'nin d günündeki faizi (yıllık %); günlük veri yoksa null */
  const tryDay = (d) => { const D = S.TRYD, q = tryMode(); if (!D || q === "mon") return null; const t = q === "tlref" ? D.tlref[d] : NaN; return !isNaN(t) ? t : isNaN(D.on[d]) ? null : D.on[d]; };
  function loadTryDaily(J) {
    const f = (rows) => { const a = new Float64Array(S.ND).fill(NaN); let j = -1; for (let d = dnum(rows[0][0]); d < S.ND; d++) { while (j + 1 < rows.length && dnum(rows[j + 1][0]) <= d) j++; a[d] = rows[j][1] ?? NaN; } return a; };
    S.TRYD = { on: f(J.on), tlref: f(J.tlref), d0: dnum(J.tlref[0][0]) };
    // TLREF'in aylık ortalaması (grafik, faiz farkı ve CVR için)
    S.TRYD.tlP = new Set();                              // piyasa faizi boşluğu olan aylar (TCMB borçlanma faiziyle tamamlanır)
    S.TRYD.tlM = S.mIso.map((_, k) => { let s = 0, n = 0; for (let d = S.mStart[k]; d < S.mStart[k + 1] && d < S.ND; d++) { const g = tlGap(d), v = g ? S.TRYD.on[d] : S.TRYD.tlref[d]; if (isNaN(v)) return null; if (g) S.TRYD.tlP.add(k); s += v; n++; } return n ? s / n : null; });
  }
  const tlGap = (d) => d >= S.TRYD.d0 && isNaN(S.TRYD.tlref[d]);
  /* daily_rates.json → gecelik Selic. lg: faiz yayımlandığı iş gününe yazılır, iş günü olmayan günlerde sıfırdır; an: yıllık efektif oran (252 iş günü) */
  function loadDaily(J) {
    const lg = new Float64Array(S.ND).fill(NaN), an = new Float64Array(S.ND).fill(NaN), Q = J.selic;
    for (let q = 0; q < Q.length; q++) {
      const a = dnum(Q[q][0]), b = q + 1 < Q.length ? dnum(Q[q + 1][0]) : S.ND, l = Math.log1p(Q[q][1] / 100);
      for (let d = a; d < b && d < S.ND; d++) { lg[d] = d === a ? l : 0; an[d] = Math.expm1(252 * l) * 100; }
    }
    S.SEL = { lg, an };
    // Arjantin: bankalararası faiz (yıllık %, basit); px: işlem yapılmayan günlerde mevduat faizi
    const r = new Float64Array(S.ND).fill(NaN), px = new Uint8Array(S.ND), A = J.ars;
    for (let q = 0; q < A.length; q++) for (let d = dnum(A[q][0]), e = q + 1 < A.length ? dnum(A[q + 1][0]) : S.ND; d < e && d < S.ND; d++) { r[d] = A[q][1]; px[d] = A[q][2]; }
    S.ARSD = { r, px };
  }
  /* d gününün faizi (yıllık %); günlük veri kullanılmıyorsa null. Selic yalnızca efektif esasta günlük işler */
  function dayRate(c, d, k) {
    if (c === "TRY") return tryMode() === "tlref" && S.TRYD && tlGap(d) && !k.proxy ? null : tryDay(d);
    if (c === "ARS") return !S.ARSD || tryMode() === "mon" || !(d < S.ND) || isNaN(S.ARSD.r[d]) || (S.ARSD.px[d] && !k.proxy) ? null : S.ARSD.r[d];
    if (c !== "BRL" || !S.SEL || tryMode() === "mon" || !(d < S.ND) || isNaN(S.SEL.an[d])) return null;
    return convFor(c, false, k.conv, S.mOf[d]) === "eff" ? S.SEL.an[d] : null;
  }
  function rateM(c, k, proxy) {
    if (c === "TRY" && S.TRYD && tryMode() === "tlref" && S.TRYD.tlM[k] != null) { const p = S.TRYD.tlP.has(k); return p && !proxy ? [null, false] : [S.TRYD.tlM[k], p]; }
    const e = S.R.cur[c];
    const v = e.rate[k];
    if (v != null) return [v, false];
    if (proxy && e.proxy && e.proxy[k] != null) return [e.proxy[k], true];
    return [null, false];
  }
  /* Kotasyon esası kaynağa göre belirlenir ("kaynağa göre" ayarı, varsayılan).
     Efektif yıllık sayılan kaynaklar ve dönemleri; aylık enflasyonla sınandı (KONTROL_RAPORU):
       BRL Selic: Brezilya kotasyonu efektif yıllıktır (tüm dönem).
       ARS IMF IFS para piyasası 1991-03'e kadar: aylık faizin bileşik yıllığı (basit sayılırsa reel faiz yıllık %101, bileşikte %9).
       ILS hazine bonosu (IFS): bileşik yıllık (1984–85'te basit sayılırsa aylık reel %23, bileşikte %0,2).
       COP TIB: efektif yıllık (Banco de la República, "tasa efectiva anual"; aylık ortalaması IMF serisiyle aynı).
       UYU mevduat vekili (IMF): efektif yıllık (BCU kotasyonu; basit sayılırsa reel yıllık %50, bileşikte %21).
     Diğer bütün seriler basit yıllık (TRY, MXN, RUB'da basit yorumun reel faizi dönemin bilinen düzeyiyle uyumlu). */
  const EFF_SRC = { BRL: { rate: [null, null] }, COP: { rate: [null, null] }, ARS: { rate: [null, "1991-03"] }, ILS: { proxy: [null, null] }, UYU: { proxy: [null, null] } };
  const effBySource = (c, m, px) => {
    const e = EFF_SRC[c] && EFF_SRC[c][px ? "proxy" : "rate"];
    if (!e || m == null || m < 0) return !!e && !e[0] && !e[1];
    const d = S.mIso[m].slice(0, 7);
    return (!e[0] || d >= e[0]) && (!e[1] || d <= e[1]);
  };
  /* "forced": bileşik yıllık yayımlanan faiz kullanıcı seçimiyle basit yıllık sayılıyor. %100'ün üstünde geçersizdir, faiz yeniden bileşiklenir (NaN) */
  const convFor = (c, px, conv, m) => (conv === "mix" ? (effBySource(c, m, px) ? "eff" : "simple") : conv === "simple" && effBySource(c, m, px) ? "forced" : conv);
  const badConv = (r, conv) => conv === "forced" && r > 100;
  const isEff = (c, r, conv) => conv === "eff";
  const dayLog = (c, r, conv, m) => (badConv(r, conv) ? NaN : isEff(c, r, conv) ? Math.log1p(r / 100) / 365 : Math.log1p(r / 100 / basis(c, m)));
  /* Sürekli bileşik ACT/365 (yüzde): CVR'nin pay kısmı */
  const ccRate = (c, r, conv, m) => (badConv(r, conv) ? NaN : isEff(c, r, conv) ? 100 * Math.log1p(r / 100) : 100 * 365 * Math.log1p(r / 100 / basis(c, m)));
  /* Takvim günü birikim endeksi (log), boşluk sayacı ve alternatif faizli gün sayacı */
  function accr(c, bps, k) {
    const key = `a|${c}|${bps}|${k.conv}|${k.proxy}`;
    if (S.cache[key]) return S.cache[key];
    const N = S.ND, Lg = new Float64Array(N + 1), G = new Int32Array(N + 1), PX = new Int32Array(N + 1), BD = new Int32Array(N + 1);   // BD: geçersiz faiz günleri
    let lastK = -2, step = 0, ok = false, px = false, bd = false;
    const daily = c === "TRY" || c === "BRL" || c === "ARS";
    for (let d = 0; d < N; d++) {
      const m = S.mOf[d];
      if (m !== lastK) {
        lastK = m;
        const [r, p] = m < 0 ? [null, false] : rateM(c, m, k.proxy);
        ok = r != null && isFinite(r);
        px = p; bd = false;
        if (ok) { const rr = r + bps / 100; step = dayLog(c, rr, convFor(c, p, k.conv, m), m); if (!isFinite(step)) { ok = false; bd = true; } }
      }
      let st = step, k1 = ok, p1 = px, b1 = bd;
      const v = daily && m >= 0 ? dayRate(c, d, k) : null;
      if (v != null) { st = c === "BRL" ? S.SEL.lg[d] : dayLog(c, v + bps / 100, convFor(c, false, k.conv, m), m); k1 = isFinite(st); p1 = (c === "ARS" && S.ARSD.px[d] > 0) || (c === "TRY" && tryMode() === "tlref" && tlGap(d)); b1 = false; }
      Lg[d + 1] = Lg[d] + (k1 ? st : 0);
      G[d + 1] = G[d] + (k1 ? 0 : 1);
      PX[d + 1] = PX[d] + (k1 && p1 ? 1 : 0);
      BD[d + 1] = BD[d] + (b1 ? 1 : 0);
    }
    return (S.cache[key] = { Lg, G, PX, BD });
  }
  const USDACC = (bps, k) => accr("USD", bps, k);
  const growth = (A, a, b) => (b > S.ND || a < 0 || A.G[a] !== A.G[b] ? null : Math.exp(A.Lg[b] - A.Lg[a]));

  /* Hedef para bakiyesinin fonlama birimi cinsinden değeri (borç = 1). Logaritmayla hesaplanır, ara çarpım taşmaz.
     null: faiz eksik, NaN: geçersiz faiz esası (badConv) */
  function gross(P, A, i, j) {
    const a = P.d[i], b = P.d[j];
    if (b > S.ND || a < 0) return null;
    const g = A.G[b] - A.G[a], x = A.BD[b] - A.BD[a];
    return g > x ? null : x ? NaN : Math.exp(A.Lg[b] - A.Lg[a] + Math.log(P.s[i] / P.s[j]));
  }

  // ── Kur serileri ──────────────────────────────────────────────────────
  /* Ay → iki kurun da gözlendiği son günün sırası (günlük dizide) */
  function lastCommon(c, f) {
    const key = `lc|${c}|${f}`;
    if (S.cache[key]) return S.cache[key];
    const o = [], a = S.FX[c], b = S.FX[f];
    for (let q = 0; q < S.days.length; q++) if (a[q] > 0 && b[q] > 0) o[S.mOf[S.days[q]]] = q;
    return (S.cache[key] = o);
  }
  /* Hedef c, fonlama f: fonlama birimi başına c. Yalnızca iki kurun da gözlendiği günler. */
  function pair(c, f, freq) {
    const key = `p|${c}|${f}|${freq}`;
    if (S.cache[key]) return S.cache[key];
    let days, xc, xf, avgSet = null, eopSet = null;
    if (freq === "m") {
      days = S.M.days; xc = S.M.fx[c]; xf = f === "USD" ? null : S.M.fx[f];
      const has = (k) => new Set([...(S.M[k][c] || []), ...(f === "USD" ? [] : S.M[k][f] || [])]);
      avgSet = has("avg"); eopSet = has("eop");                      // eop: günlük veri başlamadan önceki BIS ay sonu kuru
    } else { days = S.days; xc = S.FX[c]; xf = f === "USD" ? null : S.FX[f]; }
    const d = [], s = [], avg = [];
    for (let i = 0; i < days.length; i++) {
      let a = xc[i], b = xf ? xf[i] : 1;
      if (avgSet && xf && avgSet.has(i)) continue;                   // aylık ortalama, ay sonu kuruyla bölünmez
      if (avgSet && xf && !eopSet.has(i)) { const q = lastCommon(c, f)[i]; if (q == null) continue; a = S.FX[c][q]; b = S.FX[f][q]; }   // iki bacak aynı günün kuru
      if (a == null || b == null || !(a > 0) || !(b > 0)) continue;
      d.push(days[i]); s.push(a / b); avg.push(avgSet ? avgSet.has(i) : false);
    }
    const out = { d: Int32Array.from(d), s: Float64Array.from(s), avg, n: d.length, iso: d.map(iso) };
    return (S.cache[key] = out);
  }
  const firstAtOrAfter = (P, day) => { let a = 0, b = P.n; while (a < b) { const m = (a + b) >> 1; if (P.d[m] < day) a = m + 1; else b = m; } return a; };
  const lastAtOrBefore = (P, day) => firstAtOrAfter(P, day + 1) - 1;

  // ── İşlemler ───────────────────────────────────────────────────────
  const closeSlack = (freq) => (freq === "m" ? 31 : 10);      // vade sonundan sonra kapanış kuru için en çok beklenen gün
  /* Her açılış gözlemi için n günlük işlem. Kapanış: açılış + n günden sonraki ilk gözlem.
     Kur verisinde boşluk yüzünden vade çok uzarsa (günlükte 10, ay sonunda 31 günden fazla) işlem atlanır. */
  function positions(k) {
    const key = `pos|${k.c}|${k.f}|${k.freq}|${k.bps}|${k.n}|${k.conv}|${k.proxy}`;
    if (S.cache[key]) return S.cache[key];
    const P = pair(k.c, k.f, k.freq), AC = accr(k.c, 0, k), AF = accr(k.f, k.bps, k), out = [];
    const slack = closeSlack(k.freq), bad = out.bad = [], miss = out.miss = [];    // açılış günleri. bad: geçersiz sonuç, miss: vade sonunda kur ya da vade boyunca faiz yok
    let j = 1;
    for (let i = 0; i < P.n - 1; i++) {
      const t = P.d[i] + k.n;
      j = Math.max(j, i + 1);
      while (j < P.n && P.d[j] < t) j++;
      if (j >= P.n) break;
      if (P.d[j] - t > slack) { miss.push(P.d[i]); continue; }
      const gr = gross(P, AC, i, j), gc = growth(AC, P.d[i], P.d[j]), gf = growth(AF, P.d[i], P.d[j]);
      if (gr == null || gf == null) { miss.push(P.d[i]); continue; }
      if (isNaN(gr)) { bad.push(P.d[i]); continue; }
      const r = gr - gf, nd = P.d[j] - P.d[i];
      const proxy = AC.PX[P.d[j]] - AC.PX[P.d[i]] > 0 || AF.PX[P.d[j]] - AF.PX[P.d[i]] > 0;
      out.push({ i, j, r, ann: annualize(r, nd), nd, fx: P.s[j] / P.s[i] - 1, gc, gf, proxy, avg: P.avg[i] || P.avg[j] });
    }
    return (S.cache[key] = out);
  }
  /* Vadesi dolmamış işlemler: son kurla değerlenir, getiri vadeye (yıllık görünümde 365 güne) ölçeklenir: (1 + R)^(N / gün) − 1.
     Ölçekleme kısa dönem kur hareketini büyüttüğü için en az süre volatiliteye bağlıdır: ölçeklenmiş getirinin yaklaşık standart sapması
     σ·N / √(365·gün) en çok 5 puan olmalı; alt sınır 91 gün, üst sınır vadenin yarısı (kısa vadede hep yarısı).
     Günlük kurda her haftanın son açılışı çizilir. */
  function openPositions(k, rows) {
    const P = pair(k.c, k.f, k.freq), AC = accr(k.c, 0, k), AF = accr(k.f, k.bps, k), N = k.ann ? 365 : k.n, out = [];
    let j = P.n - 1; while (j > 2 && (growth(AC, P.d[j] - 1, P.d[j]) == null || growth(AF, P.d[j] - 1, P.d[j]) == null)) j--;   // kuru ve iki faizi de bilinen son gün
    if (j < 2 || !rows.length || S.lastDay - P.d[j] > 100) return out;                 // verisi eskiden biten kurlarda süren işlem yoktur
    let ss = 0, a = j; while (a > 0 && P.d[j] - P.d[a - 1] <= 366) { ss += Math.log(P.s[a] / P.s[a - 1]) ** 2; a--; }
    if (a === j) return out;
    const sg = Math.sqrt((ss * 365) / (P.d[j] - P.d[a])), nMin = Math.min(k.n / 2, Math.max(91, (sg * N / 0.05) ** 2 / 365));
    for (let i = rows[rows.length - 1].i + 1; i < j; i++) {
      const nd = P.d[j] - P.d[i]; if (nd >= k.n) continue; if (nd < nMin) break;
      const gc = growth(AC, P.d[i], P.d[j]), gf = growth(AF, P.d[i], P.d[j]); const gr = gross(P, AC, i, j); if (gr == null || isNaN(gr) || gf == null) continue;
      const v = gr - gf;
      out.push({ i, j, r: v, sc: annualize(v, nd, N), nd, fx: P.s[j] / P.s[i] - 1, gc, gf });
    }
    const wk = (i) => Math.floor((P.d[i] + 1) / 7);                      // 1 Ocak 1957 salı: hafta pazartesi başlar
    return k.freq === "m" ? out : out.filter((p) => wk(p.i) !== wk(p.i + 1));   // tamamlanmamış son hafta çizilmez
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
  /* i'de açılan işlemin t'deki değeri */
  function mtm(P, AC, AF, i, t) {
    const gr = gross(P, AC, i, t), gf = growth(AF, P.d[i], P.d[t]);
    return gr == null || isNaN(gr) || gf == null ? null : gr - gf;
  }

  // ── Volatilite ve CVR ─────────────────────────────────────────────────
  /* Kayan pencere (W takvim günü) yıllık volatilite: log değişimlerin örneklem std'si × √(gözlem sayısı / yıl).
     Günlük veride ≈ √252, haftalıkta ≈ √52, ay sonunda √12. 31 günden uzun kur boşluğunu içeren pencerede
     hesaplanmaz: boşluktaki hareket bilinmez. */
  function vol(c, f, freq, W) {
    if (freq === "m") W = Math.max(W, 365);
    const key = `v|${c}|${f}|${freq}|${W}`;
    if (S.cache[key]) return S.cache[key];
    const P = pair(c, f, freq), out = new Float64Array(P.n).fill(NaN);
    const lr = new Float64Array(P.n).fill(NaN);
    for (let t = 1; t < P.n; t++) if (P.d[t] - P.d[t - 1] <= (freq === "m" ? 62 : 31)) lr[t] = Math.log(P.s[t] / P.s[t - 1]);
    const minN = freq === "m" ? 6 : 8;
    let a = 1, n = 0, sum = 0, sq = 0, hole = -1;
    for (let t = 1; t < P.n; t++) {
      if (!isNaN(lr[t])) { n++; sum += lr[t]; sq += lr[t] * lr[t]; } else hole = t;
      while (a <= t && P.d[a] <= P.d[t] - W) { if (!isNaN(lr[a])) { n--; sum -= lr[a]; sq -= lr[a] * lr[a]; } a++; }
      if (n >= minN && hole < a) out[t] = Math.sqrt(Math.max((sq - sum * sum / n) / (n - 1), 0) * n / (W / 365));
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
      let carry = rc == null || rf == null ? null : ccRate(k.c, rc, convFor(k.c, pc, k.conv, m), m) - ccRate(k.f, rf + k.bps / 100, convFor(k.f, pf, k.conv, m), m);
      if (!isFinite(carry)) carry = null;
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
    modeBarButtonsToRemove: ["toImage", "lasso2d", "select2d", "autoScale2d", "zoomIn2d", "zoomOut2d"], modeBarButtonsToAdd: [pngBtn()] });
  /* Grafik adları: grafiğin içindeki başlık ve indirilen PNG'nin başlığı */
  const MK_NAME = {
    mkInf: ["Yıllık enflasyon (TÜFE)", "Annual inflation (CPI)"], mkRates: ["Politika faizi, gecelik faiz, 2 ve 10 yıllık tahvil faizi", "Policy rate, overnight rate, 2-year and 10-year yields"], mkReal: ["Reel faiz (12 aylık TÜFE)", "Real rate (12-month CPI)"], mkDol: ["Mevduat dolarizasyonu", "Deposit dollarization"], mkReer: ["Reel efektif döviz kuru (REER)", "Real effective exchange rate (REER)"],
    mkExt: ["Rezervlerin kısa vadeli dış borcu ve ithalatı karşılama oranı", "Reserve cover of short-term external debt and imports"], mkRes: ["Uluslararası rezervler", "International reserves"],
    mkTr: ["TCMB rezervleri", "CBRT reserves"], mkTrRatio: ["TCMB rezervleri / kısa vadeli dış borç", "CBRT reserves / short-term external debt"], mkGold: ["TCMB rezervlerinin bileşimi", "Composition of CBRT reserves"],
    mkCa: ["Cari denge ve finansman", "Current account and financing"], mkGrowth: ["Reel GSYH büyümesine katkılar", "Contributions to real GDP growth"], mkTrade: ["İhracat ve ithalat hacmi, yıllık değişim", "Export and import volumes, annual change"],
    mkImp: ["Mal ihracatı ve ithalatı", "Goods exports and imports"], mkLab: ["İşsizlik ve atıl işgücü oranı", "Unemployment and labour underutilisation"], mkLabP: ["İşgücüne katılma ve istihdam oranı", "Participation and employment rates"],
    mkLabN: ["İstihdam ve işsiz sayısı", "Employed and unemployed"], mkFisc: ["Kamu maliyesi", "Public finances"], mkCredit: ["Özel sektör kredisi", "Private sector credit"],
    mkBank: ["Yabancı bankaların yurt içi bankalardan alacakları", "Foreign bank claims on domestic banks"], mkFgn: ["Yabancıların yerel para cinsi devlet tahvili alımı", "Foreign purchases of local-currency government bonds"],
  };
  const TITLED = new Set(["mkRates", "mkReal", "mkDol", "mkExt", "mkRes", "mkTr", "mkTrRatio", "mkGrowth", "mkTrade", "mkCredit", "mkBank", "mkFgn"]);   // aynı başlık altında birden çok grafik
  function inTitle(layout, text) {
    layout.annotations = (layout.annotations || []).concat({ name: "ttl", xref: "paper", yref: "paper", x: 0, y: 1, xanchor: "left", yanchor: "bottom", yshift: 5, showarrow: false, text: `<b>${esc(text)}</b>`, font: { size: 13, color: css("--ink") } });
    layout.margin.t = Math.max(layout.margin.t, 34);
  }
  function chartInfo(id) {                               // [başlık, alt başlık]
    const k = cfg(), tx = (i) => $(i).textContent.trim(), p = progById(k.prog);
    if (MK_NAME[id]) return [`${cn(k.c)} · ${L(...MK_NAME[id])}`, ""];
    switch (id) {
      case "mainChart": return [tx("mainTitle"), L("İşlemlerin açılış tarihine göre. Noktalı çizgi vadesi dolmamış işlemlerdir.", "By trade opening date. The dotted line shows trades that have not matured.")];
      case "rateChart": return [L(`Faiz ve enflasyon · ${k.c} ve ${k.f}`, `Interest rates and inflation · ${k.c} and ${k.f}`), ""];
      case "fxChart": return [L(`Döviz kuru · ${k.f}/${k.c}`, `Exchange rate · ${k.f}/${k.c}`), ""];
      case "cvrChart": return [L("Faiz farkı / kur volatilitesi (CVR)", "Carry-to-volatility ratio (CVR)") + ` · ${k.f} ${L("fonlama", "funding")}`, ""];
      case "tailChart": return [L("Getiri dağılımı", "Return distribution") + ` · ${k.c} · ${k.f} ${L("fonlama", "funding")} · ${nf(k.n)} ${L("gün", "days")}`, ""];
      case "ewChart": return [ewNp(k) ? L("Ülke karşılaştırması", "Country comparison") : L("Program karşılaştırması", "Program comparison"), S.ewSub || ""];
      case "cumChart": return [tx("cumTitle") + (S.cumSub ? ` · ${S.cumSub}` : ""), L("✖ krizle çıkış, ● düzenli çıkış", "✖ crisis exit, ● orderly exit")];
      case "rgChart": return [L("REER’in trendden sapması", "REER deviation from trend") + ` · ${$("rgT").querySelector("[aria-checked=true]").innerText.trim()}`, L("○ başlangıç, ✖ krizle çıkıştan önceki ay, ● düzenli çıkıştan önceki ay, ◆ son veri", "○ start, ✖ month before a crisis exit, ● month before an orderly exit, ◆ latest data")];
      default: { const t = { decChart: "decTitle", empChart: "empTitle", premChart: "premTitle", volChart: "volTitle", compChart: "compTitle" }[id]; return [t ? tx(t) : document.title, ""]; }
    }
  }
  /* PNG: beyaz zemin, başlık, gösterge (ekranda gizliyse de) ve site adresi eklenir; görünen tarih aralığı korunur */
  async function savePng(gd) {
    const [T, sub] = chartInfo(gd.id), W = gd.clientWidth, head = sub ? 64 : 46, foot = 24, src = gd.layout, m = Object.assign({ l: 62, r: 18, t: 36, b: 44 }, src.margin);
    const data = gd.data.map((t) => Object.assign({}, t)), names = new Set(), layout = Object.assign({}, src, { width: W, autosize: false, paper_bgcolor: "#ffffff", plot_bgcolor: "#ffffff" });
    let H = gd._fullLayout.height + head + foot, b = m.b + foot;
    layout.annotations = (src.annotations || []).filter((a) => a.name !== "ttl");
    if (layout.annotations.length < (src.annotations || []).length) m.t = 14;
    if (["cvrChart", "premChart", "volChart", "compChart"].includes(gd.id)) {     // ekranda gösterge üstteki ülke düğmeleridir
      for (const t of data) { const n = t.name && t.showlegend !== false && !names.has(t.name); if (n) names.add(t.name); t.showlegend = !!n; delete t.legendgroup; }
      const wd = [...names].map((n) => n.length * 6.7 + 50), fit = W - m.l - m.r, rows = wd.reduce((x, z) => x + z, 0) <= fit ? 1 : Math.ceil(names.size / Math.max(1, Math.floor(fit / Math.max(...wd))));   // sütunlar en uzun ada göre
      layout.showlegend = names.size > 0; b += 20 * rows + 8; H += 20 * rows + 8;
      layout.legend = { orientation: "h", x: 0, xref: "paper", yref: "container", y: foot / H, yanchor: "bottom", font: { size: 12 } };
    } else if (src.legend && src.legend.yref === "container") layout.legend = Object.assign({}, src.legend, { y: foot / H });
    layout.height = H; layout.margin = Object.assign({}, m, { t: m.t + head, b });
    layout.title = { text: `<b>${esc(T)}</b>${sub ? `<br><span style="font-size:12px;color:${css("--muted")}">${esc(sub)}</span>` : ""}`, x: 0, xref: "container", xanchor: "left", y: 1, yref: "container", yanchor: "top", pad: { l: 16, t: 14 }, font: { size: W < 700 ? 14 : 17, color: css("--ink") } };
    layout.annotations.push({ xref: "paper", yref: "paper", x: 1, y: 0, xanchor: "right", yanchor: "bottom", yshift: -b + 5, showarrow: false, text: "cemkarakutuk.github.io/historical-carry-trade", font: { size: 11, color: css("--muted") } });
    const url = await Plotly.toImage({ data, layout, config: { locale: isEN() ? "en" : "tr" } }, { format: "png", width: W, height: H, scale: 2 });
    const a = document.createElement("a"), tr = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", İ: "i" };
    a.href = url; a.download = T.toLowerCase().replace(/[çğıöşüİ]/g, (x) => tr[x]).normalize("NFD").replace(/[\u0300-\u036f’']/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") + ".png";
    document.body.append(a); a.click(); a.remove();
    return url;
  }
  const pngBtn = () => ({ name: L("PNG indir", "Download PNG"), icon: Plotly.Icons.camera, click: (gd) => savePng(gd) });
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
  /* Program gölgesi: yalnız seçili program; program seçilmediyse gölge yok. Makro kendi kutularını kullanır (mkShapes) */
  function progShapes(c, selId) {
    const p = progById(selId);
    return { ann: [], shapes: !p || p.cur !== c ? [] : [{ type: "rect", xref: "x", yref: "paper", x0: p.start, x1: iso(pEnd(p)), y0: 0, y1: 1, layer: "below", line: { width: 0 }, fillcolor: "rgba(36,116,176,0.13)" }] };
  }
  /* Makro: gölge üst paneldeki program kutularından seçilir (S.shOff: tiki kaldırılanlar); çıkış çizgisi yok */
  const mkShapes = (c) => ({ ann: [], shapes: S.P.filter((p) => p.cur === c && !S.shOff.has(p.id)).map((p) => ({ type: "rect", xref: "x", yref: "paper", x0: p.start, x1: iso(pEnd(p)), y0: 0, y1: 1, layer: "below", line: { width: 0 }, fillcolor: "rgba(36,116,176,0.13)" })) });
  function renderShChecks(c) {
    const P = S.P.filter((p) => p.cur === c), key = `${c}|${LANG}`, box = $("shChecks");
    $("shCtl").hidden = !P.length;
    if (box.dataset.key === key) return;
    box.dataset.key = key;
    box.innerHTML = P.map((p) => `<label><input type="checkbox" value="${p.id}"${S.shOff.has(p.id) ? "" : " checked"}> ${p.start.slice(0, 4)}–${p.end ? p.end.slice(0, 4) : L("bugün", "present")}</label>`).join("");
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
  /* Çok para birimli grafiklerde lejant yok: renkler üstteki bayraklı seçimdeki gibi */
  const noLegend = (layout) => { layout.showlegend = false; layout.margin.t = 14; return layout; };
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
  /* Solid ve kesikli (alternatif faiz) parçalar, birleşim noktasında değen iki iz */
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
  /* İstatistiklerin dönemi, grafiğin gösterdiği aralıktan bağımsız (açılış tarihine göre):
     prog program dönemi · prog12 öncesi ve sonrasıyla ±12 ay · all tüm tarih · view grafikteki aralık.
     İki bölümün seçimi ayrıdır. Varsayılan: Getiri istatistikleri (stats) program seçiliyse prog, değilse all; Risk dağılımı (tailScope) all */
  const STSC = [["prog", "Program dönemi", "Program period"], ["prog12", "Program ±12 ay", "Program ±12 months"], ["all", "Tüm tarih", "Full history"], ["view", "Grafikteki aralık", "Chart range"]];
  function statWin(k, box) {
    const p0 = progById(k.prog), p = p0 && p0.cur === k.c ? p0 : null;
    const cur = S.stSc && S.stSc[box], sc = cur && (p || !cur.startsWith("prog")) ? cur : p && box === "stats" ? "prog" : "all", q = STSC.find((x) => x[0] === sc);
    const [lo, hi] = sc === "prog" ? [dnum(p.start), pEnd(p)] : sc === "prog12" ? progRange(p) : sc === "all" ? fullRange(k) : range(k);
    return { sc, p, lo, hi, txt: L(q[1], q[2]) + (sc === "prog" ? ` · ${pLabel(p)}` : "") };
  }
  const scopeSeg = (w) => `<div class="seg seg-sm st-sc" role="radiogroup" aria-label="${L("İstatistik dönemi", "Statistics period")}">` + STSC.map((q) => `<button type="button" role="radio" data-sc="${q[0]}" aria-checked="${q[0] === w.sc}"${!w.p && q[0].startsWith("prog") ? " disabled" : ""}>${L(q[1], q[2])}</button>`).join("") + "</div>";
  function progRange(p) { const a = dnum(p.start), b = pEnd(p); return [a - 365, Math.min(S.lastDay, b + 365)]; }
  /* Para biriminin faiz verisinin (açıksa alternatif seri dâhil) başladığı ve bittiği gün */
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
  /* Seçili aralık anlamlı verinin içine çekilir ve en az bir ay genişlikte tutulur */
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
  const rangeProg = () => progById($("prog").value) || (S.tab === "makro" ? [...S.P].reverse().find((p) => p.cur === $("target").value) : null);
  function syncInputs(k) {
    $("dProg").hidden = S.tab === "makro" && !rangeProg();
    const [lo, hi] = range(k);
    $("dFrom").value = iso(lo); $("dTo").value = iso(hi);
  }
  function bindZoom(gd) {
    if (gd.__bound) return;
    gd.__bound = true;
    gd.on("plotly_relayout", (ev) => {
      if (S.syncing || !ev) return;
      if (ev["xaxis.autorange"]) { S.range = null; renderAll(); return; }
      const a = ev["xaxis.range[0]"] != null ? ev["xaxis.range[0]"] : ev["xaxis.range"] && ev["xaxis.range"][0];
      const b = ev["xaxis.range[1]"] != null ? ev["xaxis.range[1]"] : ev["xaxis.range"] && ev["xaxis.range"][1];
      if (a == null || b == null) return;
      S.range = [dnum(String(a)), dnum(String(b))];
      S.range = range(cfg());
      renderAll();
    });
  }

  // ── Getiri sekmesi ────────────────────────────────────────────────────
  function renderProgNote(k) {
    const p = progById(k.prog), parts = [];
    if (p) {
      const t = p[isEN() ? "en" : "tr"];
      parts.push(`<b>${esc(t.country)}</b> · ${fdate(p.start)}${p.end ? ` – ${fdate(p.end)}` : ""} · ${esc(t.regime)} <span class="tag ${p.crisis ? "crisis" : p.end ? "ok" : "on"}">${esc(t.outcome)}</span>`);
      const cov = coverage(p, k);
      const fx = fxKind(p.cur, k.f, cov.daily ? "d" : "m", dnum(p.start), pEnd(p));
      if (cov.rate > 0 && (cov.rate < 1 || cov.proxy || fx.k !== "d")) parts.push(L(
        `Faiz verisi ${pct(cov.rate, 0)}${cov.proxy ? ` · Alternatif seri ${pct(cov.proxy, 0)}` : ""} · ${fx.t}`,
        `Rate coverage ${pct(cov.rate, 0)}${cov.proxy ? ` · Proxy rates ${pct(cov.proxy, 0)}` : ""} · ${fx.t}`));
      if (cov.rate === 0) parts.push(`<span class="warn">${L("Program döneminde hedef para biriminin faiz verisi yok.", "No rate data for the target currency during the program.")}</span>`);
    }
    if (k.freq === "d" && !pair(k.c, k.f, "d").n) parts.push(`<span class="warn">${L("Günlük kur yok. Aylık veriyi seçin.", "No daily quotes. Select monthly FX.")}</span>`);
    $("progNote").innerHTML = parts.join("<br>");
  }
  /* p programında (yoksa tüm tarihte) f ile fonlama yapılabilir mi: kur ve iki faiz en az iki ay sonunda birlikte var */
  function fundOk(c, f, p) {
    const key = `fo|${c}|${f}|${p ? p.id : ""}`;
    if (S.cache[key] != null) return S.cache[key];
    const P = pair(c, f, "m"), a = p ? dnum(p.start) : 0, b = p ? pEnd(p) : S.lastDay;
    let n = 0;
    for (let i = 0; i < P.n && P.d[i] <= b; i++) { const m = S.mOf[P.d[i]]; if (P.d[i] >= a && m >= 0 && rateM(c, m, true)[0] != null && rateM(f, m, true)[0] != null) n++; }
    return (S.cache[key] = n >= 2);
  }
  /* Verisi olmayan program–fonlama birleşimleri seçilemez */
  function syncFund() {
    if (S.tab === "makro") return;
    const own = progById($("prog").value), p = S.tab === "olay" ? (ewNp(cfg()) ? null : ewProg(cfg())) : own && own.cur === $("target").value ? own : null, c = p ? p.cur : $("target").value;
    if (!fundOk(c, $("fund").value, p)) $("fund").value = "USD";
    const f = $("fund").value, tag = L(" (veri yok)", " (no data)");
    const mark = (o, ok) => { o.disabled = !ok; const t = o.textContent.replace(/ \((veri yok|no data)\)$/, ""); o.textContent = ok ? t : t + tag; };
    for (const o of $("fund").options) mark(o, fundOk(c, o.value, p));
    for (const o of $("prog").options) if (o.value) { const q = progById(o.value); mark(o, fundOk(q.cur, f, q)); }
  }
  function coverage(p, k) {
    const a = dnum(p.start), b = pEnd(p), m0 = S.mOf[a], m1 = S.mOf[Math.min(b, S.ND - 1)];
    let n = 0, r = 0, px = 0;
    for (let m = m0; m <= m1; m++) { n++; const [v, isPx] = rateM(p.cur, m, k.proxy); if (v != null) { r++; if (isPx) px++; } }
    const P = pair(p.cur, k.f, "d"), cnt = Math.max(0, lastAtOrBefore(P, b) - firstAtOrAfter(P, a) + 1);
    return { rate: n ? r / n : 0, proxy: n ? px / n : 0, daily: cnt >= 0.5 * (b - a) * 5 / 7 && cnt > 20 };
  }
  /* Tarih ekseni: etiketler kılavuz çizgilerinin tam altında */
  function xTicks(days) {
    const base = { tick0: "1957-01-01", ticklabelmode: "instant", tickangle: 0 };
    const steps = narrow()
      ? [[15000, "M120", "%Y"], [6000, "M60", "%Y"], [2600, "M24", "%Y"], [700, "M12", "%Y"], [330, "M6", "%b %Y"], [120, "M3", "%b %y"], [0, "M1", "%b %y"]]
      : [[20000, "M120", "%Y"], [9000, "M60", "%Y"], [4500, "M24", "%Y"], [900, "M12", "%Y"], [300, "M3", "%b %Y"], [0, "M1", "%b %Y"]];
    const s = steps.find(([d]) => days > d) || steps[steps.length - 1];
    return { ...base, dtick: s[1], tickformat: s[2] };
  }
  /* Ana grafik araç çubuğu: Plotly çift tıkı kapalı (fullMain kullanılır), "tüm dönem" düğmesi; ek olarak program dönemi */
  function resetMain() { const p = progById($("prog").value); S.range = p ? progRange(p) : null; renderAll(); }
  function fullMain() { S.range = null; renderAll(); }
  const mainConfig = () => Object.assign(plotConfig(), { doubleClick: false,
    modeBarButtonsToRemove: ["toImage", "lasso2d", "select2d", "autoScale2d", "zoomIn2d", "zoomOut2d", "resetScale2d"],
    modeBarButtonsToAdd: [pngBtn(), { name: L("Program ±12 ay", "Program ±12 months"), icon: Plotly.Icons.home, click: resetMain },
      { name: L("Tüm dönem", "Full period"), icon: Plotly.Icons.autoscale, click: fullMain }] });
  /* Aynı birikimi veren sabit oran (yıllık %, basit, esas B) */
  const avgRate = (g, nd, B) => (g == null || nd <= 0 ? null : (Math.pow(g, 1 / nd) - 1) * B * 100);
  function renderMain(k) {
    const gd = $("mainChart"), P = pair(k.c, k.f, k.freq);
    let [lo, hi] = range(k);
    const fTxt = k.bps ? `${k.f} + ${k.bps} bps` : k.f;
    $("mainTitle").textContent = (k.ann ? L("Yıllıklandırılmış carry getirisi", "Annualised carry return") : L("Carry getirisi", "Carry return")) +
      ` · ${k.c} · ${fTxt} ${L("fonlama", "funding")} · ${nf(k.n)} ${L("gün", "days")}`;
    const rows = positions(k);
    S.mainRows = []; S.mainP = P;
    if (!P.n) return msg(gd, L("Bu çift için kur verisi yok.", "No FX data for this pair."));
    if (!rows.length) { $("stats").innerHTML = ""; $("mainCaption").textContent = ""; return msg(gd, L("Bu parite ve vadede tamamlanmış işlem yok.", "No completed trades for this pair and holding period.")); }
    clearMsg(gd);
    S.mainRows = rows;
    // açılış günleri arasında veri boşluğu varsa çizgi kopsun
    const x = [], y = [], cd = [], px = [], idx = [];
    const gap = k.freq === "m" ? 62 : 20;
    rows.forEach((p, q) => {
      if (q && P.d[p.i] - P.d[rows[q - 1].i] > gap) { x.push(P.iso[p.i]); y.push(null); cd.push(null); px.push(false); idx.push(-1); }
      x.push(P.iso[p.i]); y.push(x100(k.ann ? p.ann : p.r)); idx.push(q); px.push(p.proxy);
      const ac = avgRate(p.gc, p.nd, basis(k.c, S.mOf[P.d[p.i]])), af = avgRate(p.gf, p.nd, basis(k.f));
      cd.push([pct(p.r, 2), pct(p.ann, 2), fdate(P.iso[p.j]), nf(p.nd), rateTxt(ac), rateTxt(af), pct(p.fx, 2), pct(p.gc - 1, 2),
        (p.avg ? L(" · aylık ortalama kur", " · monthly-average FX") : "") + (p.proxy ? L(" · alternatif faiz", " · proxy rate") : "")]);
    });
    S.mainIdx = idx;
    const gain = css("--gain"), loss = css("--loss");
    const hov = (k.ann
      ? `<b>${L("Yıllıklandırılmış", "Annualised")}: %{customdata[1]}</b><br>${L("Carry getirisi", "Carry return")}: %{customdata[0]}<br>`
      : `<b>${L("Carry getirisi", "Carry return")}: %{customdata[0]}</b><br>${L("Yıllıklandırılmış", "Annualised")}: %{customdata[1]}<br>`) +
      `${L("Kapanış", "Close")}: %{customdata[2]} (%{customdata[3]} ${L("gün", "days")})<br>` +
      `${L(`${k.c} getirisi`, `${k.c} return`)}: %{customdata[7]} · ${k.f}/${k.c}: %{customdata[6]}<br>` +
      `${k.c} ${L("ort.", "avg.")}: %{customdata[4]} · ${fTxt} ${L("ort.", "avg.")}: %{customdata[5]}%{customdata[8]}<extra></extra>`;
    const fx0 = [], fy0 = [];                            // dolgu dizisi: boşluğun iki ucunda sıfıra iner, yoksa aradan üçgen çizilir
    x.forEach((d, q) => { if (y[q] == null) { fx0.push(fx0[fx0.length - 1], d); fy0.push(0, 0); } else { fx0.push(d); fy0.push(y[q]); } });
    const traces = [
      { x: fx0, y: fy0.map((v) => Math.max(v, 0)), type: "scatter", mode: "lines", line: { width: 0 },
        fill: "tozeroy", fillcolor: gain + "59", hoverinfo: "skip", showlegend: false, connectgaps: false },
      { x: fx0, y: fy0.map((v) => Math.min(v, 0)), type: "scatter", mode: "lines", line: { width: 0 },
        fill: "tozeroy", fillcolor: loss + "59", hoverinfo: "skip", showlegend: false, connectgaps: false },
      { x, y, name: L("Carry getirisi", "Carry return"), type: "scatter", mode: "lines", line: { color: css("--accent"), width: 2 },
        customdata: cd, hovertemplate: hov, connectgaps: false },
    ];
    if (px.some(Boolean)) {                  // alternatif faizli açılışlar: ana çizginin üstünde kesikli beyaz şerit
      traces.push({ x, y: y.map((v, q) => (px[q] ? v : null)), type: "scatter", mode: "lines", hoverinfo: "skip", showlegend: false,
        line: { color: "#ffffff", width: 1, dash: "dot" }, connectgaps: false });
    }
    const lastR = rows[rows.length - 1], OP = openPositions(k, rows), yearly = k.ann || k.n === 365;
    S.mainOpen = OP; S.mainOpenCurve = -1;
    if (OP.length) {
      const joined = P.d[OP[0].i] - P.d[lastR.i] <= gap;                             // düz çizginin son noktasından başlar
      S.mainOpenCurve = traces.length; S.mainOpenOff = joined ? 1 : 0;
      traces.push({ type: "scatter", mode: "lines", name: "open", line: { color: css("--accent"), width: 2, dash: "3px,2px" }, connectgaps: false,
        x: [...(joined ? [P.iso[lastR.i]] : []), ...OP.map((p) => P.iso[p.i])], y: [...(joined ? [x100(k.ann ? lastR.ann : lastR.r)] : []), ...OP.map((p) => x100(p.sc))],
        text: [...(joined ? [""] : []), ...OP.map((p) => `<b>${yearly ? L("Yıllıklandırılmış", "Annualised") : L(`${nf(k.n)} güne ölçeklenmiş`, `Scaled to ${nf(k.n)} days`)}: ${pct(p.sc, 2)}</b><br>${fdate(P.iso[p.j])} ${L("itibarıyla", "to date")}: ${pct(p.r, 2)} (${nf(p.nd)} ${L("gün", "days")})<br>` +
          `${L(`${k.c} getirisi`, `${k.c} return`)}: ${pct(p.gc - 1, 2)} · ${k.f}/${k.c}: ${pct(p.fx, 2)}`)],
        hoverinfo: joined ? ["skip", ...OP.map(() => "text")] : "text" });
    }
    const ink = css("--ink"), rule = css("--rule");
    const lastOpen = P.d[OP.length ? OP[OP.length - 1].i : lastR.i], dataEnd = P.d[P.n - 1];
    if (!S.range) { lo = Math.max(lo, P.d[rows[0].i]); hi = Math.max(lastOpen, Math.min(hi, dataEnd)); }
    if (lastOpen - lo > 30) hi = Math.min(hi, lastOpen);     // eksen son çizilen açılışta biter
    const vis = rows.filter((p) => { const d = P.d[p.i]; return d >= lo && d <= hi; }).map((p) => x100(k.ann ? p.ann : p.r)).concat(OP.filter((p) => P.d[p.i] >= lo && P.d[p.i] <= hi).map((p) => x100(p.sc))).filter((v) => v != null && isFinite(v));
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
        hoverformat: L("%d.%m.%Y açılış", "Open: %d %b %Y"), ...xTicks(hi - lo), ticks: "outside", ticklen: 5, range: [iso(lo), iso(hi)], autorange: false },
      yaxis: { fixedrange: true, showgrid: true, gridcolor: css("--grid"), griddash: "dot", zerolinecolor: ink, zerolinewidth: 1.2,
        range: [mn - pad, mx + pad], autorange: false, ticksuffix: "%", exponentformat: "none", separatethousands: true,
        title: { text: k.ann ? L(`${k.c} yıllıklandırılmış carry getirisi (%, ${nf(k.n)} gün)`, `${k.c} annualised carry return (%, ${nf(k.n)} days)`)
          : L(`${k.c} ${nf(k.n)} günlük carry getirisi (%)`, `${k.c} ${nf(k.n)}-day carry return (%)`), font: { color: css("--muted"), size: 12 } } },
      shapes: sh.shapes, annotations: sh.ann,
    };
    // hesaplamada seçili açılış günü
    const cs = $("cStart").value;
    if (cs && cs >= iso(lo) && cs <= iso(hi)) layout.shapes.push({ type: "line", xref: "x", yref: "paper", x0: cs, x1: cs, y0: 0, y1: 1, line: { color: css("--accent"), width: 1.5 } });
    S.syncing = true; Plotly.react(gd, traces, tidyAnn(layout), mainConfig()); S.syncing = false;
    bindZoom(gd);
    if (!gd.__clickBound) {
      gd.__clickBound = true;
      gd.on("plotly_click", onMainClick);
      gd.on("plotly_doubleclick", fullMain);
    }

    const fx = fxKind(k.c, k.f, k.freq, lo, hi).t;
    const rTxt = k.c === "ARS" && S.tryRate !== "mon" ? ["BCRA bankalararası faizi, Nisan 1991’den günlük", "BCRA interbank rate, daily from April 1991"] : k.c === "BRL" && S.tryRate !== "mon" && k.conv !== "simple" ? ["Selic, günlük", "Selic, daily"] : k.c !== "TRY" || S.tryRate === "mon" ? ["Aylık faiz", "Monthly rates"] : S.tryRate === "tlref" ? ["TLREF, 2011–2018 BIST gecelik repo", "TLREF, BIST overnight repo in 2011–2018"] : ["TCMB gecelik borçlanma faizi, Şubat 2002 öncesi bankalararası gecelik faiz, günlük", "CBRT overnight borrowing rate, interbank overnight rate before February 2002, daily"];
    $("mainCaption").textContent = L(
      `${k.f} bazında getiri · ${rTxt[0]} · ${fx}${OP.length ? ` · Kesikli çizgi: vadesi dolmamış işlemler, ${yearly ? "yıllıklandırılmış" : `${nf(k.n)} güne ölçeklenmiş`}` : ""}`,
      `Returns in ${k.f} · ${rTxt[1]} · ${fx}${OP.length ? ` · Dashed line: open trades, ${yearly ? "annualised" : `scaled to ${nf(k.n)} days`}` : ""}`);
    renderStats(k, rows, P);
  }
  // Tek tık hesaplamayı o günden başlatır; çift tık tüm dönemi gösterir
  let clickTimer = null, ignoreUntil = 0;
  function onMainClick(e) {
    if (Date.now() < ignoreUntil) return;
    if (clickTimer) { clearTimeout(clickTimer); clickTimer = null; ignoreUntil = Date.now() + 450; return; }
    const p = e.points.find((q) => q.curveNumber === 2) || e.points.find((q) => q.curveNumber === S.mainOpenCurve) || e.points[0];
    if (!p) return;
    clickTimer = setTimeout(() => {
      clickTimer = null;
      const op = p.curveNumber === S.mainOpenCurve, q = op ? p.pointIndex - S.mainOpenOff : S.mainIdx && S.mainIdx[p.pointIndex], row = q != null && q >= 0 ? (op ? S.mainOpen : S.mainRows)[q] : null;
      if (!row) return;
      $("cStart").value = S.mainP.iso[row.i];
      $("cDays").value = cfg().n;
      renderAll();
      $("hesap").scrollIntoView({ behavior: "smooth", block: "start" });
    }, 330);
  }
  /* Yıllık getirisi tanımsız işlem (null) sıralamada en kötü sonuçtur: oran ve medyanda sayılır, ortalamaya giremez */
  function describe(vals) {
    const n = vals.length, v = vals.filter((x) => x != null);
    if (!n) return null;
    const s = vals.map((x) => (x == null ? -Infinity : x)).sort((a, b) => a - b), m = s.length >> 1;
    return { n, und: n - v.length, pos: v.filter((x) => x > 0).length / n, med: s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2, mean: mean(v), min: s[0], max: s[n - 1] };
  }
  /* İstatistikler: dönem seçimi, üç ana gösterge ve özet satırları */
  /* Mevduatın dondurulduğu, resmî kurun ise değişmediği günlerde kapanan işlemler: getiri nakde çevrilemezdi.
     Arjantin: 3 Aralık 2001'de çekim kısıtı, 9 Ocak 2002 sabit parite kurunun son gözlemi */
  const FROZEN = { ARS: ["2001-12-03", "2002-01-09"] };
  const badIn = (rows, w) => (rows.bad || []).filter((d) => d >= w.lo && d <= w.hi).length;
  function renderStats(k, rows, P) {
    const w = statWin(k, "stats"), inR = inRange(rows, P, w.lo, w.hi);
    if (!inR.length) { $("stats").innerHTML = scopeSeg(w) + `<div class="scope"><b>${w.txt}</b> · ${L("tamamlanmış işlem yok", "no completed trades")}</div>`; return; }
    const main = describe(inR.map((p) => (k.ann ? p.ann : p.r))), nBad = badIn(rows, w), nUnd = k.ann ? main.und : 0;
    // hesaplanamayanlar: yalnız ilk ve son hesaplanan açılış arasındakiler (verinin hiç başlamadığı yıllar sayılmaz)
    const m0 = P.d[rows[0].i], m1 = P.d[rows[rows.length - 1].i], nMiss = (rows.miss || []).filter((d) => d >= w.lo && d <= w.hi && d > m0 && d < m1).length;
    const fz = FROZEN[k.c], fr = fz ? inR.filter((p) => P.iso[p.j] >= fz[0] && P.iso[p.j] <= fz[1]) : [], rest = fr.length ? describe(inR.filter((p) => !fr.includes(p)).map((p) => (k.ann ? p.ann : p.r))) : null;
    const excl = (rest ? `<div class="row"><span>${L(`Mevduat kısıtlamasında kapanan ${nf(fr.length)} işlem hariç`, `Excluding ${nf(fr.length)} trades closed during the deposit freeze`)}: ${L("kârlı", "profitable")} <b>${pct(rest.pos)}</b>, ${L("ortalama", "mean")} <b>${pct(rest.mean)}</b></span></div>` : "") + (nMiss ? `<div class="row"><span>${L(`Veri eksikliği nedeniyle hesaplanamayan işlem: ${nf(nMiss)}`, `Trades not calculated (missing data): ${nf(nMiss)}`)}</span></div>` : "") + (nBad ? `<div class="row"><span>${L(`Faiz türü geçersiz olduğu için hariç tutulan işlem: ${nf(nBad)}`, `Trades excluded (invalid rate convention): ${nf(nBad)}`)}</span></div>` : "") +
      (nUnd ? `<div class="row"><span>${L(`Yıllık getirisi tanımsız işlem: ${nf(nUnd)}`, `Trades with undefined annualised return: ${nf(nUnd)}`)}</span></div>` : "");
    const unit = k.ann ? L("yıllıklandırılmış getiri", "annualised return") : L(`${nf(k.n)} günlük getiri`, `${nf(k.n)}-day return`);
    const sign = (x) => (x < 0 ? " neg" : x > 0 ? " pos" : "");
    const kpis = !main ? "" : `<div class="kpis">` +
      `<div class="kpi"><span class="kpi-l">${L("Kârlı işlem oranı", "Profitable trades")}</span><b class="kpi-v">${share(main.pos)}</b>` +
      `<span class="kpi-s">${L(`${nf(Math.round(main.pos * main.n))} / ${nf(main.n)} işlem`, `${nf(Math.round(main.pos * main.n))} of ${nf(main.n)} trades`)}</span></div>` +
      `<div class="kpi"><span class="kpi-l">${L("Medyan", "Median")}</span><b class="kpi-v${sign(main.med)}">${pct(main.med)}</b><span class="kpi-s">${unit}</span></div>` +
      `<div class="kpi"><span class="kpi-l">${L("Ortalama", "Mean")}</span><b class="kpi-v${sign(main.mean)}">${pct(main.mean)}</b><span class="kpi-s">${unit}</span></div></div>`;
    const row = (label, st) => !st ? "" :
      `<div class="row"><span class="k">${label}</span><span>${L("Pozitif", "Positive")}: <b>${share(st.pos)}</b></span>` +
      `<span>${L("Medyan", "Median")}: <b>${pct(st.med)}</b></span><span>${L("Ortalama", "Mean")}: <b>${pct(st.mean)}</b></span>` +
      `<span>${L("En düşük", "Min")}: <b>${pct(st.min)}</b></span><span>${L("En yüksek", "Max")}: <b>${pct(st.max)}</b></span></div>`;
    const scope = scopeSeg(w) + `<div class="scope"><span><b>${w.txt}</b> · ${fdate(P.iso[inR[0].i])} – ${fdate(P.iso[inR[inR.length - 1].i])} · ${nf(inR.length)} ${L("işlem", "trades")}</span></div>` + excl;
    $("stats").innerHTML = scope + kpis +
      `<div class="row"><span>${L("Ortalama kur değişimi", "Mean FX change")}: <b>${pct(mean(inR.map((p) => p.fx)))}</b></span></div>` +
      `<details class="rolls"><summary>${L("Getiri istatistikleri", "Return statistics")}</summary>` +
      row(L("Dönem getirisi", "Holding period return"), describe(inR.map((p) => p.r))) +
      row(L("Yıllıklandırılmış", "Annualised"), describe(inR.map((p) => p.ann))) + "</details>";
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
      hovertemplate: `${name}: %{y:.2f}% <span style="color:#6b7682">(${L("enflasyon", "inflation")} %{customdata[0]}, ${L("Reel faiz (12 aylık TÜFE)", "Real rate (12-month CPI)")} %{customdata[1]})</span><extra></extra>` }, `${name} (${L("alternatif", "proxy")})`);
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
    layout.yaxis.automargin = true; layout.yaxis.title.standoff = 8;
    layout.yaxis.ticksuffix = "%"; layout.yaxis.exponentformat = "none"; layout.yaxis.separatethousands = true;
    layout.shapes = progShapes(k.c, k.prog).shapes;
    S.syncing = true; Plotly.react(gd, traces, tidyAnn(layout), plotConfig()); S.syncing = false;
    bindZoom(gd);
  }
  function renderFx(k) {
    const gd = $("fxChart"), P = pair(k.c, k.f, k.freq), [lo, hi] = range(k);
    if (!P.n) return msg(gd, L("Kur verisi yok.", "No FX data."));
    clearMsg(gd);
    const a = firstAtOrAfter(P, lo), b = lastAtOrBefore(P, hi), xs = [], ys = [];
    for (let i = a; i <= b; i++) { xs.push(P.iso[i]); ys.push(P.s[i]); }
    const tr = { type: "scatter", mode: "lines", name: `${k.f}/${k.c}`, x: xs, y: ys, line: { color: css("--ink-2"), width: 1.4 },
      hovertemplate: `${k.f}/${k.c}: %{y:.5g}<extra></extra>` };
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
    const layout = baseLayout(`${k.f}/${k.c}`);
    layout.yaxis.type = "log"; layout.yaxis.exponentformat = "none"; layout.yaxis.automargin = true; layout.yaxis.title.standoff = 8;
    if (ys.length) {                                     // on binlerce kat değişen kurda yalnız 10'un kuvvetleri
      const e0 = Math.floor(Math.log10(Math.min(...ys))), e1 = Math.ceil(Math.log10(Math.max(...ys))), st = Math.ceil((e1 - e0) / 7);
      if (e1 - e0 > 5) { const E = []; for (let e = e0; e <= e1; e += st) E.push(e); layout.yaxis.tickvals = E.map((e) => 10 ** e); layout.yaxis.ticktext = E.map((e) => (e >= -4 && e <= 5 ? (e >= 0 ? nf(10 ** e) : nf(10 ** e, -e)) : `10${SUP(e)}`)); }
    }
    layout.xaxis.range = [iso(lo), iso(hi)];
    layout.shapes = progShapes(k.c, k.prog).shapes;
    if (pathTr.length) layout.legend = { orientation: "h", x: 0, y: -0.14, yanchor: "top", font: { size: 12 } }, layout.margin.b = 70;
    S.syncing = true; Plotly.react(gd, [tr, ...pathTr], tidyAnn(layout), plotConfig()); S.syncing = false;
    bindZoom(gd);
  }
  /* Getiri hesabı: kartlar ve her değerleme günü için döküm (tutar borçlanılan döviz cinsinden) */
  function renderCalc(k) {
    const P = pair(k.c, k.f, k.freq), code = k.f, fTxt = k.bps ? `${k.f} + ${k.bps} bps` : k.f;
    $("amtLabel").textContent = L(`Borç tutarı (${code})`, `Amount borrowed (${code})`);
    S.calcRows = [];
    if (P.n < 2) { $("cards").innerHTML = ""; $("calcNote").textContent = ""; $("rollTable").innerHTML = ""; return; }
    const amt = Math.max(1, parseFloat($("cAmount").value) || 1);
    const n = Math.max(1, Math.min(7300, Math.round(parseFloat($("cDays").value) || 365)));
    $("cStart").min = P.iso[0]; $("cStart").max = P.iso[P.n - 2];
    // seçilen gün verinin dışındaysa başka bir tarihe kaydırılmaz
    const stop = (t) => { $("cards").innerHTML = ""; $("rollTable").innerHTML = ""; $("calcNote").textContent = t; };
    const slack = closeSlack(k.freq), set = $("cStart").value, d = set ? dnum(set) : Math.max(P.d[0], range(k)[0]), i = firstAtOrAfter(P, d);   // boşsa görünen aralığın başı
    if (i > P.n - 2 || (set && P.d[i] - d > slack)) return stop(L(`Seçilen tarihte ${k.c}/${code} kur verisi yok. Veri aralığı: ${fdate(P.iso[0])} – ${fdate(P.iso[P.n - 1])}.`, `No ${k.c}/${code} FX data on the selected date. Data range: ${fdate(P.iso[0])} – ${fdate(P.iso[P.n - 1])}.`));
    $("cStart").value = P.iso[i];
    // kapanış kuralı grafikle aynı (positions)
    let j = firstAtOrAfter(P, P.d[i] + n);
    const open = j >= P.n;
    if (open) j = P.n - 1;
    if (open && S.lastDay - P.d[j] > 100) return stop(L(`${k.c}/${code} kur verisi vade dolmadan bitiyor (${fdate(P.iso[j])}).`, `${k.c}/${code} FX data end before maturity (${fdate(P.iso[j])}).`));
    if (!open && P.d[j] - P.d[i] - n > slack) return stop(L(`Vade sonunu izleyen ${slack} gün içinde kur gözlemi yok. İlk gözlem ${fdate(P.iso[j])}. İşlem hesaplanmadı.`, `No FX observation within ${slack} days after maturity. The next observation is ${fdate(P.iso[j])}. The trade is not calculated.`));
    const AC = accr(k.c, 0, k), AF = accr(k.f, k.bps, k), nd = P.d[j] - P.d[i], gr = gross(P, AC, i, j);
    if (gr != null && isNaN(gr)) return stop(L("“Basit yıllık” bu dönemde geçersizdir. “Kaynağa göre” seçin.", "“Simple annual” is not valid for this period. Select “By source”."));
    const gc = growth(AC, P.d[i], P.d[j]), gf = growth(AF, P.d[i], P.d[j]), s0 = P.s[i], s1 = P.s[j], fx = s1 / s0 - 1;
    const card = (t, v, sub, klass = "", primary = false) =>
      `<div class="card${primary ? " primary" : ""}"><h4>${t}</h4><div class="v ${klass}">${v}</div><div class="s">${sub}</div></div>`;
    const notes = [];
    if (gc == null || gf == null) {
      $("cards").innerHTML = card(L(`Kur (${code}/${k.c})`, `Exchange rate (${code}/${k.c})`), pct(fx, 2), `${fxTxt(s0)} → ${fxTxt(s1)}`) +
        card(L("Dönem", "Period"), `${nf(nd)} ${L("gün", "days")}`, `${fdate(P.iso[i])} → ${fdate(P.iso[j])}`);
      notes.push(L("Faiz verisi eksik olduğu için getiri hesaplanamadı.", "The return cannot be calculated because rate data are missing."));
    } else {
      const r = s0 / s1 * gc - gf, c0 = amt * s0, c1 = c0 * gc, back = c1 / s1, debt = amt * gf, pnl = back - debt;
      $("cards").innerHTML =
        card(L(`Carry getirisi (${code})`, `Carry return (${code})`), pct(r, 2), L(`Yıllıklandırılmış ${pct(annualize(r, nd), 2)}`, `Annualised ${pct(annualize(r, nd), 2)}`), cls(r), true) +
        card(L("Brüt kâr/zarar", "Gross P&L"), `${pnl >= 0 ? "+" : "−"}${nf(Math.abs(pnl))} ${code}`,
          L(`Bakiye ${nf(back)} ${code} − borç ${nf(debt)} ${code}`, `Balance ${nf(back)} ${code} − debt ${nf(debt)} ${code}`), cls(pnl)) +
        card(L(`${k.c} bakiye`, `${k.c} balance`), `${balTxt(c1)} ${k.c}`, L(`${balTxt(c0)} ${k.c} → ${k.c} getirisi ${pct(gc - 1, 2)}`, `${balTxt(c0)} ${k.c} → ${k.c} return ${pct(gc - 1, 2)}`)) +
        card(L(`Borç (${fTxt})`, `Debt (${fTxt})`), `${nf(debt)} ${code}`, L(`Fonlama maliyeti ${pct(gf - 1, 3)}`, `Funding cost ${pct(gf - 1, 3)}`)) +
        card(L(`Kur (${code}/${k.c})`, `Exchange rate (${code}/${k.c})`), pct(fx, 2), `${fxTxt(s0)} → ${fxTxt(s1)}`) +
        card(L("Dönem", "Period"), `${nf(nd)} ${L("gün", "days")}`, `${fdate(P.iso[i])} → ${fdate(P.iso[j])}`);
      // döküm
      const rows = [];
      for (let t = i; t <= j; t++) {
        const m = S.mOf[P.d[t]], [rm] = rateM(k.c, m, k.proxy), [rf] = rateM(k.f, m, k.proxy), rd = dayRate(k.c, P.d[t], k), rc = k.c === "BRL" && rd != null && S.SEL.lg[P.d[t]] === 0 ? null : rd == null ? rm : rd;   // Selic yayımlanmayan gün: faiz işlemez
        const g1 = growth(AC, P.d[i], P.d[t]), g2 = growth(AF, P.d[i], P.d[t]);
        const bal = g1 == null ? null : c0 * g1, value = bal == null ? null : bal / P.s[t], db = g2 == null ? null : amt * g2;
        rows.push({ date: P.iso[t], day: P.d[t] - P.d[i], rc, rf: rf == null ? null : rf + k.bps / 100, s: P.s[t], bal, value, debt: db,
          pnl: value == null || db == null ? null : value - db, r: t === i || value == null || db == null ? null : value / amt - db / amt, avg: P.avg[t] });
      }
      S.calcRows = rows;
      const head = `<thead><tr><th>${L("Tarih", "Date")}</th><th>${L("Gün", "Day")}</th><th>${L(`${k.c} faizi`, `${k.c} rate`)}</th><th>${fTxt}</th>` +
        `<th>${L(`Kur (${code}/${k.c})`, `FX (${code}/${k.c})`)}</th><th>${L(`${k.c} bakiye`, `${k.c} balance`)}</th>` +
        `<th>${L(`Bakiye (${code})`, `Balance (${code})`)}</th><th>${L(`Borç (${code})`, `Debt (${code})`)}</th>` +
        `<th>${L(`Brüt K/Z (${code})`, `Gross P&L (${code})`)}</th><th>${L("Kümülatif getiri", "Cumulative return")}</th></tr></thead>`;
      const body = rows.map((q) => `<tr><td>${fdate(q.date)}${q.avg ? "*" : ""}</td><td>${nf(q.day)}</td><td>${rateTxt(q.rc)}</td><td>${rateTxt(q.rf)}</td>` +
        `<td>${fxTxt(q.s)}</td><td>${balTxt(q.bal)}</td><td>${nf(q.value)}</td><td>${nf(q.debt)}</td>` +
        `<td class="${cls(q.pnl)}">${nf(q.pnl)}</td><td class="${cls(q.r)}">${q.r == null ? "–" : pct(q.r, 2)}</td></tr>`).join("");
      $("rollTable").innerHTML = head + "<tbody>" + body + "</tbody>";
    }
    if (gc == null || gf == null) $("rollTable").innerHTML = "";
    if (gr != null && gf != null && gr - gf < -1) notes.push(L("Zarar borcu aştığı için yıllık getiri tanımsızdır.", "The annualised return is undefined because the loss exceeds the debt."));
    if (open) notes.push(L(`Vade henüz dolmadı. Son değerleme tarihi ${fdate(P.iso[j])}.`,
      `The trade has not matured. Last valuation date: ${fdate(P.iso[j])}.`));
    if (P.avg[i] || P.avg[j]) notes.push(L("* BIS aylık ortalama kuru.", "* BIS monthly average exchange rate."));
    if (AC.PX[P.d[j]] - AC.PX[P.d[i]] > 0) { const lb = S.R.cur[k.c].proxyLabel || "", TR = { "IMF IFS Treasury bill rate": "IMF IFS hazine bonosu", "IMF deposit rate": "IMF mevduat faizi", "IMF IFS deposit rate": "IMF IFS mevduat faizi", "IMF IFS refinancing rate": "IMF IFS refinansman faizi", "OECD short-term rate": "OECD kısa vadeli faiz", "OECD call money rate": "OECD gecelik faizi" };
      notes.push(L(`Alternatif seri · ${lb.split("; ").map((x) => TR[x] || x).join("; ")}.`, `Proxy rate · ${lb}.`)); }
    $("calcNote").textContent = notes.join(" ");
  }
  // ── İndirme (TR'de ; ve virgül, EN'de , ve nokta) ──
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
      : ["Açılış", "Kapanış", "Gün", `${k.c}${k.f} giriş`, `${k.c}${k.f} çıkış`, `${k.c} getirisi (%)`, `Fonlama maliyeti ${fTxt} (%)`, "Kur değişimi (%)", "Carry getirisi (%)", "Yıllıklandırılmış (%)", "Alternatif faiz", "Aylık ortalama kur"];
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
    const mTxt = k.bps ? L(`, marj +${k.bps} bps`, `, spread +${k.bps} bps`) : "";
    $("cvrTitle").textContent = L(`CVR · ${k.f} fonlama${mTxt}`, `CVR · ${k.f} funding${mTxt}`);
    const traces = [];
    for (const c of curs) {
      const kc = Object.assign({}, k, { c }), C = cvrM(kc);
      if (!C.some((p) => p.y != null)) continue;
      const P = pair(c, k.f, k.freq), xs = C.map((p) => P.iso[p.t]), ys = C.map((p) => p.y), tgt = c === k.c;
      const cd = C.map((p) => [ppt(p.carry, 2), pct(p.vol, 1), rateTxt(p.rc), rateTxt(p.rf), p.proxy ? L(" · alternatif faiz", " · proxy rate") : ""]);
      const base = { type: "scatter", mode: tgt ? "lines+markers" : "lines", marker: { size: 3 }, name: c, legendgroup: c, line: { color: COLOR[c], width: tgt ? 2.6 : 1.5 },
        customdata: cd, hovertemplate: `${c}: %{y:.2f} <span style="color:#6b7682">(${L("faiz farkı", "rate differential")} %{customdata[0]}, σ %{customdata[1]}; ${c} %{customdata[2]} · ${k.f} %{customdata[3]}%{customdata[4]})</span><extra></extra>` };
      const ts = splitTraces(xs, ys, C.map((p) => p.proxy), base, `${c} (${L("alternatif faiz", "proxy rate")})`);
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
    const layout = baseLayout(L("Faiz farkı / yıllık kur volatilitesi", "Interest rate differential / annualised FX volatility"));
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
    $("cvrNote").textContent = traces.some((t) => t.line && t.line.dash && t.y.some((v) => v != null)) ? L("Kesikli çizgi: alternatif faiz.", "Dashed line: proxy rate.") : "";
  }

  // ── CVR ayrıştırması: Δln CVR = Δln faiz farkı − Δln kur volatilitesi ────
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
  /* U: CVR arttı; D yalnız faiz farkından, B ikisinden, V faiz farkı azalırken (yalnız volatilite düştüğü için); X: CVR düştü */
  const decState = (e) => (e == null ? null : e.t <= 0 ? "X" : e.d <= 0 ? "V" : e.v <= 0 ? "D" : "B");
  S.decH = [3, 6, 12].includes(+safeGet("dzc-dec-h")) ? +safeGet("dzc-dec-h") : 12;
  function renderDec(k) {
    setSeg("decH", String(S.decH));
    const gd = $("decChart"), c = k.c, [lo, hi] = range(k), P = cvrParts(c, k), H = S.decH, m0 = Math.max(0, S.mOf[Math.max(0, lo)]), m1 = S.mOf[Math.min(hi, S.ND - 1)];
    $("decTitle").textContent = L(`CVR değişiminin kaynakları · ${c} · ${H} aylık`, `Drivers of CVR change · ${c} · ${H}-month`);
    const xs = [], E = [], cd = [];
    for (let m = m0; m <= m1; m++) { const e = decAt(P, m, H); xs.push(S.mIso[m]); E.push(e); const a = P[m - H], b = P[m]; cd.push(e ? [`${nf(a.cv, 2)} → ${nf(b.cv, 2)}`, `${nf(a.car, 1)} → ${nf(b.car, 1)}`, `${nf(a.vol, 1)} → ${nf(b.vol, 1)}`] : ["", "", ""]); }
    const ok = E.filter(Boolean);
    if (!ok.length) msg(gd, L("Hesap için CVR’nin iki ayda da pozitif olması gerekir.", "CVR must be positive in both months."));
    else {
      clearMsg(gd);
      const ab = ok.flatMap((e) => [Math.abs(e.d), Math.abs(e.v), Math.abs(e.t)]).sort((a, b) => a - b), cap = Math.max(60, ab[Math.floor(0.985 * ab.length)] * 1.25), cl = (v) => (v == null ? null : Math.max(-cap, Math.min(cap, v)));
      const bar = (key, name, col, q) => ({ type: "bar", name, x: xs, y: E.map((e) => (e ? cl(e[key]) : null)), width: 27 * 864e5, marker: { color: col }, customdata: E.map((e, i) => [e ? nf(e[key], 0) : "", cd[i][q]]), hovertemplate: `${name}: %{customdata[0]} (%{customdata[1]}${q === 1 ? L(" puan", " pp") : "%"})<extra></extra>` });
      const traces = [bar("d", L("Faiz farkının katkısı", "Contribution of the interest rate differential"), "#2474b0", 1), bar("v", L("Kur volatilitesinin katkısı", "Contribution of FX volatility"), "#ef8a00", 2),
        { type: "scatter", mode: "lines", name: L("CVR değişimi", "CVR change"), x: xs, y: E.map((e) => (e ? cl(e.t) : null)), connectgaps: false, customdata: E.map((e, i) => [e ? nf(e.t, 0) : "", cd[i][0]]), line: { color: css("--ink"), width: 1.8 }, hovertemplate: `<b>Δln CVR: %{customdata[0]}</b> (%{customdata[1]})<extra></extra>` }];
      const layout = baseLayout(L("Log değişim × 100", "Log change × 100")), sh = progShapes(c, k.prog), bg = [];
      for (let i = 0, a = null; i <= xs.length; i++) { const on = i < xs.length && decState(E[i]) === "V"; if (on && a == null) a = i; if (!on && a != null) { bg.push({ type: "rect", xref: "x", yref: "paper", x0: xs[a], x1: iso(mEnd(m0 + i - 1)), y0: 0, y1: 1, layer: "below", line: { width: 0 }, fillcolor: "rgba(239,138,0,0.20)" }); a = null; } }
      layout.barmode = "relative"; layout.bargap = 0; layout.shapes = [...sh.shapes, ...bg]; layout.annotations = sh.ann; layout.xaxis.range = [iso(lo), iso(hi)];
      const pos = Math.max(...ok.map((e) => Math.max(0, cl(e.d)) + Math.max(0, cl(e.v)))), neg = Math.min(...ok.map((e) => Math.min(0, cl(e.d)) + Math.min(0, cl(e.v))));
      layout.yaxis.range = [Math.max(-cap, neg) * 1.05, Math.min(cap, pos) * 1.05]; layout.yaxis.autorange = false;
      S.syncing = true; Plotly.react(gd, traces, tidyAnn(layout), plotConfig()); S.syncing = false;
      bindZoom(gd);
    }
  }

  // ── Kur baskısı endeksi (EMP) ────────────────────
  const EMP_C = 1, EMP_E = 1;   // risk şeridi eşikleri, sabit
  const empState = (cv, e) => (cv == null || e == null ? null : (cv >= EMP_C ? "H" : "L") + (e >= EMP_E ? "H" : "L"));   // CVR, EMP
  function renderEmp(k) {
    const gd = $("empChart"), c = k.c, [lo, hi] = range(k), E = empOf(c), cv = emMonthly("cvr", c, k), m0 = Math.max(0, S.mOf[Math.max(0, lo)]), m1 = S.mOf[Math.min(hi, S.ND - 1)];
    $("empTitle").textContent = L(`Kur baskısı endeksi (EMP) · USD/${c}`, `Exchange market pressure (EMP) · USD/${c}`);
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
        { type: "scatter", mode: "lines", name: "EMP", x: xs, y: e, customdata: cd, connectgaps: false, line: { color: css("--ink"), width: 2.6 }, hovertemplate: `<b>EMP %{y:.1f}</b> (${L("o ay", "that month")} %{customdata[2]}) · CVR %{customdata[1]}<extra></extra>` }];
      if (off.length) traces.push({ type: "scatter", mode: "markers", showlegend: false, x: off.map((i) => xs[i]), y: off.map((i) => (e[i] > 0 ? top * 0.97 : bot * 0.97)), marker: { symbol: off.map((i) => (e[i] > 0 ? "triangle-up" : "triangle-down")), size: 9, color: css("--loss") }, hoverinfo: "skip" });
      const layout = baseLayout(L("Standart sapma (3 aylık ortalama)", "Standard deviations (3-month average)")), sh = progShapes(c, k.prog), Y0 = 0.075, SH = 0.035;   // Y0: grafiğin alt sınırı; altındaki ince risk şeridi 0–SH
      const hh = [{ type: "rect", xref: "paper", yref: "paper", x0: 0, x1: 1, y0: 0, y1: SH, layer: "below", line: { width: 0 }, fillcolor: "rgba(120,130,140,0.12)" }];
      for (let m = m0, a = null, was = 0; m <= m1 + 1; m++) { const on = m <= m1 && empState(cv[m], E.emp3[m]) === "HH" ? (E.rs3[m] >= E.fx3[m] ? 2 : 1) : 0; if (a != null && on !== was) { hh.push({ type: "rect", xref: "x", yref: "paper", x0: S.mIso[a], x1: iso(mEnd(m - 1)), y0: 0, y1: SH, layer: "above", line: { width: 0 }, fillcolor: was === 2 ? "#b71c1c" : "#ee9a9a" }); a = null; } if (on && a == null) a = m; was = on; }
      layout.barmode = "relative"; layout.bargap = 0;
      layout.shapes = [...sh.shapes.map((s) => ({ ...s, y0: Y0 })), ...hh, { type: "line", xref: "paper", x0: 0, x1: 1, y0: EMP_E, y1: EMP_E, line: { color: css("--loss"), width: 1, dash: "dot" } }];
      layout.yaxis.domain = [Y0, 1]; layout.xaxis.anchor = "free"; layout.xaxis.position = 0;
      layout.annotations = [...sh.ann, { xref: "paper", yref: "paper", x: 0, y: SH / 2, xanchor: "right", yanchor: "middle", xshift: -6, showarrow: false, text: "Risk", font: { size: 11, color: css("--muted") } }];
      layout.xaxis.range = [iso(lo), iso(hi)]; layout.yaxis.range = [bot, top]; layout.yaxis.autorange = false;
      S.syncing = true; Plotly.react(gd, traces, tidyAnn(layout), plotConfig()); S.syncing = false;
      bindZoom(gd);
    }
  }
  function bindEmp() {
    $("decH").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; S.decH = +b.dataset.v; safeSet("dzc-dec-h", b.dataset.v); renderDec(cfg()); });
  }
  // ── Diğer ülkelere göre faiz farkı ─────────────────────────────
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
      const fcc = ccRate(k.f, rf + k.bps / 100, convFor(k.f, pf, k.conv, m), m), car = {}, prx = {};
      let sum = 0, n = 0;
      for (const c of members) {
        const [r, px] = rateM(c, m, k.proxy);
        if (r == null) continue;
        const v = ccRate(c, r, convFor(c, px, k.conv, m), m) - fcc; if (!isFinite(v)) continue;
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
    $("premTitle").textContent = L(`Diğer ülkelere göre faiz farkı · ${k.c}`, `Rate differential vs EM peers · ${k.c}`);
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
        hovertemplate: `${c}: %{y:.1f} ${L("puan", "pp")} <span style="color:#6b7682">(${L("kendi faiz farkı", "own differential")} %{customdata[0]}, ${L("diğerlerinin ortalaması", "average of others")} %{customdata[1]}, %{customdata[2]} ${L("ülke", "countries")})</span><extra></extra>` };
      const ts = splitTraces(xs, ys, fl, base, `${c} (${L("alternatif faiz", "proxy rate")})`);
      ts.forEach((tr) => { tr.customdata = cd; tr.legendgroup = c; });
      traces.push(...ts);
    }
    if (!traces.length) return msg(gd, L("Karşılaştırma için en az iki başka ülkenin faiz verisi gerekir.", "Rate data for at least two other countries are needed."));
    clearMsg(gd);
    const layout = baseLayout(L("Diğer ülkelere göre faiz farkı (yüzde puan)", "Rate differential vs EM peers (pp)"));
    const sh = progShapes(k.c, k.prog);
    layout.shapes = sh.shapes; layout.annotations = sh.ann;
    layout.xaxis.range = [iso(lo), iso(hi)];
    const ax = peerAxis(traces, k.c, iso(lo), iso(hi), { zero: true, unit: L(" puan", " pp") });
    noLegend(layout);
    layout.yaxis.range = ax.range; layout.yaxis.autorange = false;
    S.syncing = true; Plotly.react(gd, [...traces, ...ax.edge], tidyAnn(layout), plotConfig()); S.syncing = false;
    bindZoom(gd);
  }

  // ── Volatilitede düşüş (30/252 gün) ─────────────────────
  /* Daily_FX_Return = ln(FX_t / FX_t−1), günlük kur (fonlama birimi başına hedef)
     FX_Vol_30D  = std(son 30 günlük getiri) · √252,  FX_Vol_252D = std(son 252 günlük getiri) · √252
     Oran = Vol_30D / Vol_252D,  Düşüş % = (1 − Oran) · 100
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
      if (n < W) return NaN;                   // pencerede 31 günden uzun kur boşluğu var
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
    $("compTitle").textContent = L(`Volatilitede düşüş · ${k.f} · 30/252 gün`, `Volatility decline · ${k.f} · 30/252 days`);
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
    if (!traces.length) return msg(gd, L("Bu dönem için yeterli günlük kur verisi yok.", "Not enough daily FX data for this period."));
    clearMsg(gd);
    const layout = baseLayout(L("Düşüş (%): (1 − Vol30 / Vol252) × 100", "Decline (%): (1 − Vol30 / Vol252) × 100"));
    const sh = progShapes(k.c, k.prog);
    layout.shapes = [...sh.shapes]; layout.annotations = sh.ann;
    layout.xaxis.range = [iso(lo), iso(hi)];
    const ax = peerAxis(traces, k.c, iso(lo), iso(hi), { zero: true, cap: 100, dec: 0, unit: "%", tq: [0.05, 0.95] });
    noLegend(layout);
    layout.yaxis.range = ax.range; layout.yaxis.autorange = false; layout.yaxis.ticksuffix = "%";
    S.syncing = true; Plotly.react(gd, [...traces, ...ax.edge], tidyAnn(layout), plotConfig()); S.syncing = false;
    bindZoom(gd);
  }

  function renderVol(k) {
    const gd = $("volChart"), [lo, hi] = range(k), curs = riskCurs(k);
    const W = k.freq === "m" ? Math.max(k.win, 365) : k.win;
    const wTxt = { 30: L("1 ay", "1 month"), 91: L("3 ay", "3 months"), 365: L("1 yıl", "1 year") }[W];
    setSeg("winSeg2", segVal("winSeg"));                 // CVR üstündeki seçimin aynısı
    $("volTitle").textContent = L(`Yıllıklandırılmış kur volatilitesi · ${k.f} · ${wTxt}`, `Annualised FX volatility · ${k.f} · ${wTxt}`);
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
    const layout = baseLayout(L("Yıllıklandırılmış volatilite (%)", "Annualised volatility (%)"));
    const sh = progShapes(k.c, k.prog);
    layout.shapes = sh.shapes; layout.annotations = sh.ann;
    layout.xaxis.range = [iso(lo), iso(hi)];
    const ax = peerAxis(traces, k.c, iso(lo), iso(hi), { zero: true, floor: 0, unit: "%" });
    noLegend(layout);
    layout.yaxis.range = ax.range; layout.yaxis.autorange = false; layout.yaxis.ticksuffix = "%";
    S.syncing = true; Plotly.react(gd, [...traces, ...ax.edge], tidyAnn(layout), plotConfig()); S.syncing = false;
    S.volOff = ax.n;
    bindZoom(gd);
  }
  function beRow(label, rows, P) {
    if (!rows.length) return `<tr><td class="l">${label}</td><td colspan="5" class="dim">${L("tamamlanmış işlem yok", "no completed trades")}</td></tr>`;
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
    let h = `<thead><tr><th class="l">${L("Açılış dönemi", "Opening window")}</th><th>${L("İşlem", "Trades")}</th><th>${L("Medyan başabaş eşiği", "Median break-even threshold")}</th>` +
      `<th>${L("Medyan kur değişimi", "Median FX change")}</th><th>${L("Eşiği aşan işlemlerin payı", "Share of trades above threshold")}</th><th>${L("En büyük aşım", "Largest excess")}</th></tr></thead><tbody>`;
    const [f0, f1] = fullRange(k), nmR = (tr, en, a, b) => L(`${tr} (${fdate(iso(a))} – ${fdate(iso(b))})`, `${en} (${fdate(iso(a))} – ${fdate(iso(b))})`);
    h += beRow(nmR("Tüm tarih", "Full history", f0, f1), inRange(rows, P, f0, f1), P);
    if (S.range) h += beRow(nmR("Grafikteki aralık", "Chart range", lo, hi), inRange(rows, P, lo, hi), P);
    for (const p of S.P.filter((q) => q.cur === k.c)) h += beRow(esc(pLabel(p)), inRange(rows, P, dnum(p.start), pEnd(p)), P);
    $("beTable").innerHTML = h + "</tbody>";
    $("beNote").textContent = L(
      `Kur artışı başabaş eşiğini aşarsa işlem zarar eder. Eşik gerçekleşen faizlerle hesaplanır.`,
      `A trade loses money when depreciation exceeds the break-even threshold, which is based on realised rates.`);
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
    const gd = $("tailChart"), w0 = statWin(k, "tailScope"), P = pair(k.c, k.f, k.freq), rows = tailRows(k, w0.lo, w0.hi);
    $("tailScope").innerHTML = scopeSeg(w0) + `<div class="scope"><b>${w0.txt}</b>${rows.length ? ` · ${fdate(P.iso[rows[0].i])} – ${fdate(P.iso[rows[rows.length - 1].i])} · ${nf(rows.length)} ${L("işlem", "trades")}` : ""}</div>`;
    if (rows.length < 20) { $("tailKpis").innerHTML = ""; return msg(gd, L("Bu dönem ve vade için yeterli tamamlanmış işlem yok.", "Not enough completed trades for this period and holding period.")); }
    clearMsg(gd);
    k = Object.assign({}, k, { ann: segVal("tailAnnSeg") === "ann" });
    const val = (p) => (k.ann ? p.ann : p.r), rs = rows.map((p) => (val(p) == null ? -Infinity : val(p))).sort((a, b) => a - b);
    const kq = Math.max(1, Math.ceil(0.05 * rs.length)), varq = rs[kq - 1], es = rs.slice(0, kq).reduce((a, b) => a + b, 0) / kq;
    let w = rows[0];
    for (const p of rows) if (p.mae < w.mae) w = p;
    const medMae = median(rows.map((p) => p.mae)), annTxt = k.ann ? L(" · yıllıklandırılmış", " · annualised") : "";
    const tile = (lab, v, sub) => `<div class="kpi"><span class="kpi-l">${lab}</span><b class="kpi-v${v < 0 ? " neg" : v > 0 ? " pos" : ""}">${pct(v)}</b><span class="kpi-s">${sub}</span></div>`;
    $("tailKpis").className = "kpis k3";
    $("tailKpis").innerHTML =
      tile(L("%95 VaR (getiri eşiği)", "95% VaR (return threshold)"), varq, L(`${nf(rows.length)} işlemin en kötü %5'i (${nf(kq)})${annTxt}`, `worst 5% of ${nf(rows.length)} trades (${nf(kq)})${annTxt}`)) +
      tile(L("Beklenen kayıp (ES)", "Expected shortfall (ES)"), es, L(`En düşük ${nf(kq)} getirinin ortalaması${annTxt}`, `average of the worst ${nf(kq)} trades${annTxt}`)) +
      tile(L("Vade içi en büyük zarar (MAE)", "Maximum adverse excursion (MAE)"), w.mae, L(`${fdate(P.iso[w.i])} açılış, kapanış ${pct(w.r)} · medyan MAE ${pct(medMae)}`, `opened ${fdate(P.iso[w.i])}, closed ${pct(w.r)} · median MAE ${pct(medMae)}`));
    // histogram: sıfır her zaman kutu sınırı; %0,5–%99,5 dışı kenar kutularında
    const xs = rows.map(val).filter((v) => v != null).map((v) => v * 100), fin = (v, z) => (isFinite(v) ? v : z), xsS = [...xs].sort((a, b) => a - b), q = (v, z) => v[Math.min(v.length - 1, Math.max(0, Math.floor(z * (v.length - 1))))];
    const lo0 = Math.min(q(xsS, 0.005), fin(es, 0) * 100, 0), hi0 = Math.max(q(xsS, k.ann && k.n < 365 ? 0.95 : 0.995), 0);
    const raw = Math.max((hi0 - lo0) / 70, 1e-6), mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const size = [1, 2, 2.5, 5, 10].map((f) => f * mag).find((v) => v >= raw) || raw;
    const start = Math.floor(lo0 / size) * size, nb = Math.max(1, Math.ceil((hi0 - start) / size + 1e-9)), cnt = new Array(nb).fill(0);
    for (const x of xs) cnt[Math.min(nb - 1, Math.max(0, Math.floor((x - start) / size)))]++;
    const ctr = cnt.map((_, b) => start + (b + 0.5) * size), vq = varq * 100;
    const col = ctr.map((c) => (c >= 0 ? css("--gain") : c + size / 2 <= vq + 1e-9 ? "#9b1c1c" : css("--loss")));
    const layout = baseLayout(L("İşlem sayısı", "Number of trades"));
    Object.assign(layout, { hovermode: "closest", showlegend: false, dragmode: false });
    layout.xaxis = { showgrid: false, zeroline: true, zerolinecolor: css("--ink"), fixedrange: true, ticksuffix: "%", exponentformat: "none", separatethousands: true, linecolor: css("--ink-2"),
      title: { text: k.ann ? L("Yıllıklandırılmış getiri", "Annualised return") : L(`${nf(k.n)} günlük getiri`, `${nf(k.n)}-day return`), font: { color: css("--muted"), size: 12 } } };
    layout.shapes = [[vq, css("--loss"), "dash"], [es * 100, "#9b1c1c", "dot"]].filter(([x]) => isFinite(x)).map(([x, c, d]) => ({ type: "line", xref: "x", yref: "paper", x0: x, x1: x, y0: 0, y1: 1, line: { color: c, width: 1.4, dash: d } }));
    // ad ve değer çizginin üstünde: VaR sağda, ES solda (yakın olduklarında çakışmasın); üst boşluk getiri ölçüsü düğmesi için
    layout.margin.t = 80;
    layout.annotations = [[vq, L("%95 VaR", "95% VaR"), css("--loss"), "left", -4], [es * 100, "ES", "#9b1c1c", "right", 4]].filter(([x]) => isFinite(x)).map(([x, t, c, xanchor, xshift]) => ({ x, y: 1, xref: "x", yref: "paper", xanchor, xshift, yanchor: "bottom", showarrow: false,
      text: `<b>${t}</b> ${pct(x / 100, 1)}`, font: { size: 12, color: c } }));
    Plotly.react(gd, [{ type: "bar", x: ctr, y: cnt, width: size * 0.92, marker: { color: col },
      customdata: ctr.map((c) => [pct((c - size / 2) / 100), pct((c + size / 2) / 100)]),
      hovertemplate: L("%{customdata[0]} – %{customdata[1]}: %{y} işlem<extra></extra>", "%{customdata[0]} – %{customdata[1]}: %{y} trades<extra></extra>") }], tidyAnn(layout), plotConfig());
  }

  // ── CVR ısı haritası (satırlar fonlama, sütunlar hedef, renk sınırı ±1,5) ──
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
    sl.value = Math.max(+sl.min, Math.min(+sl.max, m));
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
        annotations: [{ text: L("Bu ay seçili para birimlerinin faiz ve kur verisi birlikte bulunmuyor.", "No overlapping rate and FX data for the selected currencies this month."), showarrow: false, xref: "paper", yref: "paper", x: 0.5, y: 0.5,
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
          p.proxy ? L(" · alternatif faiz", " · proxy rate") : ""] : ["–", "–", "–", "–", "–", "", ""]);
        if (p && !p.peg && p.y != null && Math.abs(p.y) > lim) lim = Math.abs(p.y);
      });
      z.push(zr); text.push(tr); cd.push(cr);
    });
    lim = Math.min(lim, 1.5);            // uç değerler ölçeği sıkıştırmasın; değer hücrede yazılı
    const ink = css("--ink");
    const trace = { type: "heatmap", x: curs, y: funds.map(flab), z, text, customdata: cd, texttemplate: "%{text}", textfont: { size: narrow() ? 10 : 12.5, color: ink },
      colorscale: [[0, css("--loss")], [0.5, "#f7f7f7"], [1, css("--gain")]], zmid: 0, zmin: -lim, zmax: lim, xgap: 3, ygap: 3, hoverongaps: false,
      hovertemplate: `<b>%{x} / %{y}</b> · ${fmonth(mi)}<br>CVR: %{customdata[0]}<br>${L("Faiz farkı (marj dâhil)", "Interest rate differential (after spread)")}: %{customdata[1]}` +
        `<br>${L("Faizler", "Rates")}: %{x} %{customdata[3]} · %{y} %{customdata[4]}<br>${L("Kur volatilitesi", "FX volatility")}: %{customdata[2]} (%{customdata[5]})%{customdata[6]}<extra></extra>`,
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
        if ($("target").value !== c) S.ranges = {};
        $("target").value = c; $("fund").value = f;
        const d = S.mStart[+$("hmSlider").value];
        S.range = [Math.max(0, d - 3 * 365), Math.min(S.lastDay, d + 2 * 365)];
        stopPlay(); renderAll();
        $("cvrChart").scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
    const mTxt = k.bps ? L(` · fonlama marjı +${k.bps} bps`, ` · funding spread +${k.bps} bps`) : "";
    $("heatNote").textContent = L(
      `Volatilite dönemi günlük kurda 3 ay, aylık kurda (*) 1 yıl · ° alternatif faiz · σ düşük: volatilite %0,5’in altında${mTxt}`,
      `Volatility window: 3 months for daily FX, 1 year for monthly FX (*) · ° proxy rate · low σ: volatility below 0.5%${mTxt}`);
  }
  /* Oynat: ay ay, saniyede yaklaşık 7 ay; seçili aydan sona, sondaysa baştan */
  function startPlay() {
    const sl = $("hmSlider");
    if (+sl.value >= +sl.max) sl.value = sl.min;
    S.play = setInterval(() => {
      const v = Math.min(+sl.max, +sl.value + 1);
      setHeatMonth(v); renderHeat(cfg());
      if (v >= +sl.max) stopPlay();
    }, 150);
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
  /* Gözlem sayısı pencereli yıllık volatilite (30/252 oranındaki gibi): std(son W getiri) · √252 */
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
      if (n < W || n < 2) continue;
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
      if (rc != null && rf != null) { const v = ccRate(c, rc, convFor(c, pc, k.conv, mr), mr) - ccRate(k.f, rf + k.bps / 100, convFor(k.f, pf, k.conv, mr), mr); if (isFinite(v)) carry[t] = v; }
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
      `${winLabel(cc.win)} · Ağırlıklar: faiz farkı ${nf(cc.wC, 2)}, düşük volatilite ${nf(cc.wV, 2)}, prim ${nf(cc.wP, 2)}. Sepet: ${peersTxt}. Eşikler: ${nf(cc.hi)} ve ${nf(cc.ex)}.`,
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
    let h = `<thead><tr><th class="l">${L("Rejim", "Regime")}</th><th>${L("Başlangıç", "Start")}</th><th>${L("Bitiş", "End")}</th><th>${L("Süre (gün)", "Duration (days)")}</th><th>${L("Gözlem", "Observations")}</th><th>${L("En yüksek CDI", "Max CDI")}</th><th>${L("Reel değerlenme (dönem içinde)", "Real appreciation (within period)")}</th><th>${L("Rezerv (ay ithalat)", "Import cover (months)")}</th><th>${L("Cari denge (% GSYH)", "Current account (% of GDP)")}</th></tr></thead><tbody>`;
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
  /* CSV: dört pencere, üç sürüm, skorlar ve ham bileşenler */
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
  const PPI = "TRY~ppi";                              // sanal kod: Türkiye, yurt içi ÜFE bazlı REER (TCMB, 2020 = 100); REER ölçüleri TÜFE serisiyle aynı fonksiyonlardan geçer
  const MAC = (c) => S.MAC && (c === PPI ? (S.MAC.trReerPpi ? { reer: S.MAC.trReerPpi } : null) : S.MAC.cur[c]);
  const mIdx = (k) => k - S.macOff;                   // rates ayı → macro ayı (aynı başlangıç: fark 0)
  const reerAt = (c, m) => { const e = MAC(c); const v = e ? e.reer[mIdx(m)] : null; return v == null ? null : v; };
  const reer12 = (c, m) => { const a = reerAt(c, m), b = reerAt(c, m - 12); return a == null || b == null ? null : (a / b - 1) * 100; };
  const reerCum = (c, m0, m1) => { const a = reerAt(c, m0), b = reerAt(c, m1); return a == null || b == null ? null : (b / a - 1) * 100; };
  /* Son 12 ayında IMF ithalatı DTÖ toplamının %85'inin altında kalan yıl varsa: karşılama süresini DTÖ ithalatına çeviren çarpan, yoksa null */
  const impLow = (c, m) => { const o = (MAC(c) || {}).impLow; if (!o) return null; let s = 0, hit = false; for (let j = m - 11; j <= m; j++) { const y = o[(S.mIso[j] || "").slice(0, 4)]; if (y) hit = true; s += 1 / (y || 1); } return hit ? 12 / s : null; };
  const LOWTXT = () => L("† İthalat verisi eksik, süre olduğundan uzun görünür.", "† Import data are incomplete, so cover is overstated.");
  const resMAt = (c, m) => { const e = MAC(c); const v = e ? e.resM[mIdx(m)] : null; return v == null ? null : v; };
  const caAt = (c, m) => { const e = MAC(c); if (!e) return null; const v = e.ca[S.mIso[m].slice(0, 4)]; return v == null ? null : v; };
  const SRC = (c, m) => { const e = MAC(c); const v = e ? e.reerSrc[mIdx(m)] : 0; return v === 1 ? "BIS" : v === 2 ? "IMF" : v === 3 ? "OECD" : v === 4 ? L("TÜFE bazlı", "CPI proxy") : ""; };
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
    draw("resChart", [{ type: "scatter", mode: "lines", name: L("İthalat karşılama süresi (ay)", "Import cover (months)"), x: xs, y: rm, customdata: cdC, connectgaps: false,
      line: { color: css("--gain"), width: 1.8 }, hovertemplate: L("%{customdata[0]} aylık ithalat · %{customdata[1]} milyar USD<extra></extra>", "%{customdata[0]} months of imports · USD %{customdata[1]} bn<extra></extra>") }],
      L("Altın hariç rezervler / aylık ithalat (ay)", "Reserves ex gold / monthly imports (months)"));
    draw("caChart", [{ type: "scatter", mode: "lines", name: L("Cari denge (% GSYH)", "Current account (% of GDP)"), x: xs, y: ca, connectgaps: false,
      line: { color: css("--loss"), width: 1.8, shape: "hv" }, hovertemplate: `%{y:.1f}% ${L("GSYH", "of GDP")}<extra></extra>` }], L("Cari denge (% GSYH, yıllık)", "Current account (% of GDP, annual)"), "", { ticksuffix: "%" });
    const lk = S.MAC.links[c];
    $("macroNote").textContent = L(
      `Turuncu alanlar CDI ≥ ${nf(cc.hi)} dönemleri, mavi gölgeler ${c} programları. REER: BIS geniş sepet (1994+)${lk ? `; öncesi ${lk.src === 2 ? "IMF REER" : "TÜFE'ye dayalı ABD'ye karşı reel kur (vekil)"} ile zincirlendi (BIS döneminde 12 aylık değişim korelasyonu ${num(lk.corr12m, 2)})` : c === "UYU" ? "; Uruguay için yalnızca IMF REER" : ""}. Endeksin yükselmesi reel değerlenmedir. ${pm0 != null ? `Noktalı çizgi seçili programın başından (${fmonth(S.mIso[pm0])}) kümülatif reel değerlenme. ` : ""}Rezervler: IMF, altın hariç, son 12 ayın ortalama aylık ithalatına oranı. Cari denge: Dünya Bankası, yıllık, yalnızca gerçekleşen.`,
      `Orange areas are CDI ≥ ${nf(cc.hi)} periods, blue shading marks ${c} programs. REER: BIS broad basket (1994+)${lk ? `; earlier chained with ${lk.src === 2 ? "IMF REER" : "a CPI-based real rate against USD (proxy)"} (12-month change correlation in the BIS period ${num(lk.corr12m, 2)})` : c === "UYU" ? "; IMF REER only for Uruguay" : ""}. A rising index is real appreciation. ${pm0 != null ? `The dotted line is cumulative real appreciation since the selected program's start (${fmonth(S.mIso[pm0])}). ` : ""}Reserves: IMF, excluding gold, relative to average monthly imports over the last 12 months. Current account: World Bank, annual, actual data only.`);
    // CDI gruplarına göre makro göstergeler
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
    let h = `<thead><tr><th class="l">CDI</th><th>${L("Ay", "Months")}</th><th>${L("Medyan REER 12 aylık değişim", "Median REER 12-month change")}</th><th>${L("Medyan rezerv (ay ithalat)", "Median import cover (months)")}</th><th>${L("Medyan cari denge (% GSYH)", "Median current account (% of GDP)")}</th></tr></thead><tbody>`;
    B.forEach(([, , lab], bi) => { const a = acc[bi]; h += `<tr><td class="l">${lab}</td><td>${nf(a.n)}</td>${cell(a.r, (x) => pct(x / 100, 1))}${cell(a.rm, (x) => nf(x, 1))}${cell(a.ca, (x) => pct(x / 100, 1))}</tr>`; });
    $("macroTable").innerHTML = h + "</tbody>";
    $("macroTableNote").textContent = L("CDI önceki ayın faizlerine dayanır. ", "CDI uses prior-month rates. ") + lagTxt() + ". " + L(
      `${pool ? "Tüm para birimleri ve dönemler" : `${c}, seçili dönem`} · Ay sonu CDI düzeyine göre medyan ve gözlem sayısı. En az 6 gözlem gerekir.`,
      `${pool ? "All currencies and dates" : `${c}, selected dates`} · Median and count by month-end CDI. At least 6 observations are required.`);
  }

  // ── Makro sekmesi: kriz ile normalleşmeyi ayıran göstergeler ──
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
  /* Mal ticareti (macro.json expBn / impBn, 1957-01'den aylık): f = m | q | a. Çeyrek ve yıl yalnızca bütün ayları varsa toplanır. */
  function tradeSer(c, key, f) {
    const e = MAC(c), a = (e && e[key]) || [], y0 = +S.MAC.start.slice(0, 4), n = f === "a" ? 12 : f === "q" ? 3 : 1, o = { x: [], y: [], k: [], f: f.toUpperCase() };
    for (let i = 0; i + n <= a.length; i += n) {
      const w = a.slice(i, i + n), y = y0 + Math.floor(i / 12), m = i % 12;
      const p = f === "a" ? String(y) : f === "q" ? `${y}-Q${m / 3 + 1}` : `${y}-${String(m + 1).padStart(2, "0")}`;
      o.k.push(p); o.x.push(f === "a" ? yMid(p) : f === "q" ? qMid(p) : p + "-01"); o.y.push(w.some((v) => v == null) ? null : w.reduce((s, v) => s + v, 0));
    }
    return o;
  }
  const tradeWto = (c, key) => { const o = (MAC(c) || {})[key] || {}, ys = Object.keys(o).sort(); return { x: ys.map(yMid), y: ys.map((y) => o[y]), k: ys, f: "A" }; };
  /* Lejantta kaynak: serinin adının sonuna kısa kaynak adı eklenir; üzerine gelince çıkan kutuda yalnız ad kalır */
  const SRCN = { imf: ["IMF", "IMF"], wb: ["Dünya Bankası", "World Bank"], bis: ["BIS", "BIS"], tc: ["TCMB", "CBRT"], tu: ["TÜİK", "TurkStat"], ilo: ["ILO", "ILO"], wto: ["DTÖ", "WTO"], mof: ["Hazine ve Maliye Bakanlığı", "Ministry of Treasury and Finance"], gus: ["GUS", "GUS"], oecd: ["OECD", "OECD"],
    nso: ["ulusal istatistik kurumu", "national statistics office"], cb: ["ulusal merkez bankası", "national central bank"], bcb: ["Brezilya Merkez Bankası", "Central Bank of Brazil"], calc: ["hesaplama", "own calculation"],
    es: ["Eurostat", "Eurostat"], hmb: ["Hazine ihaleleri", "Treasury auctions"], stn: ["Tesouro Direto", "Tesouro Direto"], cepal: ["CEPAL", "ECLAC"] };
  const srcT = (tr, ...k) => { const n = [...new Set(k.filter(Boolean))].map((x) => SRCN[x][isEN() ? 1 : 0]).join(", "); if (n) tr.name = /\)$/.test(tr.name) ? tr.name.replace(/\(([^()]*)\)$/, `(${n}, $1)`) : `${tr.name} (${n})`; return tr; };

  /* Faiz ailesi: tek gösterge ("rate") altında dört seri. Anahtar: [tr, en, renk, çizgi] */
  const RT = { pol: ["Politika faizi", "Policy rate", "#1c2733", "dash"], rate: ["Gecelik faiz", "Overnight rate", "#2474b0", "solid"], y2: ["2 yıllık tahvil faizi", "2-year bond yield", "#ef8a00", "dot"], y10: ["10 yıllık tahvil faizi", "10-year bond yield", "#d62728", "dashdot"] };
  const RTK = Object.keys(RT), RTS = { all: ["Tümü", "All"], pol: ["Politika", "Policy"], rate: ["Gecelik", "Overnight"], y2: ["2 yıl", "2Y"], y10: ["10 yıl", "10Y"] };
  const yldAt = (c, key, m) => { const e = S.MAC && S.MAC.yld && S.MAC.yld[c] && S.MAC.yld[c][key]; const v = e ? e[1][mIdx(m) - e[0]] : null; return v == null ? null : v; };
  const dolAt = (key, m) => { const a = S.MAC && S.MAC.dol && S.MAC.dol[key], v = a ? a[mIdx(m)] : null; return v == null ? null : v; };      // mevduat dolarizasyonu, %
  const yldSrc = (c, key) => (((S.MAC.yldSrc || {})[c] || {})[key] || []).map((s) => ({ BIS: "bis", IMF: "imf", OECD: "oecd", Eurostat: "es", HMB: "hmb", STN: "stn", CEPAL: "cepal" }[s] || "cb"));
  const y2Name = (c) => ({ ZAR: L("0–3 yıllık tahvil faizi", "0–3 year bond yield"), MXN: L("1 yıllık hazine bonosu faizi", "1-year Treasury bill yield"), HUF: L("2 yıllık faiz takası", "2-year interest rate swap") }[c] || L(...RT.y2));
  /* En çok altı aylık boşlukların iki yanı birleştirilir: aradaki boş noktalar çıkarılır */
  const gapKeep = (y) => { const o = []; let q = 0; while (q < y.length) { if (y[q] != null) { o.push(q++); continue; } let e = q; while (e < y.length && y[e] == null) e++; if (!(q > 0 && e < y.length && e - q <= 6)) for (let i = q; i < e; i++) o.push(i); q = e; } return o; };
  const gapJoin = (x, y) => { const g = gapKeep(y); return { x: g.map((i) => x[i]), y: g.map((i) => y[i]) }; };

  /* Çift eksenli grafikte her serinin adına ekseni yazılır: "Ad (kaynak, sol eksen)" */
  const axisNames = (traces) => {
    const on = (t) => t.y && t.y.some((v) => v != null), R = (t) => t.yaxis === "y2";
    if (!traces.some((t) => on(t) && R(t)) || !traces.some((t) => on(t) && !R(t))) return;
    for (const t of traces) if (!/(sağ|sol) eksen|(right|left) axis/.test(t.name)) { const a = R(t) ? L("sağ eksen", "right axis") : L("sol eksen", "left axis"); t.name = /\)$/.test(t.name) ? t.name.replace(/\)$/, `, ${a})`) : `${t.name} (${a})`; }
  };

  /* Alt boşluk çizimden sonra gerçek lejant yüksekliğine eşitlenir (genişlik değişince satır sayısı da değişir); çizim alanı aynı kalır */
  function fitLegend(gd) {
    if (!gd.__fit) { gd.__fit = true; gd.on("plotly_afterplot", () => fitLegend(gd)); }
    const fl = gd._fullLayout, el = gd.querySelector(".legend");
    if (gd.__fitting || !gd.offsetHeight || !fl || !gd.data || !gd.data.length) return;
    const need = el ? Math.round(el.getBBox().height) + 34 : 32, d = need - fl.margin.b;
    if (Math.abs(d) < 4) return;
    gd.__fitting = true; gd.style.height = `${gd.offsetHeight + d}px`;
    Plotly.relayout(gd, { "margin.b": need, height: null, autosize: true }).then(() => { gd.__fitting = false; }, () => { gd.__fitting = false; });
  }

  S.qv = { mkGrowFreq: "a" }; S.volView = "lvl"; S.impFreq = "q";   // Makro sekmesinin açılış görünümü
  function renderMakro(k) {
    const c = k.c, [lo, hi] = range(k), A0 = iso(lo - 400), B0 = iso(hi + 400), sh = mkShapes(c);
    renderShChecks(c);
    $("mkTitle").textContent = L(`Makroekonomik göstergeler · ${cn(c)}`, `Macroeconomic indicators · ${cn(c)}`);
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
      layout.yaxis.autorange = true; layout.barmode = opts.barmode || "relative"; layout.bargap = 0.1;
      if (opts.yr) { layout.yaxis.autorange = false; layout.yaxis.range = opts.yr; }
      layout.legend = { orientation: "h", x: 0, xref: "paper", yref: "container", y: 0, yanchor: "bottom", font: { size: 12 } }; layout.margin.b = 57; layout.margin.t = 18;   // lejant kutunun en altında: yıl etiketlerine binmez   // lejant altta: üstteki olay işaretleri ve program etiketleri açık kalsın
      layout.shapes = [...sh.shapes, ...(opts.shapes || [])]; layout.annotations = sh.ann;
      if (TITLED.has(id)) inTitle(layout, opts.title || L(...MK_NAME[id]));
      if (opts.y2) layout.yaxis2 = Object.assign({ overlaying: "y", side: "right", showgrid: false, zeroline: false, fixedrange: true, title: { text: opts.y2, font: { color: css("--muted"), size: 12 } } }, opts.y2x || {});
      if (opts.y2) axisNames(traces);
      if (opts.suffix) layout.yaxis.ticksuffix = opts.suffix;
      if (opts.zero) layout.yaxis.rangemode = "tozero";
      if (opts.log) {                                       // 1-2-5 çizgileri; aralık üç basamağı aşarsa yalnız 10'un katları
        const v = traces.flatMap((t) => t.y.filter((z) => z > 0)), wide = Math.log10(Math.max(...v) / Math.min(...v)) > 3, tv = Array.from({ length: 36 }, (_, i) => [1, 2, 5][i % 3] * 10 ** (Math.floor(i / 3) - 3)).filter((_, i) => !wide || i % 3 === 0);
        Object.assign(layout.yaxis, { type: "log", tickvals: tv, ticktext: tv.map((z) => nf(z, z < 1 ? 2 : 0) + (opts.suffix || "")) });
      }
      layout.margin.r = opts.y2 ? 60 : layout.margin.r;
      {                                                       // lejant satırı arttıkça alt boşluk ve kutu yüksekliği artar
        gd.style.height = "";
        if (narrow()) for (const t of traces) if (t.name.length > 38) t.name = t.name.replace(/ \(([^()]*)\)$/, "<br>($1)");     // dar ekranda kaynak alt satırda
        const nm = [...new Set(traces.filter((t) => t.y.some((v) => v != null)).map((t) => t.name))], wd = nm.map((n) => Math.max(...n.split("<br>").map((q) => q.length)) * 6.4 + 48);
        const W = Math.max(180, gd.clientWidth - layout.margin.l - layout.margin.r), per = wd.reduce((a, b) => a + b, 0) <= W ? nm.length : Math.max(1, Math.floor(W / Math.max(...wd)));
        let rows = 0; for (let q = 0; q < nm.length; q += per) rows += nm.slice(q, q + per).some((n) => n.includes("<br>")) ? 1.8 : 1;   // sütunlar en uzun ada göre
        // alt boşluk = yıl etiketleri + lejant; çizim alanı her grafikte aynı kalır. Tek serili grafikte lejant yoktur
        if (nm.length < 2) rows = 0;
        const hb = gd.clientHeight; layout.margin.b = rows ? 34 + 19 * rows : 32; if (hb > 150) gd.style.height = `${hb - 82 + layout.margin.b}px`;
      }
      periodHover(layout, traces);
      S.syncing = true; Plotly.react(gd, traces, tidyAnn(layout), plotConfig());
      if (gd.offsetHeight > 150 && Math.abs(gd._fullLayout.height - gd.offsetHeight) > 1) Plotly.Plots.resize(gd);     // kutu yüksekliği değiştiyse grafik de uyar
      S.syncing = false;
      bindZoom(gd); fitLegend(gd);
    };
    // 0) enflasyon: hedef ve fonlama dövizinin 12 aylık TÜFE enflasyonu (aylık); %300'ü aşarsa log ölçek
    {
      const mi0 = Math.max(0, S.mOf[Math.max(0, lo - 400)]), mi1 = S.mOf[Math.min(hi, S.ND - 1)], ix = [], ic = [], iFd = [];
      const iS = (S.MAC.infSrc[c] || []).slice(mIdx(mi0), mIdx(mi1) + 1), iK = [iS.some((v) => v === 1 || v === 2) && "imf", iS.includes(4) && "gus", iS.includes(3) && (c === "TRY" ? "tu" : "nso")];
      for (let m = mi0; m <= mi1; m++) { ix.push(S.mIso[m]); ic.push(infAt(c, m)); iFd.push(infAt(k.f, m)); }
      const big = ic.some((v) => v != null && v > 300);
      draw("mkInf", [srcT(line({ x: ix, y: ic }, cn(c), css("--accent"), { mode: "lines" }), ...iK),
        srcT(Object.assign(line({ x: ix, y: iFd }, L("ABD", "United States"), css("--loss"), { mode: "lines" }), { line: { color: css("--loss"), width: 1.5, dash: "dot" } }), "imf")],
        L("Yıllık TÜFE değişimi, %", "CPI, % y/y") + (big ? L(" · log ölçek", " · log scale") : ""), { suffix: "%", ...(big ? { log: true } : {}) });
    }
    // faizler: politika, gecelik, 2 ve 10 yıl tek grafikte; alternatif gecelik seri noktalı. Altı aya kadar boşluklar (ihalesiz aylar) birleştirilir
    {
      const mi0 = Math.max(0, S.mOf[Math.max(0, lo - 400)]), mi1 = S.mOf[Math.min(hi, S.ND - 1)], ix = [], on = [], px = []; let all = [];
      const alt = (z) => rateM(c, z, true)[1] || (c === "MXN" && S.mIso[z] < "1995-01");      // MXN: 1995 öncesi 28 günlük faiz
      for (let m = mi0; m <= mi1; m++) { const r = rateM(c, m, true)[0], p = alt(m), near = (z) => z >= mi0 && z <= mi1 && alt(z); ix.push(S.mIso[m]); on.push(p ? null : r); px.push(p || near(m - 1) || near(m + 1) ? r : null); }
      const Y = (key) => gapJoin(ix, ix.map((_, i) => yldAt(c, key, mi0 + i))), ln = (s, key, name, src, extra) => srcT(line(s, name, RT[key][2], Object.assign({ mode: "lines" }, extra)), ...src);
      const tr = [ln(Y("pol"), "pol", L(...RT.pol), yldSrc(c, "pol"), { line: { color: RT.pol[2], width: 1.8, shape: "hv" } }), ln({ x: ix, y: on }, "rate", L(...RT.rate), { TRY: ["oecd", "tc"], HUF: ["oecd"], ILS: ["oecd"], INR: ["imf", "cb"], MXN: ["cb"], CLP: ["imf", "cb"], IDR: ["imf", "cb"], RUB: ["imf", "cb"] }[c] || ["imf"]),
        ln({ x: ix, y: px }, "rate", L("Gecelik faiz, alternatif seri", "Overnight rate, alternative series"), [], { line: { color: RT.rate[2], width: 1.6, dash: "dot" } }),
        ln(Y("y2"), "y2", y2Name(c), yldSrc(c, "y2")), ln(Y("y10"), "y10", L(...RT.y10), yldSrc(c, "y10"))].filter((t) => t.y.some((v, i) => v != null && t.x[i] >= iso(lo) && t.x[i] <= iso(hi)));
      for (const t of tr) all = all.concat(t.y.filter((v) => v != null));
      const big = all.length && Math.max(...all) > 300 && all.every((v) => v > 0);
      draw("mkRates", tr, L("Yıllık, %", "% per year") + (big ? L(" · log ölçek", " · log scale") : ""), { suffix: "%", ...(big ? { log: true } : {}) });
      // reel faiz: geçmiş 12 aylık TÜFE ile
      const rl = (y) => ({ x: ix, y: y.map((v, i) => realRate(v, infAt(c, mi0 + i))) }), pol = ix.map((_, i) => yldAt(c, "pol", mi0 + i));
      const rt = [ln(rl(pol), "pol", L("Reel politika faizi", "Real policy rate"), [], { line: { color: RT.pol[2], width: 1.8 } }), ln(rl(on), "rate", L("Reel gecelik faiz", "Real overnight rate"), []),
        ln(rl(px), "rate", L("Reel gecelik faiz, alternatif seri", "Real overnight rate, alternative series"), [], { line: { color: RT.rate[2], width: 1.6, dash: "dot" } })].filter((t) => t.y.some((v, i) => v != null && t.x[i] >= iso(lo) && t.x[i] <= iso(hi)));
      // kriz ve hiperenflasyon aylarındaki uç değerler ekseni ezmesin: üst sınır %98'lik dilimin 1,2 katı, en az %50
      const rv = rt.flatMap((t) => t.y.filter((v, i) => v != null && t.x[i] >= iso(lo) && t.x[i] <= iso(hi))).sort((a, b) => a - b), top = Math.max(50, (rv[Math.floor(0.98 * (rv.length - 1))] || 0) * 1.2), cut = rv.length && rv[rv.length - 1] > top * 1.2;
      draw("mkReal", rt, L("Yıllık, %", "% per year") + (cut ? L(" · uç değerler kesik", " · extremes cut off") : ""), { suffix: "%", ...(cut ? { yr: [Math.min(0, rv[0]) * 1.05 - 2, top] } : {}) });
    }
    // reel efektif kur: TÜFE bazlı; Türkiye'de ayrıca yurt içi ÜFE bazlı (TCMB, kesikli)
    {
      const mi0 = Math.max(0, S.mOf[Math.max(0, lo - 400)]), mi1 = S.mOf[Math.min(hi, S.ND - 1)], ix = [], iy = [], ip = [], ppi = c === "TRY" && MAC(PPI);
      for (let m = mi0; m <= mi1; m++) { ix.push(S.mIso[m]); iy.push(reerAt(c, m)); if (ppi) ip.push(reerAt(PPI, m)); }
      const rS = ((MAC(c) || {}).reerSrc || []).slice(mIdx(mi0), mIdx(mi1) + 1);
      const tr = [srcT(line({ x: ix, y: iy }, ppi ? L("REER, TÜFE bazlı", "REER, CPI-based") : "REER", css("--accent"), { mode: "lines" }), rS.includes(1) && "bis", rS.includes(2) && "imf", rS.includes(3) && "oecd", rS.includes(4) && "calc")];
      if (ppi) tr.push(line({ x: ix, y: ip }, L("REER, Yİ-ÜFE bazlı (TCMB)", "REER, domestic PPI-based (CBRT)"), "#ef8a00", { mode: "lines", line: { color: "#ef8a00", width: 2, dash: "dash" } }));
      draw("mkReer", tr, ppi ? L("Endeks (2020 = 100)", "Index (2020 = 100)") : L("Endeks", "Index"));
    }
    // 1) dış tampon: rezerv / kısa vadeli dış borç (yıllık) ve rezervler ithalat ayı (aylık)
    const rs = clip(annS(c, "resStd")), m0 = Math.max(0, S.mOf[Math.max(0, lo - 400)]), m1 = S.mOf[Math.min(hi, S.ND - 1)], rx = [], ry = [];
    for (let m = m0; m <= m1; m++) { rx.push(S.mIso[m]); ry.push(resMAt(c, m)); }
    const rsq = clip(qS(c, "resStdQ")), rdu = clip(qS(c, "resDue"));
    draw("mkExt", [line(rs, L("Rezerv / kısa vadeli dış borç (Dünya Bankası, yıllık)", "Reserves / short-term external debt (World Bank, annual)"), css("--accent")),
      line(rsq, L("Rezerv / kısa vadeli dış borç (Dünya Bankası, IMF, çeyreklik)", "Reserves / short-term external debt (World Bank, IMF, quarterly)"), "#6a3fb5", { mode: "lines" }),
      line(clip(qS(c, "resBis")), L("Rezerv / yabancı bankalara 1 yıl içinde ödenecek borç (BIS, IMF)", "Reserves / debt to foreign banks due within 1 year (BIS, IMF)"), "#ef8a00", { mode: "lines" }),
      line(rdu, L("Rezerv / 12 ayda ödenecek anapara (Dünya Bankası, IMF)", "Reserves / principal due within 12 months (World Bank, IMF)"), "#1b9e4b", { mode: "lines" }),
      srcT(Object.assign(line({ x: rx, y: ry }, L("İthalat karşılama süresi (ay, sağ eksen)", "Import cover (months, right axis)"), css("--muted"), { mode: "lines", yaxis: "y2" }), { line: { color: css("--muted"), width: 1.3, dash: "dot" } }), "imf", clip(tradeWto(c, "impWto")).x.length && "wto", c === "TRY" && "tu")],
      L("Rezerv / kısa vadeli dış borç", "Reserves / short-term debt"), { y2: L("Ay", "Months"),
        shapes: [{ type: "line", xref: "paper", x0: 0, x1: 1, yref: "y", y0: 1, y1: 1, line: { color: css("--loss"), width: 1, dash: "dash" } }] });
    // 1a) rezerv düzeyi (milyar USD, sol) ve ekonomiye göre büyüklüğü (%, sağ)
    const y2l = (s, name, col, dash) => Object.assign(line(s, name, col, { yaxis: "y2", hovertemplate: `${name}: %{y:,.1f}%<extra></extra>` }), { line: { color: col, width: 1.6, dash } });
    draw("mkRes", [srcT(line({ x: rx, y: rx.map((_, i) => resBnAt(c, m0 + i)) }, L("Altın hariç rezervler (aylık)", "Reserves excluding gold (monthly)"), css("--accent"), { mode: "lines" }), "imf", c === "TRY" && "tc", /COP|RUB/.test(c) && "cb"),
      srcT(Object.assign(line(clip(annS(c, "resTot")), L("Altın dâhil rezervler (yıl sonu)", "Reserves including gold (year-end)"), "#c9a227"), { line: { color: "#c9a227", width: 1.6 } }), "wb"),
      srcT(y2l(clip(annS(c, "resM2")), L("Rezerv / geniş para (sağ eksen)", "Reserves / broad money (right axis)"), "#6a3fb5", "dot"), "wb"),
      srcT(y2l(clip(annS(c, "resGdp")), L("Rezerv / GSYH (sağ eksen)", "Reserves / GDP (right axis)"), "#1b9e4b", "dot"), "wb")],
      L("Milyar USD", "USD billion"), { zero: true, y2: "%", y2x: { ticksuffix: "%", rangemode: "tozero" } });
    // 1b) Türkiye: TCMB brüt, net (Stand-By) ve swap hariç net rezerv tahmini
    const trBox = $("mkTrBox");
    trBox.hidden = c !== "TRY";
    if (c === "TRY" && S.MAC.trres) {
      const T = S.MAC.trres, xs = [], g = [], n = [], e = [], so = [], sr = [], rg = [], re = [], ro = [];
      for (let m = m0; m <= m1; m++) {
        const q = mIdx(m); xs.push(S.mIso[m]); g.push(T.gross[q]); n.push(T.nir[q]); e.push(T.exSwap[q]);
        const o = T.stOrig ? T.stOrig[q] : null, r = T.stRem ? T.stRem[q] : null;
        so.push(o); sr.push(r); rg.push(r && T.gross[q] != null ? T.gross[q] / r : null); re.push(r && T.exSwap[q] != null ? T.exSwap[q] / r : null); ro.push(o && T.gross[q] != null ? T.gross[q] / o : null);
      }
      const hasKv = sr.some((v) => v != null) || so.some((v) => v != null);
      const TW = S.MAC.trresW || {}, wk = TW.dates ? { x: TW.dates, f: "D" } : null;   // haftalık / günlük: son gözleme kadar
      draw("mkTr", [line(wk ? { ...wk, y: TW.gross } : { x: xs, y: g }, L("Brüt rezerv (TCMB, haftalık)", "Gross reserves (CBRT, weekly)"), css("--accent"), { mode: "lines" }),
        line(wk ? { ...wk, y: TW.nir } : { x: xs, y: n }, L("Net rezerv, Stand-By tanımı (TCMB, haftalık)", "Net reserves, Stand-By definition (CBRT, weekly)"), css("--ink"), { mode: "lines" }),
        Object.assign(line(TW.exDates ? { x: TW.exDates, y: TW.exSwap, f: "D" } : { x: xs, y: e }, L("Swap hariç net rezerv (TCMB verisiyle günlük tahmin)", "Net reserves excluding swaps (daily estimate from CBRT data)"), css("--loss"), { mode: "lines" }), { line: { color: css("--loss"), width: 2, dash: "dot" } }),
        ...(hasKv ? [Object.assign(line({ x: xs, y: sr }, L("Kısa vadeli dış borç, kalan vadeye göre (TCMB)", "Short-term external debt, remaining maturity (CBRT)"), "#6a3fb5", { mode: "lines" }), { line: { color: "#6a3fb5", width: 2 } }),
          Object.assign(line(gapJoin(xs, so), L("Kısa vadeli dış borç, orijinal vadeye göre (TCMB)", "Short-term external debt, original maturity (CBRT)"), "#6a3fb5", { mode: "lines" }), { line: { color: "#6a3fb5", width: 1.3, dash: "dash" } })] : [])],
        L("Milyar USD (ay sonu)", "USD billion (month-end)"));
      // rezerv bileşimi (açılır panel): altın ve döviz yığılmış çubuk (ay sonu, milyar USD), altın payı sağ eksende çizgi
      if (T.gold) {
        const gx = [], gg = [], gf = [], gs = [];
        for (let m = m0; m <= m1; m++) { const q = mIdx(m), a = T.gold[q], b = T.fx[q]; gx.push(S.mIso[m]); gg.push(a); gf.push(b); gs.push(a != null && b != null && a + b > 0 ? (100 * a) / (a + b) : null); }
        const bn = L(" milyar USD", " bn USD"), mb = (y, name, col) => Object.assign(bar({ x: gx, y, f: "M" }, name, col, bn), { width: 25 * 864e5 });
        draw("mkGold", [srcT(mb(gg, L("Altın", "Gold"), "#c9a227"), "tc"), srcT(mb(gf, L("Döviz", "Foreign currency"), css("--accent")), "tc"),
          Object.assign(line({ x: gx, y: gs, f: "M" }, L("Altının payı (TCMB, sağ eksen)", "Gold share (CBRT, right axis)"), css("--ink"), { mode: "lines" }),
            { yaxis: "y2", hovertemplate: `${L("Altının payı", "Gold share")}: %{y:.1f}%<extra></extra>` })],
          L("Milyar USD (ay sonu)", "USD billion (month-end)"), { y2: L("Altının payı, %", "Gold share, %"), y2x: { ticksuffix: "%", rangemode: "tozero" } });
      }
      $("mkTrRatioBox").hidden = !hasKv;
      if (hasKv) draw("mkTrRatio", [line({ x: xs, y: rg }, L("Brüt rezerv / kısa vadeli dış borç (TCMB, kalan vade)", "Gross reserves / short-term debt (CBRT, remaining maturity)"), css("--accent"), { mode: "lines" }),
        Object.assign(line(gapJoin(xs, ro), L("Brüt rezerv / kısa vadeli dış borç (TCMB, orijinal vade)", "Gross reserves / short-term debt (CBRT, original maturity)"), css("--accent"), { mode: "lines" }), { line: { color: css("--accent"), width: 1.3, dash: "dash" } }),
        Object.assign(line({ x: xs, y: re }, L("Swap hariç net rezerv / kısa vadeli dış borç (TCMB, kalan vade)", "Net reserves ex swaps / short-term debt (CBRT, remaining maturity)"), css("--loss"), { mode: "lines" }), { line: { color: css("--loss"), width: 2, dash: "dot" } })],
        L("Kat", "Ratio (×)"), { shapes: [{ type: "line", xref: "paper", x0: 0, x1: 1, yref: "y", y0: 1, y1: 1, line: { color: css("--loss"), width: 1, dash: "dash" } }] });
    }
    // 2) cari denge ve finansmanı (% GSYH): çubuklar net girişler, çizgi cari açık
    const fin = [["fdi", L("Doğrudan yatırım", "FDI"), "#1b9e4b"], ["pf", L("Portföy", "Portfolio"), "#2474b0"], ["oi", L("Diğer yatırım", "Other investment"), "#ef8a00"], ["der", L("Finansal türevler", "Financial derivatives"), "#c2185b"],
      ["resUse", L("Rezerv kullanımı", "Reserve use"), "#d62728"], ["ka", L("Sermaye hesabı", "Capital account"), "#5bb5c5"], ["eo", L("Net hata ve noksan", "Errors and omissions"), "#9aa3ad"]];
    // birim: % GSYH (varsayılan) ya da değer, milyar USD (grafiğin sol üstündeki seçim; veri anahtarlarının sonunda "U")
    const usd = S.mkCaUnit === "usd", U = usd ? "U" : "", uTxt = usd ? L(" milyar USD", " bn USD") : L(" % GSYH", " % of GDP");
    setSeg("mkCaUnit", usd ? "usd" : "pct");
    const q12 = Object.keys(QQ(c, "ca12")).length > 0, use12 = S.mkFreq !== "ann" && q12;
    setSeg("mkFreq", use12 ? "q" : "ann");
    const lineU = (s, name) => line(s, name, css("--ink"), { mode: use12 ? "lines" : "lines+markers", line: { color: css("--ink"), width: 2 }, hovertemplate: `${name}: %{y:,.2f}${uTxt}<extra></extra>` });
    // ayrı yayımlanmamış kalemler tek sütunda (yıllık rest, çeyreklik rest12); yalnız görünen aralıkta varsa
    const restBar = (s, src) => (s.y.some((v) => v != null) ? [srcT(bar(s, L("Ayrıştırılmamış finansman", "Financing not broken down"), "#8c6d46", uTxt), src)] : []);
    if (use12) {
      // est: oranın yayımlanmış çeyreklik GSYH'ye dayandığı ilk çeyrek; öncesinde yıllık GSYH çeyreklere dağıtılmıştır (noktalı çizgi)
      const ca12 = clip(qS(c, "ca12" + U)), est = (S.MAC.gdpFrom || {})[c] || "", caS = (ok) => ({ x: ca12.x, y: ca12.y.map((v, i) => (v == null || !ok(ca12.k[i]) ? null : -v)), k: ca12.k, f: "Q" });
      draw("mkCa", [...fin.map(([kk, name, col]) => srcT(Object.assign(bar(clip(qS(c, (kk === "resUse" ? "res" : kk) + "12" + U)), name, col, uTxt), { width: 80 * 864e5 }), "imf")), ...restBar(clip(qS(c, "rest12" + U)), "imf").map((t) => Object.assign(t, { width: 80 * 864e5 })),
        ...(!usd && ca12.k.some((q, i) => q < est && ca12.y[i] != null) ? [Object.assign(srcT(lineU(caS((q) => q <= est), L("Cari açık, tahmini çeyreklik GSYH", "Current account deficit, estimated quarterly GDP")), "imf"), { line: { color: css("--ink"), width: 1.6, dash: "dot" } })] : []),
        srcT(lineU(caS((q) => usd || q >= est), L("Cari açık, son dört çeyrek", "Current account deficit, last four quarters")), "imf")],
        usd ? L("Son 12 ay, milyar USD (pozitif = net giriş)", "Last 12 months, USD bn (positive = net inflow)") : L("Son 12 ay, % GSYH (pozitif = net giriş)", "Last 12 months, % of GDP (positive = net inflow)"));
    }
    // yıllık çizgi doğrudan cari denge serisidir, kalemlerin toplamı değil (eksik kalem işareti değiştirir)
    const caO = usd ? ANN(c, "caU") : (MAC(c) && MAC(c).ca) || {}, caY = Object.keys(caO).sort(), caLine = clip({ x: caY.map(yMid), y: caY.map((y) => -caO[y]), k: caY, f: "A" });
    if (!use12) draw("mkCa", [...fin.map(([kk, name, col]) => srcT(bar(clip(annS(c, kk + U)), name, col, uTxt), "wb")), ...restBar(clip(annS(c, "rest" + U)), "wb"),
      srcT(lineU(caLine, L("Yıllık cari açık", "Annual current account deficit")), "wb")],
      usd ? L("Milyar USD (pozitif = net giriş)", "USD bn (positive = net inflow)") : L("% GSYH (pozitif = net giriş)", "% of GDP (positive = net inflow)"), { suffix: "" });
    // 3) büyüme ve harcama bileşenlerinin katkısı
    /* Türkiye: büyüme, hacim ve kamu maliyesi çeyreklik de var (S.qv: q çeyreklik, a yıllık); öbür ülkelerde yalnız yıllık */
    const qOn = (id, key) => { const has = Object.keys(QQ(c, key)).length > 0, v = has ? S.qv[id] || "q" : "a"; $(id).hidden = !has; setSeg(id, v); return v === "q"; }, W80 = (t, on) => (on ? Object.assign(t, { width: 80 * 864e5 }) : t);
    const gq = qOn("mkGrowFreq", "cConsQ"), vq = qOn("mkVolFreq", "xVolQ"), pick = (on) => (k) => clip(on ? qS(c, k + "Q") : annS(c, k));
    const gc = [["cTot", L("Toplam tüketim (hanehalkı + kamu)", "Total consumption (household + government)"), "#7fb2dc"], ["cCons", L("Hanehalkı tüketimi", "Household consumption"), "#2474b0"], ["cGov", L("Kamu tüketimi", "Government consumption"), "#6a3fb5"], ["cInv", L("Sabit sermaye yatırımı", "Fixed investment"), "#ef8a00"], ["cNx", L("Net ihracat", "Net exports"), "#1b9e4b"], ["cStk", L("Stok ve değerli eşya (yaklaşık)", "Inventories and valuables (approx.)"), "#c9a227"],
      ["cRes", !gq && Object.keys(ANN(c, "cStk")).length ? L("İstatistiki fark", "Statistical discrepancy") : L("Stok, değerli eşya ve istatistiki fark", "Inventories, valuables and discrepancy"), "#b8bfc7"]];
    draw("mkGrowth", [...gc.map(([kk, name, col]) => srcT(W80(bar(pick(gq)(kk), name, col, L(" puan", " pp")), gq), gq ? "tu" : "wb")), srcT(line(clip(gq ? qS(c, "rgdpQ") : annS(c, "gdpG")), L("Reel GSYH büyümesi", "Real GDP growth"), css("--ink")), gq ? "tu" : "wb")],
      L("% / katkı, puan", "% / contribution, pp"));
    // 4) ihracat ve ithalat hacmi
    const vI = S.volView === "lvl"; setSeg("mkVolView", vI ? "lvl" : "chg");
    draw("mkTrade", [srcT(line(pick(vq)(vI ? "xVolI" : "xVol"), L("Mal ve hizmet ihracatı hacmi", "Export volume, goods and services"), "#1b9e4b"), vq ? "tu" : "wb"),
      srcT(line(pick(vq)(vI ? "mVolI" : "mVol"), L("Mal ve hizmet ithalatı hacmi", "Import volume, goods and services"), "#d62728"), vq ? "tu" : "wb")], vI ? L("Endeks (2015 = 100)", "Index (2015 = 100)") : L("Yıllık değişim, %", "Change, % y/y"), vI ? { title: L("İhracat ve ithalat hacmi", "Export and import volumes") } : { suffix: "%" });
    // 4b) mal ihracatı, ithalatı ve denge, milyar USD: aylık ve çeyreklik çizgi, yıllık sütun; üzerine gelince yıllık değişim ve karşılama oranı
    {
      const f = S.impFreq, GR = css("--gain"), RD = css("--loss"), bn = L(" milyar USD", " bn USD"), tr = [], W = 150 * 864e5;
      setSeg("mkImpFreq", f);
      const X = tradeSer(c, "expBn", f), I = tradeSer(c, "impBn", f), N = { ...X, y: X.y.map((v, i) => (v != null && I.y[i] != null ? v - I.y[i] : null)) }, wX = f === "a" ? clip(tradeWto(c, "expWto")) : { x: [] }, wI = f === "a" ? clip(tradeWto(c, "impWto")) : { x: [] };
      const add = (all, name, col, off) => {
        const s = clip(all), at = new Map(all.k.map((p, i) => [p, all.y[i]]));
        const text = s.k.map((p, i) => { const b = at.get(`${+p.slice(0, 4) - 1}${p.slice(4)}`), g = s.y[i] != null && b ? pct(s.y[i] / b - 1) : ""; return g && L(` · yıllık ${g}`, ` · ${g} y/y`); });
        const ht = `${name}: %{y:,.2f}${bn}%{text}<extra></extra>`;
        tr.push(srcT(f === "a" ? Object.assign(bar(s, name, col), { width: W, offset: off, text, textposition: "none", hovertemplate: ht })
          : line(s, name, col, { mode: "lines", text, hovertemplate: ht, line: { color: col, width: 1.8 } }), "imf", c === "TRY" && "tu"));
      };
      const wto = (s, name, col, off) => { if (s.x.length) tr.push(Object.assign(bar(s, name, col, bn), { width: W, offset: off, marker: { color: col, opacity: 0.4 } })); };
      add(X, L("İhracat", "Exports"), GR, -W); add(I, L("İthalat", "Imports"), RD, 0);
      wto(wX, L("İhracat (DTÖ, aylık veri yok)", "Exports (WTO, no monthly data)"), GR, -W); wto(wI, L("İthalat (DTÖ, aylık veri yok)", "Imports (WTO, no monthly data)"), RD, 0);
      const n = clip(N), xk = new Map(X.k.map((p, i) => [p, I.y[i] ? X.y[i] / I.y[i] : null])), nmN = L("Denge (ihracat − ithalat)", "Balance (exports − imports)");
      tr.push(line(n, nmN, css("--ink"), { mode: f === "a" ? "lines+markers" : "lines", line: { color: css("--ink"), width: 1.4 }, text: n.k.map((p, i) => (n.y[i] == null ? "" : L(` · karşılama oranı ${pct(xk.get(p))}`, ` · exports/imports ${pct(xk.get(p))}`))),
        hovertemplate: `${nmN}: %{y:,.2f}${bn}%{text}<extra></extra>` }));
      draw("mkImp", tr, L("Milyar USD", "USD billion"), { barmode: "overlay" });   // sütunlar offset ile yan yana; "relative" üst üste yığar
    }
    // 4c) işgücü: işsizlik ve atıl işgücü, katılma ve istihdam oranı, istihdam + işsiz (= işgücü). Aylık yalnız TRY (TÜİK)
    {
      const tl = c === "TRY" && S.MAC.trLab, hasQ = Object.keys(QQ(c, "unRQ")).length > 0;
      let f = S.labFreq || (c === "TRY" ? "q" : "a"); if (f === "m" && !tl) f = "q"; if (f === "q" && !hasQ) f = "a";
      setSeg("mkLabFreq", f); $("mkLabFreq").querySelector('[data-v="m"]').hidden = !tl;
      const G = (x) => clip(f === "a" ? annS(c, x) : f === "q" ? qS(c, x + "Q") : { x: S.mIso, y: tl[x], f: "M" });
      const md = f === "a" ? "lines+markers" : "lines", W = { a: 300, q: 80, m: 27 }[f] * 864e5, mn = L(" milyon", " million");
      const lS = (x) => (c !== "TRY" ? ["ilo"] : f !== "a" ? ["tu"] : /N$/.test(x) ? ["tu"] : x === "lu4" ? ["ilo", "tu"] : ["ilo"]);      // Türkiye: çeyreklik, aylık ve kişi sayıları TÜİK
      const ln = (x, name, col) => srcT(line(G(x), name, col, { mode: md, hovertemplate: `${name}: ${isEN() ? "" : "%"}%{y:,.1f}${isEN() ? "%" : ""}<extra></extra>` }), ...lS(x));
      const br = (x, name, col) => srcT(Object.assign(bar(G(x), name, col, mn), { width: W }), ...lS(x));
      // Türkiye, 2005 öncesi eski seri (EVDS arşivi, arındırılmamış): 2005'te tanım ve nüfus tabanı değiştiği için ayrı, noktalı çizgi ve soluk sütun
      const od = f === "q" && Object.keys(QQ(c, "unRO")).length > 0, nmO = (t) => `${t} ${L("(eski seri)", "(old series)")}`;
      const lnO = (x, name, col) => (od ? [Object.assign(line(clip(qS(c, x + "O")), nmO(name), col, { mode: "lines", hovertemplate: `${name}: ${isEN() ? "" : "%"}%{y:,.1f}${isEN() ? "%" : ""}<extra></extra>` }), { line: { color: col, width: 1.5, dash: "dot" } })].map((t) => srcT(t, "tu")) : []);
      const brO = (x, name, col) => (od ? [srcT(Object.assign(bar(clip(qS(c, x + "O")), nmO(name), col, mn), { width: W }), "tu")] : []);
      draw("mkLab", [ln("unR", L("İşsizlik oranı", "Unemployment rate"), css("--loss")), ...lnO("unR", L("İşsizlik oranı", "Unemployment rate"), css("--loss")), ln("lu4", L("Atıl işgücü oranı", "Labour underutilisation rate"), "#ef8a00")], "%", { zero: true });
      draw("mkLabP", [ln("lfpr", L("İşgücüne katılma oranı", "Participation rate"), css("--accent")), ln("epr", L("İstihdam oranı", "Employment rate"), "#1b9e4b"), ...lnO("lfpr", L("İşgücüne katılma oranı", "Participation rate"), css("--accent")), ...lnO("epr", L("İstihdam oranı", "Employment rate"), "#1b9e4b")], L("15+ nüfusa oran, %", "% of population aged 15+"));
      draw("mkLabN", [br("empN", L("İstihdam", "Employed"), "#7fb2dc"), br("uneN", L("İşsiz", "Unemployed"), css("--loss")), ...brO("empN", L("İstihdam", "Employed"), "#c5dcef"), ...brO("uneN", L("İşsiz", "Unemployed"), "#eba9a9")], L("Milyon kişi", "Million people"));
    }
    // 5) maliye
    const yS = (key, map) => { const o = ANN(c, key), v = new Set(Object.keys(o).filter((y) => yMid(y) >= A0 && yMid(y) <= B0).map((y) => o[y])); return Object.keys(map).filter((n) => v.has(+n)).map((n) => map[n]); };
    const fS = yS("fiscSrc", { 1: "imf", 2: "wb", 3: "bcb" }), dS = yS("gdebtSrc", { 1: "imf", 2: "imf", 3: "wb" });
    if (qOn("mkFiscFreq", "pbC")) draw("mkFisc", [srcT(W80(bar(clip(qS(c, "pbC")), L("Faiz dışı denge", "Primary balance"), "#2474b0", L("% GSYH", "% of GDP")), true), "mof"), srcT(line(clip(qS(c, "intrC")), L("Faiz gideri", "Interest expense"), "#d62728"), "mof"),
      srcT(Object.assign(line(clip(qS(c, "debtC")), L("Kamu brüt borcu (sağ eksen)", "Gross public debt (right axis)"), css("--muted")), { yaxis: "y2", line: { color: css("--muted"), width: 1.5, dash: "dot" } }), "mof")],
      L("Merkezi yönetim, son dört çeyrek, % GSYH", "Central government, last four quarters, % of GDP"), { y2: L("Borç, % GSYH", "Debt, % of GDP") });
    else draw("mkFisc", [srcT(bar(clip(annS(c, "pb")), L("Faiz dışı denge", "Primary balance"), "#2474b0", L("% GSYH", "% of GDP")), ...fS), srcT(line(clip(annS(c, "intr")), L("Faiz gideri", "Interest expense"), "#d62728"), ...fS),
      srcT(Object.assign(line(clip(annS(c, "gdebt")), L("Kamu brüt borcu (sağ eksen)", "Gross public debt (right axis)"), css("--muted")), { yaxis: "y2", line: { color: css("--muted"), width: 1.5, dash: "dot" } }), ...dS)],
      L("% GSYH", "% of GDP"), { y2: L("Borç, % GSYH", "Debt, % of GDP") });
    // 6) kredi ve bankaların dış borcu
    const crR = clip(qS(c, "crReal")), crG = clip(qS(c, "cr")), pcw = clip(annS(c, "pcW"));
    draw("mkCredit", [line(crR, L("Özel sektör kredisi, reel yıllık büyüme (BIS)", "Private credit, real annual growth (BIS)"), css("--accent"), { mode: "lines" }),
      Object.assign(line(crG.x.length ? crG : pcw, crG.x.length ? L("Özel sektör kredisi / GSYH (BIS, sağ eksen)", "Private credit / GDP (BIS, right axis)") : L("Özel sektör kredisi / GSYH (Dünya Bankası, sağ eksen)", "Private credit / GDP (World Bank, right axis)"), css("--muted"), { mode: crG.x.length ? "lines" : "lines+markers" }), { yaxis: "y2", line: { color: css("--muted"), width: 1.5, dash: "dot" } })],
      L("Reel kredi büyümesi, %", "Real credit growth, %"), { y2: L("% GSYH", "% of GDP") });
    // mevduat dolarizasyonu: ay sonu; Türkiye'de KKM dâhil, gerçek ve tüzel kişi kırılımı
    $("mkDolBox").hidden = !(S.MAC.dol || {})[c];
    if (!$("mkDolBox").hidden) {
      const dz = (key, name, col, extra) => srcT(line(clip({ x: S.mIso, y: S.mIso.map((_, m) => dolAt(key, m)) }), name, col, Object.assign({ mode: "lines", hovertemplate: `${name}: %{y:.1f}%<extra></extra>` }, extra)), c === "TRY" ? "tc" : "cb");
      draw("mkDol", [dz(c, L("Yabancı para mevduatın payı", "Foreign currency share of deposits"), css("--accent")), ...(c !== "TRY" ? [] : [
        dz("TRY_kkm", L("KKM dâhil", "Including KKM"), css("--accent"), { line: { color: css("--accent"), width: 1.5, dash: "dash" } }),
        dz("TRY_ind", L("Gerçek kişiler", "Individuals"), "#138a8a", { line: { color: "#138a8a", width: 1.4 } }), dz("TRY_corp", L("Tüzel kişiler", "Corporates"), "#b5487f", { line: { color: "#b5487f", width: 1.4 } })])],
        L("Toplam mevduata oran, %", "% of total deposits"), { suffix: "%" });
    }
    const fl = clip(qS(c, "fgnLCflow"));
    $("mkFgnBox").hidden = !Object.keys(QQ(c, "fgnLC")).length;      // İsrail veri setinde yok
    if (!$("mkFgnBox").hidden) draw("mkFgn", [Object.assign(bar(fl, L("Yabancıların tahvil stokundaki değişim (IMF, kur etkisi hariç)", "Change in foreign bond holdings (IMF, excluding FX effects)"), "#2474b0", L(" milyar USD", " bn USD")), { width: 80 * 864e5, yaxis: "y2" }),
      line(clip(qS(c, "fgnLC")), L("Yabancı payı: yerel para cinsi devlet tahvili (IMF)", "Foreign share: local-currency government bonds (IMF)"), "#d62728", { mode: "lines" }),
      Object.assign(line(clip(qS(c, "fgnShare")), L("Yabancı payı: toplam kamu borcu (IMF)", "Foreign share: total government debt (IMF)"), css("--muted"), { mode: "lines" }), { line: { color: css("--muted"), width: 1.5, dash: "dot" } })],
      L("Pay, %", "Share, %"), { y2: L("Milyar USD", "USD billion"), suffix: "%" });
    draw("mkBank", [line(clip(qS(c, "bankExt")), L("Yabancı bankaların yurt içi bankalardan alacakları (BIS)", "Foreign bank claims on domestic banks (BIS)"), "#8c5a2b", { mode: "lines" })], L("Milyar USD", "USD billion"));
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
  // ── Yayımlanma gecikmeleri ──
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
  /* est: bu çeyrekten önceki oranlar yıllık GSYH'den türetilir, o yılın GSYH'si yayımlanmadan bilinemez (Hindistan'da mali yıl) */
  function pubQ(obj, refDay, key, est, fy) {
    const lag = lagOf(key), yEnd = (q) => { const y = +q.slice(0, 4); return fy ? dnum(`${q.slice(-1) === "1" ? y : y + 1}-04-01`) - 1 : dnum(`${y + 1}-01-01`) - 1; };
    const out = (q) => (est && q < est ? Math.max(qEndDay(q) + lag, yEnd(q) + lagOf("ann")) : qEndDay(q) + lag);
    let best = null;
    for (const q in obj) if (obj[q] != null && out(q) <= refDay && (!best || q > best)) best = q;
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
  const lagTxt = () => (S.lagMul === 0 ? L("Gecikme yok. Karşılaştırmalar sonradan açıklanan verileri içerebilir.", "No lag. Comparisons may include data published later.")
    : L(`Yayımlanma gecikmesi (gün) · TÜFE ${lagOf("inf")} · Rezervler ve REER ${lagOf("res")} · Çeyreklik GSYH ve ödemeler dengesi ${lagOf("gdpQ")} · BIS ${lagOf("bis")} · Yıllık veriler ${lagOf("ann")}`,
      `Publication lags (days) · CPI ${lagOf("inf")} · Reserves and REER ${lagOf("res")} · Quarterly GDP and balance of payments ${lagOf("gdpQ")} · BIS ${lagOf("bis")} · Annual data ${lagOf("ann")}`));

  /* Çıkış sonrası: "önce" = çıkış gününden önce yayımlanmış son değer; +12/+24 = o ayda gerçekleşen değer (dönemi yazılı) */
  function renderExitTable(k) {
    const H = [12, 24];
    let h = `<thead><tr><th class="l" rowspan="2">${L("Program", "Program")}</th><th colspan="3">${L("Yıllık TÜFE enflasyonu, %", "CPI inflation, % y/y")}</th>` +
      `<th colspan="3">${L("Reel GSYH, yıllık %", "Real GDP, % y/y")}</th><th colspan="2">${L("Rezervler, çıkış öncesine göre %", "Reserves, % vs before exit")}</th></tr><tr>` +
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
        H.map((x) => { const m = me + x; if (m > lastRes) return NOT_YET(); const r = resBnAt(c, m), ch = r0.v && r != null ? r / r0.v - 1 : null; return cell2(ch, ch == null ? null : `${fmonth(S.mIso[m])} / ${r0.lab}`, cls(ch), (x0) => pct(Math.abs(x0) < 0.005 ? 0 : x0, 0)); }).join("") + "</tr>";
    }
    $("mkExit").innerHTML = h + "</tbody>";
    $("mkExitLag").textContent = L("Referans, çıkıştan önce yayımlanmış son veridir.",
      "The baseline is the last figure published before exit.");
  }

  /* Rezervler program boyunca: başta ve çıkıştan hemen önce YAYIMLANMIŞ son değer; zirve, ikisi arasındaki en yüksek ay sonu */
  function renderResTable(k) {
    const sm = (s) => (s ? `<br><small class="dim">${s}</small>` : ""), n1 = (v, d = 1) => (v == null || !isFinite(v) ? "–" : nf(v, d));
    const H = [L("Program", "Program"), L("Rezervler (milyar USD): başlangıç → zirve → çıkış öncesi", "Reserves (USD bn): start → peak → before exit"), L("Zirveden çıkışa", "Peak to exit"),
      L("İthalat karşılama süresi (ay)", "Import cover (months)"), L("Rezerv / kısa vadeli dış borç", "Reserves / short-term external debt"), L("Rezerv / yabancı bankalara 1 yıl içinde ödenecek borç", "Reserves / debt to foreign banks due within 1 year"),
      L("Rezerv / geniş para (%)", "Reserves / broad money (%)")];
    let h = `<thead><tr>${H.map((x, i) => `<th class="${i ? "" : "l"}">${x}</th>`).join("")}</tr></thead><tbody>`;
    const lw = (c, x) => { if (x.v == null || !impLow(c, x.m)) return x; anyLow = true; return Object.assign({}, x, { dg: "†" }); };
    let anyLow = false;
    const pair2 = (a, b, d, low) => a.v == null && b.v == null ? `<td class="dim">–</td>` : `<td>${n1(a.v, d)}${a.dg || ""} → <b class="${low != null && b.v != null && b.v < low ? "neg" : ""}">${n1(b.v, d)}</b>${b.dg || ""}${sm(a.v == null && b.v == null ? "" : `${a.lab || "–"} → ${b.lab || "–"}`)}</td>`;
    for (const p of S.P) {
      const c = p.cur, s0 = dnum(p.start), e0 = p.end ? dnum(p.end) - 1 : S.lastDay, A = (key) => [pubY(ANN(c, key), s0, "ann"), pubY(ANN(c, key), e0, "ann")];
      const get = (m) => resBnAt(c, m), r0 = pubM(get, s0, "res"), r1 = pubM(get, e0, "res");
      let pk = null;
      if (r0.v != null && r1.v != null) for (let m = r0.m; m <= r1.m; m++) { const v = get(m); if (v != null && (!pk || v > pk.v)) pk = { v, m }; }
      const dd = pk ? r1.v / pk.v - 1 : null;
      const mv = (v, lab) => `<td class="${v == null ? "dim" : v < 0 ? "neg" : cls(v)}">${v == null ? "–" : pct(v, 0)}${v == null ? "" : sm(lab)}</td>`;
      const gm = (m) => resMAt(c, m);
      h += `<tr class="${p.id === k.prog ? "sel" : ""}"><td class="l"><b>${esc(pLabel(p))}</b> <span class="tag ${p.crisis ? "crisis" : p.end ? "ok" : "on"}">${esc(p[isEN() ? "en" : "tr"].outcome)}</span>${p.end ? "" : `<br><small class="dim">${L("çıkış yerine son gözlem", "latest observation instead of exit")}</small>`}</td>` +
        `<td>${n1(r0.v)} → ${pk ? n1(pk.v) : "–"} → <b>${n1(r1.v)}</b>${sm(`${r0.lab || "–"} → ${pk ? fmonth(S.mIso[pk.m]) : "–"} → ${r1.lab || "–"}`)}</td>` +
        mv(dd, pk ? `${fmonth(S.mIso[pk.m])} → ${r1.lab}` : "") +
        pair2(lw(c, pubM(gm, s0, "resM")), lw(c, pubM(gm, e0, "resM")), 1, 3) + pair2(...A("resStd"), 2, 1) +
        pair2(pubQ(QQ(c, "resBis"), s0, "bis"), pubQ(QQ(c, "resBis"), e0, "bis"), 2, 1) +
        pair2(...A("resM2"), 0) + "</tr>";
    }
    $("mkResT").innerHTML = h + "</tbody>";
    $("mkResLag").textContent = L("Kırmızı: ithalat karşılama süresi 3 aydan kısa veya rezerv/borç oranı 1’in altında.",
      "Red: import cover below 3 months or reserve-to-debt ratio below 1.") + (anyLow ? " " + LOWTXT() : "");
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
        : `<span class="tag on">${L("program sürüyor", "ongoing")}</span>`;
      if (beyond) { h += `<tr><td class="l"><b>${esc(pLabel(p))}</b></td><td class="l">${st}</td>${'<td class="dim">–</td>'.repeat(CDI_ON ? 7 : 6)}</tr>`; continue; }
      const i1 = pubM((m) => infAt(c, m), ref, "inf"), i0 = pubM((m) => infAt(c, m), dnum(p.start), "inf");
      const rr1 = pubM((m) => reerAt(c, m), ref, "reer"), rr0 = reerAt(c, ms);
      const rs1 = pubM((m) => resBnAt(c, m), ref, "res"), rs0 = resBnAt(c, ms);
      let ca = pubQ(QQ(c, "ca12"), ref, "bopQ", (S.MAC.gdpFrom || {})[c], c === "INR");
      if (ca.v == null) { const y = pubY(MAC(c) ? MAC(c).ca : {}, ref, "ann"); ca = { v: y.v, lab: y.lab ? `${y.lab} (${L("yıllık", "annual")})` : null }; } else ca.lab = `${ca.lab} (${L("son 4 çeyrek", "last 4 quarters")})`;
      const ci = cumIndex(p, k, Math.max(366, ref - pEnd(p) + 5)), cpt = ci.find((z) => S.mOf[z.d] === mt), cl = ci.length && ci[0].d > dnum(p.start) + 5 ? L(` (başlangıç ${fmonth(iso(ci[0].d))})`, ` (from ${fmonth(iso(ci[0].d))})`) : "";   // tablonun ayının sonu; veri geç başlıyorsa hangi aydan
      const cm = CDI_ON ? cdiMonthly(c, k, cc, true)[mt] : null;
      h += `<tr class="${p === cur ? "sel" : ""}"><td class="l"><b>${esc(pLabel(p))}</b>${p === cur ? `<br><small class="dim">${L("bugün", "today")}</small>` : ""}</td><td class="l">${st}</td>` +
        cell2(i1.v, i1.lab) + cell2(i1.v != null && i0.v != null ? i1.v - i0.v : null, i0.lab ? `${L("başta", "at start")} ${nf(i0.v, 1)} (${i0.lab})` : null, cls(i0.v != null && i1.v != null ? i0.v - i1.v : null)) +
        cell2(rr1.v != null && rr0 ? (rr1.v / rr0 - 1) * 100 : null, rr1.lab, "", (x) => pct(x / 100, 0)) +
        cell2(rs1.v != null && rs0 ? rs1.v / rs0 - 1 : null, rs1.lab, "", (x) => pct(x, 0)) +
        cell2(ca.v, ca.lab, cls(ca.v)) +
        cell2(cpt ? cpt.x - 1 : null, cpt ? fmonth(iso(cpt.d)) + cl : null, cls(cpt ? cpt.x - 1 : null), (x) => pct(x, 0)) +
        (CDI_ON ? cell2(cm, cm == null ? null : L("o gün bilinen faizle", "with the rate known then"), "", (x) => nf(x, 0)) : "") + "</tr>";
    }
    $("mkSame").innerHTML = h + "</tbody>";
    $("mkSameTitle").textContent = L(`Türkiye ve diğer programlar · ${N}. ay (${fmonth(S.mIso[ms0 + N])})`,
      `Türkiye and other programs · Month ${N} (${fmonth(S.mIso[ms0 + N])})`);
    $("mkSameNote").textContent = L(
      `Reel kur ve rezervler, programın başlangıç ayına göre değişimi gösterir. ${k.f} fonlamalı işlemler ay sonunda yenilenir.`,
      `Real exchange rates and reserves show the change from the program’s start month. ${k.f}-funded trades are rolled over at month-end.`);
  }
  /* Program ortalamasına giren dönemler: yalnız programın içinde kalan tam çeyrekler; en az altı ayı programda geçen yıllar */
  const qInProg = (p, q) => dnum(`${q.slice(0, 4)}-${String(+q.slice(-1) * 3 - 2).padStart(2, "0")}-01`) >= dnum(p.start) && qEndDay(q) <= pEnd(p);
  const progYears = (p, last) => { const o = [], a = ymN(p.start), e = p.end ? ymN(p.end) : ymN(iso(S.lastDay)) + 1; for (let y = Math.floor(a / 12); y <= Math.min(last, Math.floor(e / 12)); y++) if (Math.min(e, y * 12 + 12) - Math.max(a, y * 12) >= 6) o.push(y); return o; };
  /* Programlar: giriş, program ortalaması ve çıkış (yıllık; kredi ve banka dış borcu çeyreklik) */
  function renderMkTable(k) {
    const yr = (d) => +String(d).slice(0, 4), f1 = (v, d = 1) => (v == null || !isFinite(v) ? "–" : nf(v, d));
    // ortalamaya giren yıllar etikette yazılır; aradaki eksik yıl gizlenmez
    const avg = (o, Y) => { const v = Y.filter((y) => o[y] != null); return { v: v.length ? mean(v.map((y) => o[y])) : null, lab: !v.length ? "–" : v.length === 1 ? `${v[0]}` : v[v.length - 1] - v[0] + 1 === v.length ? `${v[0]}–${v[v.length - 1]}` : v.join(", ") }; };
    const at = (o, y) => (o[y] != null ? o[y] : null);
    const qAvg = (o, p) => { const v = Object.keys(o).filter((q) => o[q] != null && qInProg(p, q)).sort(); return { v: v.length ? mean(v.map((q) => o[q])) : null, lab: v.length ? `${fq(v[0])} – ${fq(v[v.length - 1])}<br>${v.length} ${L("çeyrek", "quarters")}` : "–" }; };
    const sm = (s) => (s ? `<br><small class="dim">${s}</small>` : "");
    const H = [L("Program", "Program"), L("Enflasyon, %: başlangıç → çıkış → 12 ay sonra", "Inflation, %: start → exit → 12 months later"), L("GSYH büyümesi: önce / ort. / çıkış yılı / sonra", "GDP growth: before / avg / exit year / after"), L("Cari denge, % GSYH: önce → çıkış yılı", "Current account, % GDP: before → exit year"),
      L("Faiz dışı denge, ort.", "Primary balance, avg"), L("Kamu borcu: önce → çıkış yılı", "Public debt: before → exit year"),
      L("Reel kredi büyümesi, ort.", "Real credit growth, avg")];
    let h = `<thead><tr>${H.map((x, i) => `<th class="${i ? "" : "l"}">${x}</th>`).join("")}</tr></thead><tbody>`;
    for (const p of S.P) {
      const c = p.cur, a = yr(p.start), s0 = dnum(p.start), lastY = yr(S.mIso[S.R.n - 1]) - 1, b = p.end ? yr(p.end) : lastY, g = ANN(c, "gdpG"), ca = (MAC(c) && MAC(c).ca) || {}, Y = progYears(p, lastY);
      // "önce": program başladığı gün yayımlanmış son yıllık değer
      const g0 = pubY(g, s0, "ann"), ca0 = pubY(ca, s0, "ann"), d0 = pubY(ANN(c, "gdebt"), s0, "ann");
      // enflasyon: başta ve çıkışta o gün yayımlanmış son değer; çıkıştan 12 ay sonra gerçekleşen (süren programda son yayımlanan)
      const eDay = p.end ? dnum(p.end) - 1 : S.lastDay, iS = pubM((m) => infAt(c, m), s0, "inf"), iE = pubM((m) => infAt(c, m), eDay, "inf");
      const m12 = p.end ? S.mOf[dnum(p.end)] + 12 : null, lastInfM = lastDataMonth((m) => infAt(c, m));
      const i12 = !p.end ? null : m12 > lastInfM ? "nyo" : infAt(c, m12);
      const fI = (v) => (v == null || !isFinite(v) ? "–" : nf(v, Math.abs(v) >= 100 ? 0 : 1));
      const infCell = `<td>${fI(iS.v)} → <b class="${iE.v > 50 ? "neg" : ""}">${fI(iE.v)}</b> → ${!p.end ? "–" : i12 === "nyo" ? `<small class="dim">${L("henüz gözlenmedi", "not yet observed")}</small>` : `<b class="${i12 > 50 ? "neg" : ""}">${fI(i12)}</b>`}${sm(`${iS.lab || "–"} → ${iE.lab || "–"}${p.end && i12 !== "nyo" && m12 < S.R.n ? ` → ${fmonth(S.mIso[m12])}` : !p.end ? ` (${L("sürüyor", "ongoing")})` : ""}`)}</td>`;
      const gA = avg(g, Y), pbA = avg(ANN(c, "pb"), Y), cr = qAvg(QQ(c, "crReal"), p);
      const after = p.end ? (b + 1 > lastY ? `<small class="dim">${L("henüz gözlenmedi", "not yet observed")}</small>` : `<b class="${cls(at(g, b + 1))}">${f1(at(g, b + 1))}</b>`) : "–";
      h += `<tr class="${p.id === k.prog ? "sel" : ""}"><td class="l"><b>${esc(pLabel(p))}</b> <span class="tag ${p.crisis ? "crisis" : p.end ? "ok" : "on"}">${esc(p[isEN() ? "en" : "tr"].outcome)}</span>${p.end ? "" : `<br><small class="dim">${L(`çıkış yerine son tam yıl (${b})`, `last full year (${b}) instead of exit`)}</small>`}</td>` +
        infCell +
        `<td>${f1(g0.v)} / ${f1(gA.v)} / <b class="${cls(at(g, b))}">${f1(at(g, b))}</b> / ${after}${sm(`${g0.lab || "–"} / ${gA.lab} / ${b} / ${b + 1}`)}</td>` +
        `<td>${f1(ca0.v)} → <b class="${cls(at(ca, b))}">${f1(at(ca, b))}</b>${sm(`${ca0.lab || "–"} → ${b}`)}</td>` +
        `<td class="${cls(pbA.v)}">${f1(pbA.v)}${sm(pbA.lab)}</td><td>${f1(d0.v, 0)} → ${f1(at(ANN(c, "gdebt"), b), 0)}${sm(`${d0.lab || "–"} → ${b}`)}</td>` +
        `<td class="${cls(cr.v)}">${f1(cr.v)}${sm(cr.lab)}</td></tr>`;
    }
    $("mkTable").innerHTML = h + "</tbody>";
    $("mkTableLag").textContent = L("“Önce”, program başladığında yayımlanmış son yıllık veridir.",
      "“Before” is the latest annual figure published when the program began.");
  }

  // ── Gösterge listesi: Programlar ve Karşılaştırma ortak kullanır ──
  const PV_METRICS = [
    // key, tr, en, birim, kapsam ("t" hedef, "a" hedef + fonlama), seviye mi (100'e endekslenebilir)
    ["carry", "Carry getirisi (açılış tarihine göre)", "Carry return (by opening date)", "%", "t", false],
    ["cum", "Kümülatif carry endeksi (aylık yenilenen)", "Cumulative carry index (rolled monthly)", "idx", "t", true],
    ["rate", "Faizler (politika, gecelik, 2 ve 10 yıl)", "Interest rates (policy, overnight, 2Y and 10Y)", "%", "a", false],
    ["inf", "Enflasyon (12 aylık TÜFE)", "Inflation (12-month CPI)", "%", "a", false],
    ["real", "Reel faiz (12 aylık TÜFE)", "Real rate (12-month CPI)", "%", "a", false],
    ["fx", "Döviz kuru", "Exchange rate", "lvl", "t", true],
    ["fx12", "Kur değişimi (12 ay, + = değer kaybı)", "FX change (12 months, + = depreciation)", "%", "t", false],
    ["vol", "Kur volatilitesi (yıllıklandırılmış)", "FX volatility (annualised)", "%", "t", false],
    ["cvr", "Faiz farkı / kur volatilitesi (CVR)", "Carry-to-volatility ratio (CVR)", "x", "t", false],
    ["diff", "Faiz farkı (yıllık)", "Interest rate differential (annual)", "pp", "t", false],
    ["be", "Başabaş kur değişimi (vade boyunca)", "Break-even FX change (over the holding period)", "%", "t", false],
    // diğer EM'lere göre: sepet üstteki para birimi seçimidir, para biriminin kendisi hariç
    ["premMed", "Diğer ülkelere göre faiz farkı (medyan)", "Rate differential vs EM peers (median)", "pp", "t", false],
    ["cvr12", "CVR değişimi (12 ay, log × 100)", "CVR change (12 months, log × 100)", "log", "t", false],
    ["cvrD", "CVR değişimine faiz farkının katkısı (12 ay)", "CVR change from the interest rate differential (12 months)", "log", "t", false],
    ["cvrV", "CVR değişimine kur volatilitesinin katkısı (12 ay)", "CVR change from FX volatility (12 months)", "log", "t", false],
    ["prem", "Diğer ülkelere göre faiz farkı (ortalama)", "Rate differential vs EM peers (mean)", "pp", "t", false],
    ["rank", "Faiz sıralaması (%100 = en yüksek)", "Rate rank (100% = highest)", "%", "t", false],
    ["realPrem", "Diğer ülkelere göre reel faiz farkı (medyan)", "Real rate differential vs EM peers (median)", "pp", "t", false],
    ["infPrem", "Diğer ülkelere göre enflasyon farkı (medyan)", "Inflation differential vs EM peers (median)", "pp", "t", false],
    ["cvrRel", "Diğer ülkelere göre CVR farkı (medyan)", "CVR difference vs EM peers (median)", "x", "t", false],
    ["retRel", "Diğer ülkelere göre carry getirisi farkı (medyan)", "Carry return difference vs EM peers (median)", "pp", "t", false],
    ["fxRel", "Diğer ülkelere göre değer kaybı farkı (12 ay, medyan)", "Depreciation difference vs EM peers (12 months, median)", "pp", "t", false],
    ["reerRel", "Diğer ülkelere göre REER değişimi farkı (12 ay, medyan)", "REER change difference vs EM peers (12 months, median)", "pp", "t", false],
    ["realDiff", "Reel faiz farkı (fonlama ülkesine göre)", "Real rate differential to the funding country", "pp", "t", false],
    ["infDiff", "Enflasyon farkı (fonlama ülkesine göre)", "Inflation differential to the funding country", "pp", "t", false],
    ["emp3", "Kur baskısı endeksi, EMP (3 aylık ortalama)", "Exchange market pressure, EMP (3-month average)", "σ", "t", false],
    ["emp", "Kur baskısı endeksi, EMP (aylık)", "Exchange market pressure, EMP (monthly)", "σ", "t", false],
    ["resExImf", "IMF kredileri hariç rezervler (milyar USD, yıllık)", "Reserves net of IMF credit (USD bn, annual)", "lvl", "t", false],
    ["gap5", "REER sapması (5 yıllık ortalama)", "REER gap (5-year average)", "%", "t", false],
    ["gap10", "REER sapması (10 yıllık ortalama)", "REER gap (10-year average)", "%", "t", false],
    ["gapHP", "REER sapması (HP filtresi)", "REER gap (HP filter)", "%", "t", false],
    ["reerPct", "REER’in tarihsel yüzdeliği", "REER historical percentile", "%", "t", false],
    ["comp", "Volatilitede düşüş (30/252 gün)", "Volatility decline (30/252 days)", "%", "t", false],
    ...(CDI_ON ? [["cdi", "CDI (CDI sekmesi ayarlarıyla)", "CDI (CDI tab settings)", "0–100", "t", false]] : []),
    ["reer", "Reel efektif döviz kuru (REER)", "Real effective exchange rate (REER)", "lvl", "t", true],
    ["reer12", "REER değişimi (12 ay)", "REER change (12 months)", "%", "t", false],
    ["res", "İthalat karşılama süresi (ay)", "Import cover (months)", "x", "t", false],
    ["resbn", "Rezervler (milyar USD)", "Reserves (USD bn)", "lvl", "t", true],
    ["resCh12", "Rezerv değişimi (12 ay)", "Change in reserves (12 months)", "%", "t", false],
    ["resBis", "Rezerv / yabancı bankalara 1 yıl içinde ödenecek borç (çeyreklik)", "Reserves / debt to foreign banks due within 1 year (quarterly)", "x", "t", false],
    ["resM2", "Rezerv / geniş para (yıllık)", "Reserves / broad money (annual)", "%", "t", false],
    ["resGdp", "Rezerv / GSYH (yıllık)", "Reserves / GDP (annual)", "%", "t", false],
    ["resTot", "Altın dâhil rezervler (milyar USD, yıllık)", "Reserves including gold (USD bn, annual)", "lvl", "t", true],
    ["goldSh", "Altının rezervlerdeki payı (yıllık)", "Gold share of reserves (annual)", "%", "t", false],
    ["ca", "Cari denge (% GSYH)", "Current account (% of GDP)", "%", "t", false],
    ["resStd", "Rezerv / kısa vadeli dış borç (yıllık)", "Reserves / short-term external debt (annual)", "x", "t", false],
    ["fdi", "Doğrudan yatırım net girişi (% GSYH, yıllık)", "Net FDI inflow (% of GDP, annual)", "%", "t", false],
    ["pf", "Portföy net girişi (% GSYH, yıllık)", "Net portfolio inflow (% of GDP, annual)", "%", "t", false],
    ["oi", "Diğer yatırım ve türevler, net giriş (% GSYH, yıllık)", "Net inflow of other investment and derivatives (% of GDP, annual)", "%", "t", false],
    ["resUse", "Rezerv kullanımı (% GSYH, yıllık)", "Reserve use (% of GDP, annual)", "%", "t", false],
    ["gdpG", "Reel GSYH büyümesi (yıllık)", "Real GDP growth (annual)", "%", "t", false],
    ["xVol", "İhracat hacmi, yıllık değişim", "Export volume, annual change", "%", "t", false],
    ["mVol", "İthalat hacmi, yıllık değişim", "Import volume, annual change", "%", "t", false],
    ["xVolI", "İhracat hacmi (2015 = 100, yıllık)", "Export volume (2015 = 100, annual)", "lvl", "t", true],
    ["mVolI", "İthalat hacmi (2015 = 100, yıllık)", "Import volume (2015 = 100, annual)", "lvl", "t", true],
    ["pb", "Faiz dışı denge (% GSYH, yıllık)", "Primary balance (% of GDP, annual)", "%", "t", false],
    ["intr", "Faiz gideri (% GSYH, yıllık)", "Interest expense (% of GDP, annual)", "%", "t", false],
    ["gdebt", "Kamu brüt borcu (% GSYH, yıllık)", "Gross public debt (% of GDP, annual)", "%", "t", false],
    ["unR", "İşsizlik oranı (yıllık)", "Unemployment rate (annual)", "%", "t", false],
    ["unRQ", "İşsizlik oranı (çeyreklik)", "Unemployment rate (quarterly)", "%", "t", false],
    ["lu4", "Atıl işgücü oranı (yıllık)", "Labour underutilisation rate (annual)", "%", "t", false],
    ["lu4Q", "Atıl işgücü oranı (çeyreklik)", "Labour underutilisation rate (quarterly)", "%", "t", false],
    ["lfpr", "İşgücüne katılma oranı (yıllık)", "Labour force participation rate (annual)", "%", "t", false],
    ["lfprQ", "İşgücüne katılma oranı (çeyreklik)", "Labour force participation rate (quarterly)", "%", "t", false],
    ["epr", "İstihdam oranı (yıllık)", "Employment rate (annual)", "%", "t", false],
    ["eprQ", "İstihdam oranı (çeyreklik)", "Employment rate (quarterly)", "%", "t", false],
    ["empN", "İstihdam (milyon kişi, yıllık)", "Employment (million, annual)", "lvl", "t", true],
    ["empNQ", "İstihdam (milyon kişi, çeyreklik)", "Employment (million, quarterly)", "lvl", "t", true],
    ["uneN", "İşsiz sayısı (milyon kişi, yıllık)", "Unemployed (million, annual)", "lvl", "t", true],
    ["uneNQ", "İşsiz sayısı (milyon kişi, çeyreklik)", "Unemployed (million, quarterly)", "lvl", "t", true],
    ["crReal", "Özel sektör kredisi, reel yıllık büyüme (çeyreklik)", "Private credit, real annual growth (quarterly)", "%", "t", false],
    ["cr", "Özel sektör kredisi / GSYH (çeyreklik)", "Private credit / GDP (quarterly)", "%", "t", false],
    ["dolz", "Mevduat dolarizasyonu (%)", "Deposit dollarization (%)", "%", "t", false],
    ["dolzK", "Mevduat dolarizasyonu, KKM dâhil (%)", "Deposit dollarization, including KKM (%)", "%", "t", false],
    ["bankExt", "Yabancı bankaların yurt içi bankalardan alacakları (milyar USD, çeyreklik)", "Foreign bank claims on domestic banks (USD bn, quarterly)", "lvl", "t", true],
    ["ca12", "Cari denge, son 12 ay (% GSYH, çeyreklik)", "Current account, last 12 months (% of GDP, quarterly)", "%", "t", false],
    ["resStdQ", "Rezerv / kısa vadeli dış borç (çeyreklik, QEDS)", "Reserves / short-term external debt (quarterly, QEDS)", "x", "t", false],
    ["resDue", "Rezerv / 12 ayda ödenecek anapara (QEDS)", "Reserves / principal due within 12 months (QEDS)", "x", "t", false],
    ["fgnLC", "Yabancı payı: yerel para cinsi devlet tahvili (%)", "Foreign share: local-currency government bonds (%)", "%", "t", false],
    ["fgnLCusd", "Yabancıların yerel para cinsi devlet tahvili (milyar USD)", "Foreign holdings of local-currency government bonds (USD bn)", "lvl", "t", true],
    ["fgnLCflow", "Yabancıların net tahvil alımı, tahmini (milyar USD, çeyreklik)", "Net foreign bond purchases, estimate (USD bn, quarterly)", "lvl", "t", false],
    ["trStRem", "TCMB kısa vadeli dış borç, kalan vadeye göre (milyar USD)", "CBRT short-term external debt, remaining maturity (USD bn)", "lvl", "t", true],
    ["trNet", "TCMB net rezerv, Stand-By (milyar USD)", "CBRT net reserves, Stand-By (USD bn)", "lvl", "t", false],
    ["trExSwap", "TCMB swap hariç net rezerv, tahmin (milyar USD)", "CBRT net reserves ex swaps, estimate (USD bn)", "lvl", "t", false],
  ];
  /* Karşılaştırma: aynı göstergenin sıklıkları. M aylık, Q çeyreklik, T son dört çeyrek, A yıllık. Anahtar yıllık serinin adıdır */
  const EW_FAM = { xVol: { Q: "xVolQ", A: "xVol" }, mVol: { Q: "mVolQ", A: "mVol" }, xVolI: { Q: "xVolIQ", A: "xVolI" }, mVolI: { Q: "mVolIQ", A: "mVolI" }, ca: { T: "ca12", Q: "ca1", A: "ca" }, fdi: { T: "fdi12", Q: "fdi1", A: "fdi" }, pf: { T: "pf12", Q: "pf1", A: "pf" }, oi: { T: "oix12", Q: "oix1", A: "oi" }, resUse: { T: "res12", Q: "res1", A: "resUse" },
    gdpG: { Q: "rgdpQ", A: "gdpG" }, resStd: { A: "resStd", Q: "resStdQ" }, unR: { M: "unRM", Q: "unRQ", A: "unR" }, lu4: { M: "lu4M", Q: "lu4Q", A: "lu4" }, lfpr: { M: "lfprM", Q: "lfprQ", A: "lfpr" },
    epr: { M: "eprM", Q: "eprQ", A: "epr" }, empN: { M: "empNM", Q: "empNQ", A: "empN" }, uneN: { M: "uneNM", Q: "uneNQ", A: "uneN" } };
  const EW_VF = {}; for (const m in EW_FAM) for (const f in EW_FAM[m]) EW_VF[EW_FAM[m][f]] = { m, f };
  const EW_FL = { M: ["Aylık", "Monthly"], Q: ["Çeyreklik", "Quarterly"], T: ["Son 12 ay", "TTM"], A: ["Yıllık", "Annual"] }, ewFL = (f) => (isEN() ? EW_FL[f][1] : EW_FL[f][0]);
  /* Kategoriler: Programlar'da ve Karşılaştırma'da gösterge listesinin başlıkları. Gruba yazılmayan gösterge sona "Diğer" olarak düşer. */
  const PV_GROUPS = [
    ["carry", "Carry ve getiri", "Carry and return", ["cum", "carry", "diff", "be", "cvr", "cvr12", "cvrD", "cvrV", "cdi"]],
    ["em", "Diğer ülkelere göre", "Versus EM peers", ["premMed", "prem", "rank", "realPrem", "infPrem", "cvrRel", "retRel", "fxRel", "reerRel"]],
    ["rate", "Faiz ve enflasyon", "Rates and inflation", ["rate", "real", "realDiff", "inf", "infDiff"]],
    ["fx", "Kur ve REER", "FX and REER", ["fx", "fx12", "vol", "comp", "reer", "reer12", "gap5", "gap10", "gapHP", "reerPct"]],
    ["emp", "Kur baskısı endeksi", "Exchange market pressure", ["emp3", "emp"]],
    ["res", "Rezerv", "Reserves", ["resbn", "resCh12", "resExImf", "res", "resStd", "resBis", "resStdQ", "resDue", "resM2", "resGdp", "resTot", "goldSh"]],
    ["ext", "Dış denge", "External balance", ["ca", "ca12", "fdi", "pf", "oi", "resUse", "xVol", "mVol", "xVolI", "mVolI"]],
    ["gdp", "Büyüme ve maliye", "Growth and fiscal", ["gdpG", "pb", "intr", "gdebt"]],
    ["lab", "İşgücü piyasası", "Labour market", ["unR", "unRQ", "lu4", "lu4Q", "lfpr", "lfprQ", "epr", "eprQ", "empN", "empNQ", "uneN", "uneNQ"]],
    ["cred", "Kredi, mevduat ve yabancı yatırımcı", "Credit, deposits and foreign investors", ["crReal", "cr", "dolz", "dolzK", "bankExt", "fgnLC", "fgnLCusd", "fgnLCflow"]],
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

  /* ── Kur baskısı endeksi (EMP) ──
     EMP_t = Δln S_t / σ(Δln S) − Δln R_t / σ(Δln R);  S: ay sonu USD kuru (yukarı = değer kaybı), R: altın hariç rezerv.
     σ: içinde bulunulan ay hariç önceki 36 ay (en az 24), geleceğe bakmaz. Alt sınırlar bölmenin patlamasını önler: kurda aylık
     PEG/√12 (yıllık %0,5; CVR'nin sabit kur eşiği), rezervde aylık %0,5. */
  const EMP_W = 36, EMP_MIN = 24, EMP_FS = PEG / Math.sqrt(12), EMP_FR = 0.005;
  const dLogM = (get) => { const o = new Array(S.R.n).fill(null); for (let m = 1; m < S.R.n; m++) { const a = get(m), b = get(m - 1); if (a > 0 && b > 0) o[m] = Math.log(a / b); } return o; };
  function usdM(c) {
    const key = `usdm|${c}`;
    if (S.cache[key]) return S.cache[key];
    const P = pair(c, "USD", "m"), o = new Array(S.R.n).fill(null);
    for (let i = 0; i < P.n; i++) { const m = S.mOf[P.d[i]]; if (m >= 0) o[m] = P.s[i]; }
    return (S.cache[key] = o);
  }
  function trailSd(d) {
    return d.map((_, m) => {
      const v = [];
      for (let i = Math.max(0, m - EMP_W); i < m; i++) if (d[i] != null) v.push(d[i]);
      if (v.length < EMP_MIN) return null;
      const u = mean(v); return Math.sqrt(v.reduce((s, x) => s + (x - u) ** 2, 0) / (v.length - 1));
    });
  }
  function empOf(c) {
    const key = `emp|${c}`;
    if (S.cache[key]) return S.cache[key];
    const u = usdM(c), dS = dLogM((m) => u[m]), dR = dLogM((m) => resBnAt(c, m)), sS = trailSd(dS), sR = trailSd(dR);
    const fx = dS.map((v, m) => (v == null || sS[m] == null ? null : v / Math.max(sS[m], EMP_FS))), rs = dR.map((v, m) => (v == null || sR[m] == null ? null : -v / Math.max(sR[m], EMP_FR)));
    const emp = fx.map((v, m) => (v == null || rs[m] == null ? null : v + rs[m]));
    const avg3 = (a) => a.map((v, m) => (m < 2 || v == null || a[m - 1] == null || a[m - 2] == null ? null : (v + a[m - 1] + a[m - 2]) / 3));
    return (S.cache[key] = { emp, fx, rs, emp3: avg3(emp), fx3: avg3(fx), rs3: avg3(rs), dS, dR });
  }

  /* ── REER sapması: REER / trend − 1. Trend yalnız o aya kadarki veriyi kullanır (geleceğe bakmaz) ──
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
    const v = r == null || rf == null ? null : ccRate(c, r, convFor(c, a, k.conv, m), m) - ccRate(k.f, rf + k.bps / 100, convFor(k.f, b, k.conv, m), m);
    return isFinite(v) ? v : null;
  };
  function emMonthly(what, c, k) {
    const key = `emm|${what}|${c}|${k.f}|${k.bps}|${k.conv}|${k.proxy}|${k.freq}|${k.win}|${k.n}|${k.ann ? 1 : 0}`;
    if (S.cache[key]) return S.cache[key];
    const out = new Array(S.R.n).fill(null), kk = Object.assign({}, k, { c }), put = (m, v) => { if (m >= 0 && m < out.length && v != null && isFinite(v)) out[m] = v; };
    if (what === "diff") for (let m = 0; m < out.length; m++) put(m, diffM(c, m, k));
    else if (what === "real") for (let m = 0; m < out.length; m++) put(m, realRate(rateM(c, m, k.proxy)[0], infAt(c, m)));
    else if (what === "inf") for (let m = 0; m < out.length; m++) put(m, infAt(c, m));
    else if (what === "reer12") for (let m = 0; m < out.length; m++) put(m, reer12(c, m));
    else if (what === "cvr") { if (pair(c, k.f, k.freq).n || pair(c, k.f, "m").n) for (const p of cvrM(Object.assign(kk, { freq: pair(c, k.f, k.freq).n ? k.freq : "m" }))) put(p.m, p.y); }
    else if (what === "fx12") { const P = pair(c, k.f, "m"); for (let i = 12; i < P.n; i++) if (P.d[i] - P.d[i - 12] < 380) put(S.mOf[P.d[i]], (P.s[i] / P.s[i - 12] - 1) * 100); }
    else if (what === "ret") { const P = pair(c, k.f, "m"); if (P.n) for (const p of positions(Object.assign(kk, { freq: "m" }))) put(S.mOf[P.d[p.i]], x100(k.ann ? p.ann : p.r)); }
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
  const pvMeta = (key, sub) => (RT[key] && (key !== "rate" || sub) ? [key, RT[key][0], RT[key][1], "%", "a", false] : PV_METRICS.find((m) => m[0] === key)) || (EW_VF[key] && PV_METRICS.find((m) => m[0] === EW_VF[key].m)) || PV_METRICS[0];
  /* Serinin birimi (eksen başlığı ve lejant): % ölçeğinde seviye serileri "% değişim", oran serileri "yüzde puan fark" */
  const PV_USD = ["resbn", "resTot", "resExImf", "bankExt", "fgnLCusd", "fgnLCflow", "trStRem", "trNet", "trExSwap"];
  const pvUnit = (m, mode, k) => {
    const u = pvMeta(m)[3], lvl = pvMeta(m)[5];
    if (mode === "pct") return lvl ? L("% değişim", "% change") : u === "%" || u === "pp" ? L("yüzde puan fark", "pp change") : L("fark", "change");
    if (m === "cum") return L("Endeks (başlangıç = 100)", "Index (start = 100)");
    if (m === "reer" || /^[xm]VolI$/.test(m)) return L("Endeks", "Index");
    if (m === "fx") return L(`1 ${k.f} karşılığı`, `Per 1 ${k.f}`);
    if (PV_USD.includes(m)) return L("Milyar USD", "USD bn");
    if (/^(empN|uneN)Q?$/.test(m)) return L("Milyon kişi", "Million people");
    if (m === "res") return L("Ay", "Months");
    if (u === "%") return /GSYH/.test(pvMeta(m)[1]) ? L("% GSYH", "% of GDP") : "%";
    if (u === "pp") return L("Yüzde puan", "Percentage points");
    if (u === "x") return L("Kat", "Ratio (×)");
    if (u === "log") return L("Log değişim × 100", "Log change × 100");
    if (u === "σ") return L("Standart sapma", "Standard deviations");
    return u;
  };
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
          x.push(P.iso[p.i]); y.push(x100(k.ann ? p.ann : p.r));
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
      case "pol": case "y2": case "y10": return monthly((m) => yldAt(c, row.m, m));
      case "inf": return monthly((m) => infAt(c, m));
      case "dolz": return monthly((m) => dolAt(c, m));
      case "dolzK": return monthly((m) => (c !== "TRY" ? null : dolAt("TRY_kkm", m) ?? dolAt("TRY", m)));      // KKM Aralık 2021'de başladı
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
      case "emp": case "emp3": { const E = empOf(c), a = row.m === "emp" ? E.emp : E.emp3; return monthly((m) => a[m]); }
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
      case "resExImf": case "resTot": case "goldSh": case "resGdp": case "resM2": case "resStd": case "fdi": case "pf": case "oi": case "resUse": case "gdpG": case "xVol": case "mVol": case "xVolI": case "mVolI": case "pb": case "intr": case "gdebt": case "unR": case "lu4": case "lfpr": case "epr": case "empN": case "uneN": { const s = annS(c, row.m); return { x: s.x, y: s.y, f: "A" }; }
      case "crReal": case "cr": case "bankExt": case "ca12": case "resStdQ": case "resBis": case "resDue": case "fgnLC": case "fgnLCusd": case "fgnLCflow": case "unRQ": case "lu4Q": case "lfprQ": case "eprQ": case "empNQ": case "uneNQ": { const s = qS(c, row.m); return { x: s.x, y: s.y, f: "Q" }; }
      case "trNet": case "trExSwap": case "trStRem": { if (c !== "TRY" || !S.MAC.trres) return { x: [], y: [] }; const a = S.MAC.trres[{ trNet: "nir", trExSwap: "exSwap", trStRem: "stRem" }[row.m]]; return a ? monthly((m) => a[mIdx(m)]) : { x: [], y: [] }; }
    }
    const vf = EW_VF[row.m];
    if (vf && vf.f === "M") { const a = c === "TRY" && S.MAC.trLab && S.MAC.trLab[vf.m]; return a ? monthly((m) => a[mIdx(m)]) : { x: [], y: [] }; }
    if (vf && vf.f !== "A") { const s = qS(c, row.m); return { x: s.x, y: s.y, f: "Q" }; }
    return { x: [], y: [] };
  }
  const ymN = (s) => +s.slice(0, 4) * 12 + (+s.slice(5, 7) - 1);
  const dimOf = (y, m0) => new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate();
  const evMonths = (d, an) => ymN(d) - ymN(an) + ((+d.slice(8, 10) || 1) - 1) / dimOf(+d.slice(0, 4), +d.slice(5, 7) - 1);
  // ── Karşılaştırma: programın seçilen ayı t = 0; öncesi ve sonrası, istenen göstergelerle ──
  /* Bütün seriler aylık ızgaraya (S.mIso) oturur: günlük seride ayın son değeri, çeyreklikte çeyreğin son ayı, yıllıkta Aralık.
     step: gözlem aralığı (1 / 3 / 12 ay). L: seviye serisi (değişim log / %), değilse oran (değişim puan farkı). */
  const EW_A = new Set(["ca", "resExImf", "resTot", "goldSh", "resGdp", "resM2", "resStd", "fdi", "pf", "oi", "resUse", "gdpG", "xVol", "mVol", "xVolI", "mVolI", "pb", "intr", "gdebt", "unR", "lu4", "lfpr", "epr", "empN", "uneN"]);
  const EW_Q = new Set(["crReal", "cr", "bankExt", "ca12", "resStdQ", "resBis", "resDue", "fgnLC", "fgnLCusd", "fgnLCflow", "unRQ", "lu4Q", "lfprQ", "eprQ", "empNQ", "uneNQ"]);
  const ewStep = (m) => (EW_VF[m] ? { M: 1, Q: 3, T: 3, A: 12 }[EW_VF[m].f] : EW_A.has(m) ? 12 : EW_Q.has(m) ? 3 : 1);
  const ewL = (m) => m === "cum" || !!pvMeta(m)[5];
  const ewKey = (k) => `${k.f}|${k.bps}|${k.conv}|${k.proxy}|${k.freq}|${k.win}|${k.n}|${k.ann ? 1 : 0}`;
  function ewSer(m, c, k) {
    const key = `ew|${m}|${c}|${ewKey(k)}|${pvGroupOf(m)[0] === "em" ? chosen().join() : ""}`;
    if (S.cache[key]) return S.cache[key];
    const N = S.R.n, step = ewStep(m), lev = ewL(m), v = new Array(N).fill(null), d = new Array(N).fill(null), seg = new Array(N).fill(0);
    if (m === "cum") {                                   // aylık yenilenen işlemin getirisi; boşlukta yeni parça (seg) başlar
      const kk = Object.assign({}, k, { c, freq: "m" }), P = pair(c, k.f, "m"), AC = accr(c, 0, kk), AF = accr(k.f, k.bps, kk);
      let x = 1, sg = 0;
      for (let i = 0; i + 1 < P.n; i++) {
        const a = S.mOf[P.d[i]], b = S.mOf[P.d[i + 1]], ok = b === a + 1 && P.d[i + 1] - P.d[i] <= 40, gc = ok ? growth(AC, P.d[i], P.d[i + 1]) : null, gf = ok ? growth(AF, P.d[i], P.d[i + 1]) : null;
        const r = gc == null || gf == null ? null : P.s[i] / P.s[i + 1] * gc - gf;
        if (r == null || r <= -1) continue;
        if (v[a] == null) { sg++; x = 1; v[a] = 1; seg[a] = sg; }
        x *= 1 + r; v[b] = x; d[b] = Math.log(1 + r); seg[b] = sg;
      }
    } else {
      const s = pvSeries({ m, c }, m === "fx" ? Object.assign({}, k, { freq: "m" }) : k, 0, S.lastDay), add = m === "ca" ? 0 : step === 12 ? 5 : step === 3 ? 1 : 0;
      s.x.forEach((x, i) => {
        const y = s.y[i], day = dnum(String(x)), mo = day >= 0 && day < S.ND ? S.mOf[day] + add : -1;
        if (y == null || !isFinite(y) || mo < 0 || mo >= N || (mo + 1) % step) return;
        v[mo] = y;
      });
      const bp = ((S.MAC.labBrk || {})[c] || {})[m];       // işgücü sayılarında kapsam değişikliği: iki yanı karşılaştırılmaz
      if (bp) seg.fill(1, (+bp.slice(0, 4) - 1957) * 12 + (bp.length > 4 ? +bp.slice(-1) * 3 - 1 : 11));
      for (let j = step; j < N; j++) if (v[j] != null && v[j - step] != null && seg[j] === seg[j - step]) d[j] = lev ? (v[j] > 0 && v[j - step] > 0 ? Math.log(v[j] / v[j - step]) : null) : v[j] - v[j - step];
    }
    return (S.cache[key] = { m, c, step, L: lev, v, d, seg });
  }
  /* Diğer para birimlerinin medyanı (en az üç üye). Seviye serisinde üyelerin aylık değişimlerinin medyanı zincirlenir. */
  /* 2 yıllık seride başka enstrüman kullanılan ülkeler: çizgide ve tabloda yazılır, EM medyanına yalnız istenirse girer */
  const Y2ALT = { MXN: ["1 yıllık bono", "1-year bill"], HUF: ["2 yıllık faiz takası", "2-year swap"], ZAR: ["0–3 yıllık tahvil", "0–3 year bonds"] }, y2Alt = (m, c) => (m === "y2" && Y2ALT[c] ? L(...Y2ALT[c]) : "");
  function ewPeer(m, c, k) {
    const mem = chosen().filter((x) => x !== c && (S.ew.y2alt || !y2Alt(m, x))), key = `ewp|${m}|${c}|${ewKey(k)}|${mem.join()}`;
    if (S.cache[key]) return S.cache[key];
    const Q = mem.map((x) => ewSer(m, x, k)), N = S.R.n, step = ewStep(m), lev = ewL(m), v = new Array(N).fill(null), d = new Array(N).fill(null), seg = new Array(N).fill(0);
    const med = (j, f) => { const a = Q.map((q) => q[f][j]).filter((x) => x != null); return a.length >= 3 ? median(a) : null; };
    let sg = 0;
    for (let j = step - 1; j < N; j += step) {
      if (!lev) { v[j] = med(j, "v"); if (j >= step && v[j] != null && v[j - step] != null) d[j] = v[j] - v[j - step]; continue; }
      const g = j >= step ? med(j, "d") : null;
      if (g == null) continue;
      if (v[j - step] == null) { sg++; v[j - step] = 1; seg[j - step] = sg; }
      v[j] = v[j - step] * Math.exp(g); d[j] = g; seg[j] = sg;
    }
    return (S.cache[key] = { m, c, step, L: lev, v, d, seg, peer: true });
  }
  /* Olay zamanı: t = 0 ayını içeren dönem (ay, çeyrek, yıl) 0'dır; x ay cinsinden, dönem adımının katıdır. ewI: x konumundaki gözlemin sırası.
     Taban her seride t = 0 dönemidir */
  const ewX = (A, m, t0) => (Math.floor(m / A.step) - Math.floor(t0 / A.step)) * A.step;
  const ewI = (A, t0, x) => (Math.floor(t0 / A.step) + Math.round(x / A.step)) * A.step + A.step - 1;
  const ewBase = (A, t0) => { const j = ewI(A, t0, 0); return j < A.v.length && A.v[j] != null ? j : -1; };
  const ewChg = (A, a, b) => (a < 0 || b < 0 || A.seg[a] !== A.seg[b] ? null : A.L ? (A.v[a] > 0 ? (A.v[b] / A.v[a] - 1) * 100 : null) : A.v[b] - A.v[a]);
  const ewSd = (a) => { const u = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - u) ** 2, 0) / (a.length - 1)); };
  /* Gösterimler (b: taban gözlemin sırası): raw değer, chg t = 0'a göre değişim, idx t = 0 = 100 (oranlar endekslenmez, puan farkı kalır) */
  function ewTf(A, disp, b, lo, hi) {
    const N = A.v.length, out = new Array(N).fill(null), a1 = Math.min(N - 1, hi);
    for (let j = Math.max(0, lo); j <= a1; j++) {
      if (A.v[j] == null) continue;
      if (disp === "raw") out[j] = A.m === "cum" || (A.peer && A.L) ? (b < 0 || A.seg[j] !== A.seg[b] ? null : 100 * A.v[j] / A.v[b]) : A.v[j];
      else if (b >= 0) { const c = ewChg(A, b, j); out[j] = c == null ? null : disp === "idx" && A.L ? 100 + c : c; }
    }
    return out;
  }
  const EW_DISP = [["raw", "Değer", "Value"], ["chg", "t = 0’a göre değişim", "Change from t = 0"], ["idx", "t = 0 = 100", "t = 0 = 100"]];
  const ewUnit = (m, disp, k) => ((disp === "raw" && m === "cum") || (disp === "idx" && ewL(m)) ? L("Endeks (t = 0 = 100)", "Index (t = 0 = 100)") : disp === "raw" ? pvUnit(m, "raw", k) : ewL(m) ? L("% değişim", "% change") : ["%", "pp"].includes(pvMeta(m)[3]) ? L("Puan değişim", "Change, pp") : L("Değişim", "Change"));

  const EW_DEF = { t0: "start", m: null, pre: 24, post: 60, disp: "raw", dm: { reer: "chg" }, lay: "pan", fq: { unR: "M", resStd: "Q" }, peer: false, avg: ["ok", "bad"], stat: "med", ms: ["reer", "inf", "unR", "ca", "fdi", "cum"], ps: [], cb: "TRY-1998", cn: 0, np: false, cs: [], cm: null, npPeer: true, y2alt: false };
  S.ew = (() => { let o = {}; try { o = JSON.parse(safeGet("dzc-olay") || "{}") || {}; } catch (_) { o = {}; }
    const s = Object.assign({}, EW_DEF, o), okM = (m) => PV_METRICS.some((q) => q[0] === m);
    delete s.base; s.fq = s.fq && typeof s.fq === "object" && !Array.isArray(s.fq) ? Object.assign({}, s.fq) : {};
    // sıklığı adında olan gösterge (ör. ca12) göstergenin kendisine ve sıklığına ayrılır
    s.ms = (Array.isArray(s.ms) ? s.ms : EW_DEF.ms).map((m) => { const v = EW_VF[m]; if (v && v.m !== m) { s.fq[v.m] = v.f; return v.m; } return m; }).filter((m, q, a) => a.indexOf(m) === q);
    s.ms = s.ms.filter(okM).slice(0, 8); s.ps = Array.isArray(s.ps) ? s.ps : []; s.avg = Array.isArray(s.avg) ? s.avg : [];
    if (!EW_DISP.some((q) => q[0] === s.disp)) s.disp = "raw";
    s.dm = s.dm && typeof s.dm === "object" && !Array.isArray(s.dm) ? Object.fromEntries(Object.entries(s.dm).filter(([, d]) => EW_DISP.some((q) => q[0] === d))) : {};
    if (!["start", "exit"].includes(s.t0) && !(s.t0 === "m" && Number.isInteger(s.m))) s.t0 = "start";
    delete s.n; delete s.W;
    s.np = s.np === true; s.npPeer = s.npPeer !== false; s.y2alt = s.y2alt === true; s.cs = (Array.isArray(s.cs) ? s.cs : []).filter((c) => TARGETS.includes(c)); if (!Number.isInteger(s.cm)) s.cm = null;
    return s; })();
  /* Göstergenin gösterimi: grafiğin kendi seçimi (dm), yoksa üstteki ortak seçim. Tek grafikte hep ortak seçim */
  const ewDp = (m) => (S.ew.lay === "pan" && S.ew.dm[RT[m] ? "rate" : m]) || S.ew.disp;
  /* Faizler: seçilen seriler (fq.rate: all, pol, rate, y2, y10). Birden çok seri tek panelde çizilir */
  const ewRt = () => (RTS[S.ew.fq.rate] ? S.ew.fq.rate : "all"), ewSubs = (m) => (m !== "rate" ? [m] : ewRt() === "all" ? RTK : [ewRt()]);
  const ewSubName = (m) => (RT[m] ? L(...RT[m]) : ewName(m));
  const ewSave = () => safeSet("dzc-olay", JSON.stringify(S.ew));
  const mLast = () => S.mOf[Math.min(S.lastDay, S.ND - 1)];
  const ewMs = (p) => S.mOf[dnum(p.start)], ewMe = (p) => (p.end ? S.mOf[dnum(p.end)] : null);
  const ewProg = (k) => progById(k.prog) || [...S.P].reverse().find((p) => p.cur === k.c) || progById("TRY-2023");
  /* t = 0 ayı: programın başlangıcı, çıkışı ya da istenen herhangi bir ay. Ay seçilince ana çizgi {…program, m0} olur;
     eklenen programlar ve ortalamalar kendi başlangıç ayında sabit kalır. */
  const ewT0 = (p) => (p.m0 != null ? p.m0 : S.ew.t0 === "exit" ? ewMe(p) : ewMs(p));
  /* Program seçilmediğinde: işaretli ülkeler, hepsi aynı takvim ayından (S.ew.cm) hizalanır. Üstte seçili para birimi her zaman listededir */
  const ewNp = (k) => S.ew.np || !progById(k.prog);
  const ewCs = (k) => { const cs = TARGETS.filter((c) => S.ew.cs.includes(c)); return S.ew.np && cs.length ? cs : [k.c, ...cs.filter((c) => c !== k.c)]; };
  const ewCp = (c, m) => { const o = { id: c, cur: c, np: true, m0: m, start: S.mIso[m].slice(0, 7) + "-01", end: null }; return o; };
  const ewMin = (p) => { const P = pair(p.cur, "USD", "m"); return P.n ? S.mOf[P.d[0]] : 0; };       // kurun başladığı ay
  const ewLab = (m) => fmonth(S.mIso[m]);
  const ewPer = (A, m) => (EW_VF[A.m] && EW_VF[A.m].f === "T" ? `${ewPer({ step: 3 }, m)} · ${ewFL("T")}` : A.step === 12 ? S.mIso[m].slice(0, 4) : A.step === 3 ? `${S.mIso[m].slice(0, 4)} Q${Math.floor((+S.mIso[m].slice(5, 7) - 1) / 3) + 1}` : ewLab(m));
  const ewName = (m) => { const t = isEN() ? pvMeta(m)[2] : pvMeta(m)[1]; return EW_FAM[m] ? t.replace(/, (yıllık|annual)\)/, ")").replace(/ \((yıllık|annual)\)/, "") : t; };
  /* Göstergenin q programında kullanılacak sıklığı: seçilen, yoksa eldeki. Seçim yapılmadıysa akımlarda son dört çeyrek, öbürlerinde en sık veri.
     resStd'de yıllık ve çeyreklik kaynakların tanımı farklıdır, biri öbürünün yerine geçmez */
  const EW_FB = { T: ["A", "Q"], Q: ["T", "M", "A"], M: ["Q", "A"], A: ["T", "Q", "M"] };
  const ewAuto = (m) => (m === "resStd" ? ["A", "Q"] : EW_FAM[m].T ? ["T", "A", "Q"] : ["M", "Q", "A"]);
  function ewHas(v, q, k) { const E = S.ew, A = ewSer(v, q.cur, k), t0 = ewT0(q); if (ewBase(A, t0) < 0) return false; let n = 0; for (let x = -Math.floor(E.pre / A.step) * A.step; x <= E.post; x += A.step) { const j = ewI(A, t0, x); if (j >= 0 && j < A.v.length && A.v[j] != null) n++; } return n > 1; }
  const ewFreqs = (m, q, k) => ["M", "Q", "T", "A"].filter((f) => EW_FAM[m][f] && ewHas(EW_FAM[m][f], q, k));
  function ewPick(m, q, k) {
    const F = EW_FAM[m]; if (!F) return m;
    const w = S.ew.fq[m], o = (w && F[w] ? [w, ...(m === "resStd" ? [] : EW_FB[w])] : ewAuto(m)).filter((f) => F[f]);
    return F[o.find((f) => ewHas(F[f], q, k)) || o[0]];
  }

  function renderOlay(k) {
    const E = S.ew, np = ewNp(k), cs = np ? ewCs(k) : [];
    let p = ewProg(k); const me = np ? null : ewMe(p);
    const lo0 = np ? Math.min(...cs.map((c) => ewMin({ cur: c }))) : ewMin(p);
    if (np) { E.cm = Math.max(lo0, Math.min(E.cm == null ? ewT0(p) : E.cm, mLast())); p = ewCp(cs[0], E.cm); if (E.t0 !== "start") E.t0 = "start"; }
    if (E.t0 === "exit" && me == null) E.t0 = "start";
    if (E.t0 === "m") { E.m = Math.max(ewMin(p), Math.min(E.m, mLast())); if (E.m === ewMs(p)) E.t0 = "start"; }
    const pm = E.t0 === "m" ? Object.assign({}, p, { m0: E.m }) : p, M0 = ewT0(pm);
    // ── ayarlar ──
    $("ewProg").innerHTML = `<option value=""${np ? " selected" : ""}>${L("— Program yok —", "— No program —")}</option>` + S.P.map((q) => `<option value="${q.id}"${q === p ? " selected" : ""}>${esc(pLabel(q))}</option>`).join("");
    $("ewT0").hidden = np; $("ewCsRow").hidden = !np; $("ewPsBox").hidden = np; $("ewCmpBox").hidden = np;
    $("ewCs").innerHTML = np ? TARGETS.map((c) => `<label class="pv-prog"><input type="checkbox" value="${c}"${cs.includes(c) ? " checked" : ""}><span class="swatch" style="background:${cs.length === 1 && cs[0] === c ? css("--accent") : COLOR[c]};width:12px;height:3px"></span>${esc(cn(c))}</label>`).join("") : "";
    $("ewFund").innerHTML = $("fund").innerHTML; $("ewFund").value = k.f;
    setSeg("ewT0", E.t0);
    $("ewT0").querySelector('[data-v="exit"]').disabled = me == null;
    { const y0 = +S.mIso[lo0].slice(0, 4), y1 = +S.mIso[mLast()].slice(0, 4), y = +S.mIso[M0].slice(0, 4), mo = +S.mIso[M0].slice(5, 7);
      $("ewMo").innerHTML = (isEN() ? MONTHS_EN : MONTHS_TR).map((t, i) => `<option value="${i + 1}"${i + 1 === mo ? " selected" : ""}>${t}</option>`).join("");
      $("ewYr").innerHTML = Array.from({ length: y1 - y0 + 1 }, (_, i) => y1 - i).map((v) => `<option value="${v}"${v === y ? " selected" : ""}>${v}</option>`).join("");
      $("ewPrev").disabled = M0 <= lo0; $("ewNext").disabled = M0 >= mLast(); }
    for (const id of ["pre", "post"]) $("ew_" + id).value = String(E[id]);
    $("ewDisp").innerHTML = EW_DISP.map((d) => `<option value="${d[0]}"${d[0] === E.disp ? " selected" : ""}>${L(d[1], d[2])}</option>`).join("");
    setSeg("ewLay", E.lay); $("ewPeer").checked = np ? E.npPeer : E.peer; $("ewY2").checked = E.y2alt;
    $("ewY2Ctl").hidden = !($("ewPeer").checked && E.ms.includes("rate") && ewRt() === "y2");
    for (const g of EW_GRP) { const x = $("ewA_" + g[0]); x.checked = !np && E.avg.includes(g[0]); x.disabled = np; x.parentNode.classList.toggle("off", np); }   // program seçilmeyince program özetleri kapalı, EM medyanı açık
    setSeg("ewStat", E.stat); $("ewStatCtl").hidden = np || !E.avg.length;
    const lay1 = E.lay === "one";
    $("ewAdd").innerHTML = `<option value="">${L("+ Veri ekle", "+ Add data")}</option>` + PV_GROUPS.map((g) => { const o = g[3].filter((m) => !E.ms.includes(m) && !(EW_VF[m] && EW_VF[m].m !== m)); return o.length ? `<optgroup label="${esc(isEN() ? g[2] : g[1])}">${o.map((m) => `<option value="${m}">${esc(ewName(m))}${EW_FAM[m] ? ` · ${["M", "Q", "T", "A"].filter((f) => EW_FAM[m][f] && (f !== "M" || p.cur === "TRY")).map(ewFL).join(", ")}` : ""}</option>`).join("")}</optgroup>` : ""; }).join("");
    $("ewAdd").disabled = E.ms.length >= 8;
    $("ewPs").innerHTML = S.P.map((q, i) => (q === pm ? "" : `<label class="pv-prog"><input type="checkbox" value="${q.id}"${E.ps.includes(q.id) ? " checked" : ""}${E.t0 === "exit" && !q.end ? " disabled" : ""}><span class="swatch" style="background:${progCol(q, i)};width:12px;height:3px"></span>${esc(pLabel(q))}</label>`)).join("");
    // ── seriler ──
    const PS = np ? cs.map((c) => (c === p.cur ? pm : ewCp(c, E.cm))) : [pm, ...S.P.filter((q) => q !== pm && E.ps.includes(q.id) && !(E.t0 === "exit" && !q.end) && ewT0(q) <= mLast())];
    // kur sıklığı kendiliğinden: günlük veri varsa günlük, yoksa aylık
    const dayOk = (q) => { const P = pair(q.cur, k.f, "d"); return P.n > 0 && S.mOf[P.d[0]] <= q.m0 - E.pre; };
    k = Object.assign({}, k, { freq: (np ? PS.every(dayOk) : E.t0 === "m" ? dayOk(pm) : coverage(p, k).daily) ? "d" : "m" });
    $("ewMs").innerHTML = E.ms.map((m, i) => { const fs = EW_FAM[m] ? ewFreqs(m, pm, k) : [], cur = EW_FAM[m] && EW_VF[ewPick(m, pm, k)].f;
      return `<span class="ew-chip"><i style="background:${PCOL[i % PCOL.length]}"${lay1 ? "" : " hidden"}></i>${esc(ewName(m))}${fs.length > 1 ? `<span class="ew-fq" role="radiogroup" aria-label="${L("Sıklık", "Frequency")}: ${esc(ewName(m))}">${fs.map((f) => `<button type="button" role="radio" data-fq="${m}" data-f="${f}" aria-checked="${f === cur}">${ewFL(f)}</button>`).join("")}</span>` : ""}${m === "rate" ? `<span class="ew-fq" role="radiogroup" aria-label="${L("Faiz", "Rate")}">${Object.keys(RTS).map((f) => `<button type="button" role="radio" data-fq="rate" data-f="${f}"${f === "all" ? ` title="${L("Ortalamalar tek faiz seçildiğinde çizilir", "Averages are drawn for a single rate")}"` : ""} aria-checked="${f === ewRt()}">${L(...RTS[f])}</button>`).join("")}</span>` : ""}<button type="button" data-rm="${m}" aria-label="${L("Kaldır", "Remove")}: ${esc(ewName(m))}">×</button></span>`; }).join("");
    renderEwChart(k, pm, PS, E.ms);
    renderEwTable(k, pm, PS);
    if (!np) renderEwCmp(k, p);
  }

  /* Programların ortalaması, olay zamanında: her program kendi t = 0 ayına hizalanır (takvim ayına değil).
     Başarılı: krizsiz, düzenli çıkış; başarısız: krizle biten; tümü: biten bütün programlar. Süren program girmez.
     t = 0'dan pencere sonuna kadar verisi olmayan program o göstergeye girmez; çizgi, girenlerin hepsinin verisi olan ilk aydan başlar (üye değişince çizgi sıçramasın). Seviye göstergelerinin ortalaması yalnız değişim ve endeks görünümlerinde çizilir. */
  const EW_GRP = [["ok", "Başarılı programlar", "Successful programs", (q) => !!q.end && !q.crisis, "#1b9e4b"], ["bad", "Başarısız programlar", "Unsuccessful programs", (q) => !!q.end && !!q.crisis, "#ef8a00"], ["all", "Tüm programlar", "All programs", (q) => !!q.end, "#1c2733"]];
  const ewGName = (g) => L(g[1], g[2]);
  /* Sıklık: seçilen sıklıkta en az iki program varsa o, yoksa öbürleri. Seçim yoksa en çok programı kapsayan */
  function ewAvg(m, g, p, k) {
    const F = EW_FAM[m]; if (!F) return ewAvg1(m, g, p, k, m);
    const w = S.ew.fq[m], fs = (w && F[w] ? [w, ...(m === "resStd" ? [] : EW_FB[w])] : ewAuto(m)).filter((f) => F[f] && f !== "M"), R = fs.map((f) => ewAvg1(F[f], g, p, k, m)).map((a, q) => Object.assign(a, { f: fs[q] }));
    if (!R.length) return Object.assign(ewAvg1(F.A, g, p, k, m), { f: "A" });
    return w ? R.find((a) => a.n > 1) || R[0] : R.reduce((a, b) => (b.n > a.n ? b : a));
  }
  function ewAvg1(m, g, p, k, fam) {                      // m: seri, fam: gösterge
    const E = S.ew, dp = ewDp(fam), step = ewStep(m), I = [], X = [];
    for (let i = -Math.floor(E.pre / step); i <= Math.floor(E.post / step); i++) { I.push(i); X.push(i * step); }
    const z0 = X.indexOf(0), yOf = (q) => {              // q programının aynı olay aylarındaki değerleri; t = 0 ve sonrası eksikse null
      const t0 = ewT0(q), A = ewSer(m, q.cur, k), b = ewBase(A, t0), y = ewTf(A, dp, b, t0 - E.pre - 11, t0 + E.post + step), o = [];
      X.forEach((x) => { const v = y[ewI(A, t0, x)]; o.push(v == null || !isFinite(v) ? null : v); });
      return o.slice(z0).includes(null) ? null : o;
    };
    const mem = [], out = [];
    for (const q of S.P.filter(g[3])) {
      const y = I.length ? yOf(q) : null; if (y) mem.push([q, y]); else out.push(q);
    }
    if (mem.length < 2) return { n: mem.length, mem, out, x: X, y: null };
    const f = E.stat === "med" ? median : mean, i0 = Math.max(...mem.map((q) => q[1].lastIndexOf(null))) + 1;
    return { n: mem.length, mem, out, x: X.slice(i0), y: X.slice(i0).map((_, i) => f(mem.map((q) => q[1][i0 + i]))) };
  }

  function renderEwChart(k, p, PS, ms) {
    const E = S.ew, gd = $("ewChart"), traces = [], units = [], solo = PS.length === 1;
    const oneOk = E.lay === "one" && new Set(ms.map((m) => ewUnit(m, ewDp(m), k))).size <= 2, pan = !oneOk;
    S.ewData = [];
    const rows = [];                                     // panel başına gösterge
    // kutudaki satır adı: gösterge, çakışmıyorsa parantezsiz
    const cutP = (m) => ewName(m).replace(/ \([^)]*\)$/, ""), shortN = (m) => (RT[m] ? ewSubName(m) : ms.some((q) => q !== m && cutP(q) === cutP(m)) ? ewName(m) : cutP(m));
    const peer = p.np ? E.npPeer : E.peer, GR = pan && !p.np ? EW_GRP.filter((g) => E.avg.includes(g[0])) : [], AV = [];
    const lvRaw = (m) => ewDp(m) === "raw" && ewL(m) && m !== "cum";   // ülkeler arasında seviyesi karşılaştırılamayan gösterge: Değer görünümünde ortalama ve EM medyanı çizilmez
    ms.forEach((m) => {
      const dp = ewDp(m), unit = ewUnit(m, dp, k), before = traces.length, qi = rows.length;
      if (!units.includes(unit)) units.push(unit);
      const ax = pan ? (qi ? "y" + (qi + 1) : "y") : units.indexOf(unit) ? "y2" : "y";
      const subs = ewSubs(m), multi = subs.length > 1; let sb = subs[0];
      PS.forEach((q, qn) => {
        const t0 = ewT0(q), lo = t0 - E.pre - 11, hi = t0 + E.post + 11, put = (A, y, name, line, col = name) => {
          const x = [], yy = [], cd = [], lw = [];
          for (let j = Math.max(0, lo); j <= Math.min(hi, y.length - 1); j++) {
            const xx = ewX(A, j, t0); if (xx < -E.pre || xx > E.post || (A.step > 1 && y[j] == null)) continue;
            x.push(xx); yy.push(y[j]); cd.push(ewPer(A, j)); lw.push(m === "res" && !A.peer && y[j] != null ? impLow(q.cur, j) : null);
          }
          if (!yy.some((v) => v != null)) return false;
          traces.push({ type: "scatter", mode: A.step > 1 ? "lines+markers" : "lines", marker: { size: 5 }, name, x, y: yy, customdata: cd, yaxis: ax, xaxis: "x", line, connectgaps: false, showlegend: false,
            hoverinfo: "none", meta: { m: sb, rt: multi, name: col, step: A.step, alt: A.peer ? "" : y2Alt(sb, q.cur), lw: lw.some((z) => z) ? lw : null } });
          if (RT[sb]) { const t = traces[traces.length - 1], g = gapKeep(t.y); for (const f of ["x", "y", "customdata"]) t[f] = g.map((i) => t[f][i]); }
          S.ewData.push({ name: `${ewSubName(sb)} · ${multi ? col : name} (${unit})`, x, y: yy }); return true;
        };
        if (multi) {                                     // faizler birlikte: tek programda renk, birden çok programda çizgi türü seriyi gösterir
          for (sb of subs) {
            const A = ewSer(sb, q.cur, k), many = !solo && pan;
            put(A, ewTf(A, dp, ewBase(A, t0), lo, hi), many ? pLabel(q) : solo ? ewSubName(sb) : `${ewSubName(sb)} · ${pLabel(q)}`, { color: many ? (q.m0 != null && !q.np ? "#1c2733" : progCol(q, S.P.indexOf(q))) : RT[sb][2], width: q === p ? 2.1 : 1.5, dash: many ? RT[sb][3] : !qn ? "solid" : ["dash", "dot", "dashdot"][(qn - 1) % 3] }, pLabel(q));
          }
          return;
        }
        const A = ewSer(m === "rate" ? sb : ewPick(m, q, k), q.cur, k), b0 = ewBase(A, t0), col = pan ? (solo ? css("--accent") : q.m0 != null && !q.np ? "#1c2733" : progCol(q, S.P.indexOf(q))) : PCOL[S.ew.ms.indexOf(m) % PCOL.length];
        const y = ewTf(A, dp, b0, lo, hi);
        const nm1 = pan ? pLabel(q) : solo ? ewSubName(sb) : `${ewSubName(sb)} · ${pLabel(q)}`;
        put(A, y, nm1, { color: col, width: q === p || q.np ? 2.2 : 1.6, dash: pan || !qn ? "solid" : ["dash", "dot", "dashdot"][(qn - 1) % 3] }, pLabel(q));
        if (peer && pan && q === p && !lvRaw(m)) {
          let B = ewPeer(A.m, q.cur, k); if (EW_FAM[m] && ewBase(B, t0) < 0) B = ewPeer(EW_FAM[m].A, q.cur, k); let yb = ewTf(B, dp, ewBase(B, t0), lo, hi);
          put(B, yb, L("EM medyanı", "EM median"), { color: css("--muted"), width: 1.4, dash: "dot" });
        }
      });
      for (const g of multi || lvRaw(m) ? [] : GR) {
        const a = ewAvg(sb, g, p, k), name = ewGName(g); AV.push([sb, g, a]);
        if (!a.y) continue;
        traces.push({ type: "scatter", mode: (a.f ? a.f !== "M" : ewStep(m) > 1) ? "lines+markers" : "lines", marker: { size: 5 }, name, x: a.x, y: a.y, yaxis: ax, xaxis: "x", line: { color: g[4], width: 2, dash: "dash" }, showlegend: false,
          hoverinfo: "none", meta: { m: sb, lw: m === "res" && a.mem.some(([q]) => a.x.some((x) => impLow(q.cur, ewT0(q) + x))) ? a.x.map((x) => (a.mem.some(([q]) => impLow(q.cur, ewT0(q) + x)) ? 1 : null)) : null, name: g[0] === "all" ? L("Tümü", "All") : name.replace(/ (programlar|programs)$/, ""), step: a.f ? { M: 1, Q: 3, T: 3, A: 12 }[a.f] : ewStep(m) } });
        S.ewData.push({ name: `${ewSubName(sb)} · ${name} ${E.stat === "med" ? L("medyan", "median") : L("ortalama", "mean")} (${unit})`, x: a.x, y: a.y });
      }
      if (traces.length > before) rows.push(m);
    });
    const note = [];
    const lowP = ms.includes("res") ? traces.filter((t) => t.meta.lw) : [], gone = ms.filter((m) => !ewSubs(m).some((z) => traces.some((t) => t.meta.m === z)));
    if (gone.length) note.push(L(`Veri yok: ${gone.map(ewName).join(", ")}.`, `No data: ${gone.map(ewName).join(", ")}.`));
    if (lowP.length) note.push(LOWTXT());
    if (ms.includes("rate") && ewRt() === "all" && !solo && pan) note.push(L("Düz: gecelik · kesikli: politika · noktalı: 2 yıl · çizgi-nokta: 10 yıl.", "Solid: overnight · dashed: policy · dotted: 2Y · dash-dot: 10Y."));
    renderEwMem(AV);
    $("ewNote").textContent = note.join(" ");
    if (!traces.length) { gd.style.height = "260px"; if (gd.removeAllListeners) gd.removeAllListeners("plotly_afterplot"); ewDisps(gd, []); return msg(gd, E.ms.length ? L("Seçilen dönemde veri yok.", "No data for the selected period.") : L("Grafiğe veri ekleyin.", "Add data to the chart.")); }
    clearMsg(gd);
    const n = pan ? rows.length : 1, PH = n === 1 ? 380 : n === 2 ? 250 : 205, H = `${n * PH + (solo && pan ? 70 : 94)}px`;
    if (gd.style.height !== H) gd.style.height = H;
    // boş çıkan gösterge panel bırakmasın: eksen numaraları sırayla rows'a göre verildi (veri yoksa numara ilerlemez)
    const layout = baseLayout("");
    layout.hovermode = false; layout.showlegend = false; layout.dragmode = false;
    layout.margin = { l: 62, r: pan ? 18 : 62, t: 30, b: 58 };
    const hx = Array.from({ length: E.pre + E.post + 1 }, (_, i) => i - E.pre), tn = (x) => String(x).replace("-", "−"), T0 = ewT0(p), sp = E.pre + E.post, dt = sp > 240 ? (narrow() ? 60 : 48) : sp > 120 ? (narrow() ? 48 : 24) : sp > 60 ? 12 : E.pre + E.post > 30 ? 6 : 3;
    const hLab = (x) => ((solo || p.np) && S.mIso[T0 + x] ? `${ewLab(T0 + x)} · t = ${tn(x)}` : `t = ${tn(x)}`);
    layout.xaxis = { range: [-E.pre - 0.4, E.post + 0.4], fixedrange: true, showticklabels: false, ticks: "", showgrid: false, zeroline: false, linecolor: css("--ink-2"),
      anchor: pan && n > 1 ? "y" + n : "y" };
    const yBase = (t) => ({ fixedrange: true, showgrid: true, gridcolor: css("--grid"), griddash: "dot", zeroline: true, zerolinecolor: css("--rule"), zerolinewidth: 1, title: { text: t, font: { color: css("--muted"), size: 11.5 } } });
    const logOf = (ax, m) => { if ((m ? ewDp(m) : E.disp) === "chg") return false; const v = traces.filter((t) => t.yaxis === ax).flatMap((t) => t.y.filter((z) => z != null)); return v.every((z) => z > 0) && Math.max(...v) / Math.min(...v) > 20; };
    const LOGAX = { type: "log", tickvals: Array.from({ length: 36 }, (_, i) => [1, 2, 5][i % 3] * 10 ** (Math.floor(i / 3) - 3)), tickformat: "~r" };
    layout.annotations = []; layout.shapes = [];
    if (pan) {
      const gap = n > 1 ? 34 / (n * PH) : 0, h = (1 - gap * (n - 1)) / n;
      rows.forEach((m, i) => {
        const top = 1 - i * (h + gap), id = i ? "yaxis" + (i + 1) : "yaxis", ax = i ? "y" + (i + 1) : "y", lg = logOf(ax, m);
        layout[id] = Object.assign(yBase(ewUnit(m, ewDp(m), k) + (lg ? L(", log", ", log") : "")), { domain: [Math.max(0, top - h), top] }, lg ? LOGAX : {});
        layout.annotations.push({ xref: "paper", yref: "paper", x: 0, y: top, xanchor: "left", yanchor: "bottom", yshift: 3, xshift: E.lay === "pan" ? 7 : 0, showarrow: false, text: `<b>${esc(m === "rate" && ewRt() !== "all" ? ewSubName(ewRt()) : ewName(m))}</b>${m === "res" && lowP.length ? " †" : ""}${EW_FAM[m] ? ` · ${ewFL(EW_VF[ewPick(m, p, k)].f)}` : ""}`, font: { size: gd.clientWidth < 620 ? 12 : 13, color: css("--ink") } });
      });
    } else {
      units.slice(0, 2).forEach((u, i) => { const lg = logOf(i ? "y2" : "y"); layout[i ? "yaxis2" : "yaxis"] = Object.assign(yBase(u + (lg ? L(", log", ", log") : "")), i ? { overlaying: "y", side: "right", showgrid: false, zeroline: false } : {}, lg ? LOGAX : {}); });
      layout.margin.t = 14;
    }
    layout.annotations.push({ xref: "paper", yref: "paper", x: 0.5, y: 0, yanchor: "top", yshift: -26, showarrow: false, text: L("t = 0’a göre ay", "Months relative to t = 0") + (p.np ? ` (${ewLab(T0)})` : ""), font: { size: 12, color: css("--muted") } });
    for (const x of hx) if (x % dt === 0) {
      layout.annotations.push({ xref: "x", yref: "paper", x, y: 0, yanchor: "top", yshift: -4, showarrow: false, text: tn(x), font: { size: 12, color: css("--ink") } });
      for (let i = 0; i < (pan ? rows.length : 1); i++) layout.shapes.push({ type: "line", xref: "x", yref: `${i ? "y" + (i + 1) : "y"} domain`, x0: x, x1: x, y0: 0, y1: 1, line: { color: css("--grid"), width: 1, dash: "dot" }, layer: "below" });
    }
    layout.shapes.push({ type: "rect", xref: "x", yref: "paper", x0: -E.pre - 0.4, x1: 0, y0: 0, y1: 1, fillcolor: "rgba(107,118,130,0.07)", line: { width: 0 }, layer: "below" },
      { type: "line", xref: "x", yref: "paper", x0: 0, x1: 0, y0: 0, y1: 1, line: { color: css("--ink"), width: 1.6 } });
    // lejant: tek programda yalnız EM medyanı, birden çok programda programlar; tek grafikte göstergeler
    S.ewSub = `${p.np ? PS.map(pLabel).join(", ") : pLabel(p)} · t = 0: ${ewLab(T0)}`;
    const seen = new Set();
    if (!pan) axisNames(traces);
    const lgAll = !(pan && solo && !peer && !GR.length); for (const t of traces) if (!lgAll && !(solo && t.meta.rt)) continue; else if (!seen.has(t.name)) { seen.add(t.name); t.showlegend = true; t.legendgroup = t.name; } else t.legendgroup = t.name;
    layout.showlegend = seen.size > 0;
    layout.legend = { orientation: "h", x: 0, xref: "paper", yref: "container", y: 0, yanchor: "bottom", font: { size: 12 } };
    if (seen.size) {                                     // lejant satırı sayısı: adların yaklaşık genişliğiyle
      const W = Math.max(200, gd.clientWidth - layout.margin.l - layout.margin.r); let lr = 1, w = 0;
      for (const t of seen) { const z = t.length * 6.7 + 50; if (w && w + z > W) { lr++; w = 0; } w += z; }
      layout.margin.b = 62 + 26 * lr; gd.style.height = `${n * PH + 74 + 26 * lr}px`;
    }
    Plotly.react(gd, traces, layout, plotConfig()); { const place = () => ewDisps(gd, pan && E.lay === "pan" ? rows : []); gd.removeAllListeners("plotly_afterplot"); gd.on("plotly_afterplot", place); place(); } Plotly.Plots.resize(gd);
    S.ewTip = { traces, k, ms: ms.flatMap(ewSubs).filter((m) => traces.some((t) => t.meta.m === m)), shortN, hLab, pre: E.pre, post: E.post }; ewTipHide(); ewTipBind(gd);
  }
  /* Her grafiğin sol üstünde kendi gösterim seçimi */
  function ewDisps(gd, rows) {
    const sz = gd._fullLayout && gd._fullLayout._size, n = rows.length;
    $("ewDps").innerHTML = !sz ? "" : rows.map((m, i) => {
      const lev = ewL(m), O = [["raw", L("Değer", "Value")], ["chg", lev ? L("% değişim", "% change") : L("Değişim", "Change")]], top = gd._fullLayout[i ? "yaxis" + (i + 1) : "yaxis"].domain[1];
      if (lev && m !== "cum") O.push(["idx", "t₀ = 100"]);
      const d = ewDp(m), v = O.some((o) => o[0] === d) ? d : m === "cum" ? "raw" : "chg";
      return `<select data-m="${m}" style="top:${Math.round(sz.t + (1 - top) * sz.h - 21)}px" aria-label="${L("Gösterim", "Display")}: ${esc(ewName(m))}">${O.map((o) => `<option value="${o[0]}"${o[0] === v ? " selected" : ""}>${o[1]}</option>`).join("")}</select>`; }).join("");
  }
  /* Grafikte gezinirken açılan kutu: satırlar veriler, sütunlar programlar ve ortalamalar. Yıllık ve çeyreklik seride o ayı içeren son gözlem soluk yazılır */
  const ewTipHide = () => { $("ewTip").hidden = true; $("ewLine").hidden = true; };
  /* Kutu ve tabloda gösterge adının altına yazılan birim. disp: raw değer, chg t = 0'a göre değişim, idx endeks */
  const EW_UN = { inf: ["yıllık değişim, %", "% change, y/y"], crReal: ["yıllık değişim, %", "% change, y/y"], gdpG: ["yıllık değişim, %", "% change, y/y"], xVol: ["yıllık değişim, %", "% change, y/y"], mVol: ["yıllık değişim, %", "% change, y/y"],
    dolz: ["toplam mevduata oran, %", "% of total deposits"], dolzK: ["toplam mevduata oran, %", "% of total deposits"], real: ["yıllık, %", "% per year"], vol: ["yıllık, %", "% per year"], diff: ["yıllık, puan", "pp per year"], unR: ["işgücüne oran, %", "% of labour force"], lfpr: ["15+ nüfusa oran, %", "% of population 15+"], epr: ["15+ nüfusa oran, %", "% of population 15+"],
    resM2: ["geniş paraya oran, %", "% of broad money"], goldSh: ["toplam rezerve oran, %", "% of total reserves"], cum: ["endeks, t = 0’da 100", "index, t = 0 = 100"], xVolI: ["endeks, 2015 = 100", "index, 2015 = 100"], mVolI: ["endeks, 2015 = 100", "index, 2015 = 100"] };
  for (const m of ["resStd", "resBis", "resStdQ", "resDue"]) EW_UN[m] = ["kat, 1 = borca eşit", "ratio, 1 = equal to debt"];
  const ewUn = (m, disp, k) => {
    const lv = ewL(m);
    if (disp === "idx" && lv) return L("endeks, t = 0’da 100", "index, t = 0 = 100");
    if (disp !== "raw") return lv ? L("t = 0’a göre değişim, %", "% change from t = 0") : ["%", "pp"].includes(pvMeta(m)[3]) ? L("t = 0’a göre fark, puan", "change from t = 0, pp") : L("t = 0’a göre fark", "change from t = 0");
    if (RT[m]) return L("yıllık, %", "% per year");
    if (EW_UN[m]) return L(...EW_UN[m]);
    const u = pvUnit(m, "raw", k); return /^(Milyar|Milyon|Million)/.test(u) ? u : u.charAt(0).toLocaleLowerCase(isEN() ? "en" : "tr") + u.slice(1);
  };
  function ewTipHtml(x) {
    const T = S.ewTip, cols = [], ptU = (m) => ewDp(m) !== "raw" && !ewL(m) && ["%", "pp"].includes(pvMeta(m)[3]);   // puan farkı: birim satır adında
    for (const t of T.traces) { const c = cols.find((z) => z.name === t.meta.name); if (!c) cols.push({ name: t.meta.name, t }); else if (c.t.meta.rt && !t.meta.rt) c.t = t; }
    const f = (m, v) => { const u = pvMeta(m)[3], lv = ewL(m), sg = (z) => (v > 0 && /[1-9]/.test(z) ? "+" : "") + z;
      if (ewDp(m) === "raw") return ewFmt(v, u === "%" ? "%" : ""); if (ewDp(m) === "idx" && lv) return nf(v, 1); return sg(lv ? ewFmt(v, "%") : ptU(m) ? ewMinus(nf(v, 1)) : ewFmt(v, "")); };
    const row = (m) => { let any = false; const td = cols.map((c) => { const t = T.traces.find((q) => q.meta.m === m && q.meta.name === c.name); let i = -1; if (t) for (let q = 0; q < t.x.length && t.x[q] <= x; q++) if (t.y[q] != null) i = q;
        if (i < 0 || x - t.x[i] >= t.meta.step) return '<td class="dim">–</td>'; any = true; const per = t.customdata && t.meta.step > 1 ? `<small>${esc(t.customdata[i].split(" · ")[0])}</small>` : "";
        const lo = t.meta.lw && t.meta.lw[i], wt = lo && lo !== 1 && ewDp(m) === "raw" ? `<small>${L("DTÖ", "WTO")}: ${nf(t.y[i] * lo, 2)}</small>` : "";
        return `<td${t.x[i] !== x ? ' class="old"' : ""}>${f(m, t.y[i])}${lo ? "†" : ""}${per}${wt}${t.meta.alt ? `<small>${esc(t.meta.alt)}</small>` : ""}</td>`; }).join(""); return any ? `<tr><th>${esc(T.shortN(m))}<small>${esc(ewUn(m, ewDp(m), T.k))}</small></th>${td}</tr>` : ""; };
    return `<table><thead><tr><th>${esc(T.hLab(x))}</th>${cols.map((c) => `<th><i style="border-top:3px ${c.t.line.dash && c.t.line.dash !== "solid" ? "dashed" : "solid"} ${c.t.line.color}"></i>${esc(c.name)}</th>`).join("")}</tr></thead><tbody>${T.ms.map(row).join("")}</tbody></table>`;
  }
  function ewTipBind(gd) {
    if (gd.__ewTip) return; gd.__ewTip = true;
    const box = $("ewTip"), ln = $("ewLine"), move = (e) => {
      const T = S.ewTip, fl = gd._fullLayout; if (!T || !fl || !fl.xaxis || !gd.data || !gd.data.length) return;
      const R = gd.getBoundingClientRect(), px = e.clientX - R.left - fl._size.l, x = Math.round(fl.xaxis.p2d(px));
      if (px < -4 || px > fl._size.w + 4 || x < -T.pre || x > T.post || e.clientY - R.top > fl._size.t + fl._size.h + 20) return ewTipHide();
      box.innerHTML = ewTipHtml(x); box.hidden = false; ln.hidden = false;
      const P = box.offsetParent.getBoundingClientRect(), X = R.left - P.left + fl._size.l + fl.xaxis.d2p(x), w = box.offsetWidth, h = box.offsetHeight;
      Object.assign(ln.style, { left: `${X}px`, top: `${R.top - P.top + fl._size.t}px`, height: `${fl._size.h}px` });
      const left = X + 14 + w <= P.width ? X + 14 : X - 14 - w >= 0 ? X - 14 - w : Math.max(0, (P.width - w) / 2);     // sağa, sığmazsa sola, o da olmazsa ortaya
      const over = left <= X && left + w >= X, y = e.clientY + (over ? -h - 18 : -h / 2), top = Math.max(56, Math.min(window.innerHeight - h - 8, y));
      Object.assign(box.style, { left: `${left}px`, top: `${top - P.top}px` });
    };
    gd.addEventListener("pointermove", move); gd.addEventListener("pointerdown", move); gd.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") ewTipHide(); });
    window.addEventListener("scroll", ewTipHide, { passive: true });
  }

  /* Ortalamalara hangi programlar giriyor (açılır liste) */
  function renderEwMem(AV) {
    const box = $("ewMem"), GR = EW_GRP.filter((g) => AV.some((a) => a[1] === g)); box.hidden = !GR.length;
    if (!GR.length) return;
    const nmz = (a) => a.map((q) => esc(pLabel(q))).join(", ");
    let h = GR.filter((g) => g[0] !== "all" || GR.length === 1).map((g) => `<p><b>${ewGName(g)}:</b> ${nmz(S.P.filter(g[3]))}.</p>`).join("") + `<p>${L("Başarılı: krizsiz çıkış. Başarısız: krizle çıkış. Süren programlar dâhil değildir.", "Successful: exit without a crisis. Unsuccessful: exit in a crisis. Ongoing programs are excluded.")}</p>`;
    const mm = [...new Set(AV.map((a) => a[0]))], line = (m) => { const A = AV.filter((a) => a[0] === m), o = S.P.filter((q) => A.some((a) => a[2].out.includes(q))); return o.length ? `<li>${esc(ewSubName(m))}: ${nmz(o)}</li>` : ""; };
    const miss = mm.map(line).join("");
    if (miss) h += `<p>${L("Verisi eksik olduğu için dâhil edilmeyenler:", "Excluded because of incomplete data:")}</p><ul>${miss}</ul>`;
    $("ewMemB").innerHTML = h;
  }
  /* Önce / sonra: t = 0 ile pencere uçları arasındaki değişim; sonraki değişimin aynı uzunluktaki bütün geçmiş pencereler içindeki yeri */
  function ewRow(A, t0, E) {
    const N = A.v.length, at = (j) => (j >= 0 && j < N && A.v[j] != null ? j : -1), b = ewBase(A, t0), a = at(ewI(A, t0, -E.pre)), top = ewI(A, t0, Math.floor(E.post / A.step) * A.step);
    let e = Math.min(top, N - 1), cutT = null; while (e > b && A.v[e] == null) e--;
    if (b < 0 || e <= b) e = -1; else if (e < top) cutT = ewX(A, e, t0);
    const pre = ewChg(A, a, b), post = ewChg(A, b, e), h = e - b, hist = [];
    if (post != null) for (let j = 0; j + h < N; j++) if (A.v[j] != null && A.v[j + h] != null) { const c = ewChg(A, j, j + h); if (c != null) hist.push(c); }
    const avg = (x0, x1) => { const s = []; for (let j = 0; j < N; j++) { if (A.v[j] == null) continue; const x = ewX(A, j, t0); if (x >= x0 && x <= x1) s.push(A.v[j]); } return s.length ? mean(s) : null; };
    return { a, b, e, cutT, pre, post, n: hist.length, pc: hist.length >= Math.max(20, 60 / A.step) ? (100 * hist.filter((x) => x < post).length) / hist.length : null,
      m0: A.L ? null : avg(-E.pre, -1), m1: A.L ? null : avg(0, E.post) };
  }
  const ewMinus = (t) => t.replace(/-/g, "−");
  const ewFmt = (v, u) => ewMinus(v == null || !isFinite(v) ? "–" : u === "%" ? pct(v / 100, Math.abs(v) >= 100 ? 0 : 1) : `${nf(Math.abs(v) < 0.005 ? 0 : v, Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 || u === L("puan", "pp") ? 1 : 2)}${u ? " " + u : ""}`);
  function renderEwTable(k, p, PS) {
    const E = S.ew, pp = L("puan", "pp");
    let low = false, h = `<thead><tr><th class="l">${L("Veri", "Data")}</th>${PS.length > 1 ? `<th class="l">${p.np ? L("Ülke", "Country") : L("Program", "Program")}</th>` : ""}<th>t = −${E.pre}</th><th>t = 0</th><th>t = +${E.post}</th>` +
      `<th>${L("t = 0 öncesi değişim", "Change before t = 0")}</th><th>${L("t = 0 sonrası değişim", "Change after t = 0")}</th><th>${L("Sonraki değişimin tarihsel yüzdeliği", "Historical percentile of the later change")}</th><th>${L("Ortalama: önce → sonra", "Mean: before → after")}</th></tr></thead><tbody>`;
    for (const m of E.ms.flatMap(ewSubs)) PS.forEach((q, i) => {
      const A = ewSer(RT[m] ? m : ewPick(m, q, k), q.cur, k), t0 = ewT0(q), r = ewRow(A, t0, E), u = A.L ? "%" : ["%", "pp"].includes(pvMeta(m)[3]) ? pp : "";
      const lv = (j) => { if (j < 0) return '<td class="dim">–</td>'; const v = m === "cum" ? (r.b < 0 || A.seg[j] !== A.seg[r.b] ? null : 100 * A.v[j] / A.v[r.b]) : A.v[j]; return v == null ? '<td class="dim">–</td>' : `<td>${ewFmt(v, pvMeta(m)[3] === "%" ? "%" : "")}${m === "res" && impLow(q.cur, j) ? (low = true, "†") : ""}<br><small class="dim">${ewPer(A, j)}</small></td>`; };
      h += `<tr${q === p && PS.length > 1 ? ' class="sel"' : ""}><td class="l">${i ? "" : `<b>${esc(ewSubName(m))}</b>${PS.length === 1 && y2Alt(m, q.cur) ? `<br><small class="dim">${esc(y2Alt(m, q.cur))}</small>` : ""}${/GSYH|GDP|milyar|USD bn|milyon|million|\((ay|months)\)|= 100|\(%\)/.test(ewSubName(m)) ? "" : `<br><small class="dim">${esc(ewUn(m, "raw", k))}</small>`}`}</td>${PS.length > 1 ? `<td class="l">${esc(pLabel(q))}${y2Alt(m, q.cur) ? `<br><small class="dim">${esc(y2Alt(m, q.cur))}</small>` : ""}</td>` : ""}${lv(r.a)}${lv(r.b)}${lv(r.e)}` +
        `<td>${ewFmt(r.pre, u)}</td><td><b>${ewFmt(r.post, u)}</b>${r.cutT != null && r.post != null ? `<br><small class="dim">t = ${r.cutT}</small>` : ""}</td><td>${r.pc == null ? "–" : `${nf(r.pc, 0)}<br><small class="dim">n = ${nf(r.n)}</small>`}</td>` +
        `<td>${A.L ? "–" : `${ewFmt(r.m0, pvMeta(m)[3] === "%" ? "%" : "")} → ${ewFmt(r.m1, pvMeta(m)[3] === "%" ? "%" : "")}`}</td></tr>`;
    });
    $("ewTable").innerHTML = h + "</tbody>";
    $("ewTableNote").textContent = L("Değişim endeks ve tutarlarda yüzde, oranlarda puandır. Yüzdelik, aynı ülkede aynı uzunluktaki dönemlerden değişimi daha düşük olanların payıdır.",
      "Changes are in percent for indices and amounts and in points for rates. The percentile is the share of periods of the same length in that country with a lower change.") + (low ? " " + LOWTXT() : "");
  }

  /* ── İki programın aynı uzunluktaki dönem üzerinden karşılaştırması ──
     Pencere: programın ilk N ayı (ms … ms + N − 1). Seviye değişimleri ilk aydan son aya; yıllık veride yılın en az yarısı pencerede olmalı. */
  function ewCmpData(p, N, k) {
    const c = p.cur, ms = ewMs(p), hi = ms + N - 1, mo = (n) => (n === N ? "" : `${n} ${L("ay", "months")}`);   // tam dönemse etiket yok
    const ser = (m) => ewSer(m, c, k).v, lab = (step, m) => ewPer({ step }, m);
    const win = (m) => { const v = ser(m), o = []; for (let j = ms; j <= Math.min(hi, v.length - 1); j++) if (v[j] != null) o.push([j, v[j]]); return o; };
    const cell = (v, s) => ({ v: v == null || !isFinite(v) ? null : v, s: v == null ? "" : s });
    const none = cell(null);
    // yıllık seri ortalaması; yıl etiketi eksik yılı gizlemez
    // yıl: en az altı ayı pencerede; ortalama için yılların en az yarısı dolu olmalı
    const Yr = []; for (let y = Math.floor(ms / 12); y * 12 <= hi; y++) if (Math.min(hi, y * 12 + 11) - Math.max(ms, y * 12) >= 5) Yr.push(1957 + y);
    const yrs = (f) => Yr.map((y) => [y, f(String(y))]).filter((q) => q[1] != null), yN = Yr.length;
    const yAvg = (f) => { const o = yrs(f); if (!o.length || o.length < yN / 2) return none; const a = o[0][0], z = o[o.length - 1][0]; return cell(mean(o.map((q) => q[1])), a === z ? `${a}` : z - a + 1 === o.length ? `${a}–${z}` : o.map((q) => q[0]).join(", ")); };
    const yLast = (f) => { const o = yrs(f); return o.length ? cell(o[o.length - 1][1], `${o[o.length - 1][0]}`) : none; };
    const an = (key) => (y) => { const v = ANN(c, key)[y]; return v == null ? null : v; };
    const cons = (y) => { const h = ANN(c, "cCons")[y], g = ANN(c, "cGov")[y], t = ANN(c, "cTot")[y]; return h != null && g != null ? h + g : t == null ? null : t; };
    const med = (m) => { const o = win(m); return o.length ? cell(median(o.map((q) => q[1])), mo(o.length)) : none; };
    // çeyrek: tümü pencerede
    const qIn = (j) => j - 2 >= ms && S.mStart[j - 2] >= dnum(p.start);
    const avgQ = (m) => { const o = win(m).filter((q) => qIn(q[0])); let n = 0; for (let j = ms; j <= hi; j++) if ((j + 1) % 3 === 0 && qIn(j)) n++; return o.length && o.length >= n / 2 ? cell(mean(o.map((q) => q[1])), o.length === n ? "" : `${o.length} ${L("çeyrek", "quarters")}`) : none; };
    const last = (m, back = 3) => { const o = win(m), z = o[o.length - 1]; return z && z[0] > hi - back ? Object.assign(cell(z[1], lab(ewStep(m), z[0])), { low: m === "res" && impLow(c, z[0]) != null }) : none; };
    const first = (m) => { const z = win(m)[0]; return z && z[0] < ms + 3 ? cell(z[1], lab(ewStep(m), z[0])) : none; };
    const fxm = [], M = pair(c, k.f, "m"); for (let i = 0; i < M.n; i++) fxm[S.mOf[M.d[i]]] = M.s[i];        // ay sonu kuru: günlük verisi olmayan programlarda da var
    const chg = (m, n) => { const v = m === "fx" ? fxm : ser(m), a = v[ms], b = v[ms + n - 1]; return a > 0 && b != null ? cell((b / a - 1) * 100, mo(n)) : none; };
    // carry: ay sonunda yenilenen bir aylık işlemler (Programlar sekmesiyle aynı endeks)
    const ci = cumIndex(p, k), late = !ci.length || ci[0].d > dnum(p.start) + 5, R = ci.filter((q) => q.r != null && S.mOf[q.d] <= hi), r = R.map((q) => q.r), rn = r.length;
    const risk = (v) => (rn >= 12 ? cell(v, mo(rn)) : none);
    let sd = null, sk = null, mdd = null, wi = 0;
    if (rn >= 12) {
      const u = mean(r), m2 = mean(r.map((x) => (x - u) ** 2)), m3 = mean(r.map((x) => (x - u) ** 3)); sd = ewSd(r); sk = m2 > 0 ? m3 / m2 ** 1.5 : null;
      let x = 1, pk = 1; mdd = 0; r.forEach((v, i) => { x *= 1 + v; pk = Math.max(pk, x); mdd = Math.min(mdd, x / pk - 1); if (v < r[wi]) wi = i; });
    }
    const fr = coverage(p, k).daily ? "d" : "m", C = cvrM(Object.assign({}, k, { c, freq: fr, win: fr === "m" ? 365 : 91 })).filter((q) => q.day >= dnum(p.start) && q.m <= hi);
    const cm = (f) => { const v = C.map(f).filter((x) => x != null); return v.length ? cell(median(v), mo(v.length)) : none; };
    const e1 = empOf(c), em = [], e3 = []; for (let m = ms; m <= Math.min(hi, S.R.n - 1); m++) { if (e1.emp[m] != null) em.push(e1.emp[m]); if (e1.emp3[m] != null && m >= ms + 2) e3.push([m, e1.emp3[m]]); }
    const ex = e3.reduce((a, q) => (!a || q[1] > a[1] ? q : a), null);
    // cari denge: penceredeki en yeni gözlem (son 4 çeyrek ya da yıl); değişim, programdan önceki takvim yılına göre
    const z = [["ca12", win("ca12")], ["ca", win("ca")]].map(([m, o]) => (o.length ? [m, ...o[o.length - 1]] : null)).filter(Boolean).sort((a, b) => b[1] - a[1])[0];
    const ca = z ? cell(z[2], lab(ewStep(z[0]), z[1])) : none, y0 = String(+p.start.slice(0, 4) - 1), c0 = ((MAC(c) || {}).ca || {})[y0];
    const bk = win("bankExt"), bk0 = bk[0], bk1 = bk[bk.length - 1];
    const ib = p.end ? lastAtOrBefore(M, dnum(p.end) - 1) : -1, shock = p.end && ib >= 0 && ib + 3 < M.n ? cell((M.s[ib + 3] / M.s[ib] - 1) * 100, `${fmonth(M.iso[ib])} → ${fmonth(M.iso[ib + 3])}`) : { v: null, s: p.end ? "" : L("sürüyor", "ongoing") };
    return {
      cum: (n) => { const q = late ? null : ci.find((x) => x.m === n); return late && ci.length ? { v: null, s: L(`veri ${fmonth(iso(ci[0].d))} ayında başlıyor`, `data start in ${fmonth(iso(ci[0].d))}`) } : cell(q ? (q.x - 1) * 100 : null, mo(n)); },
      reer: (n) => chg("reer", n), res: (n) => chg("resbn", n), fx: (n) => chg("fx", n),
      ret: risk(rn ? mean(r) * 1200 : null), sd: risk(sd == null ? null : sd * Math.sqrt(12) * 100), sharpe: risk(sd > 1e-9 ? mean(r) / sd * Math.sqrt(12) : null), mdd: risk(mdd == null ? null : mdd * 100),
      worst: rn >= 12 ? cell(r[wi] * 100, fmonth(iso(R[wi].d))) : none, skew: risk(sk), shock,
      diff: cm((q) => q.carry), vol: cm((q) => (q.vol == null ? null : q.vol * 100)), cvr: cm((q) => q.y),
      inf0: first("inf"), inf1: last("inf"), real: med("real"),
      gdp: yAvg(an("gdpG")), cons: yAvg(cons), cr: avgQ("crReal"), ca, dca: ca.v != null && c0 != null ? cell(ca.v - c0, `${y0}: ${ewFmt(c0, "%")}`) : none,
      un: yAvg(an("unR")), lfp: yAvg(an("lfpr")), epr: yAvg(an("epr")), dun: (() => { const z = yLast(an("unR")), a = ANN(c, "unR")[y0]; return z.v != null && a != null ? cell(z.v - a, `${y0} → ${z.s}`) : none; })(),
      emN: yAvg((y) => { const s = ANN(c, "empN"), b = (((S.MAC.labBrk || {})[c]) || {}).empN; return s[y] != null && s[y - 1] != null && b !== y ? (s[y] / s[y - 1] - 1) * 100 : null; }),
      flow: yAvg((y) => { const a = ANN(c, "pf")[y], b = ANN(c, "oi")[y]; return a == null || b == null ? null : a + b; }),
      emp: em.length ? cell(mean(em), mo(em.length)) : none, empX: ex ? cell(ex[1], ewLab(ex[0])) : none, imp: last("res"), std: yLast(an("resStd")),
      bank: bk.length > 1 && bk0[0] < ms + 3 && bk0[1] > 0 ? cell((bk1[1] / bk0[1] - 1) * 100, `${lab(3, bk0[0])} → ${lab(3, bk1[0])}`) : none,
      pb: yAvg(an("pb")), intr: yAvg(an("intr")), debt: yLast(an("gdebt")),
    };
  }
  function renderEwCmp(k, p) {
    const E = S.ew, len = (q) => (ewMe(q) == null ? mLast() + 1 : ewMe(q)) - ewMs(q);
    let b = progById(E.cb); if (!b || b === p) b = progById(p.id === "BRL-1994" ? "TRY-2023" : "BRL-1994") || S.P.find((q) => q !== p);
    $("ewCb").innerHTML = S.P.filter((q) => q !== p).map((q) => `<option value="${q.id}"${q === b ? " selected" : ""}>${esc(pLabel(q))}</option>`).join("");
    const mx = Math.min(len(p), len(b)), N = E.cn ? Math.min(E.cn, mx) : mx;
    $("ewCn").innerHTML = `<option value="0">${L(`Ortak süre (${mx} ay)`, `Common period (${mx} months)`)}</option>` + [12, 24, 36, 60].filter((n) => n < mx).map((n) => `<option value="${n}"${n === E.cn ? " selected" : ""}>${n} ${L("ay", "months")}</option>`).join("");
    const A = ewCmpData(p, N, k), B = ewCmpData(b, N, k), pp = L("puan", "pp"), D = [];
    const sm = (s) => (s ? `<br><small class="dim">${esc(s)}</small>` : "");
    const G = (t) => { D.push([t]); return `<tr class="ew-g"><th class="l" colspan="4" scope="colgroup">${t}</th></tr>`; };
    const row = (name, a, c, u = "", du = u === "%" ? pp : u) => { D.push([name, a.v, c.v, u]); return `<tr><td class="l"><b>${name}</b></td><td>${ewFmt(a.v, u)}${a.low ? "†" : ""}${sm(a.s)}</td><td>${ewFmt(c.v, u)}${c.low ? "†" : ""}${sm(c.s)}</td><td><b>${a.v == null || c.v == null ? "–" : (a.v - c.v > 0 ? "+" : "") + ewFmt(Math.abs(a.v - c.v) < (du === pp ? 0.05 : 0.005) ? 0 : a.v - c.v, du)}</b></td></tr>`; };
    const R = (name, f, u) => row(name, A[f], B[f], u);
    const at = (name, f) => { let n = N; while (n > Math.max(2, N - 3) && (A[f](n).v == null || B[f](n).v == null)) n--; if (A[f](n).v == null || B[f](n).v == null) n = N; return row(name, A[f](n), B[f](n), "%"); };   // ikisinde de verisi olan son ortak ay
    const mon = L("ay", "months");
    $("ewCmp").innerHTML = `<thead><tr><th class="l">${L("Gösterge", "Metric")}</th><th>${esc(pLabel(p))}</th><th>${esc(pLabel(b))}</th><th>${L("Fark", "Difference")}</th></tr></thead><tbody>` +
      G(L("Carry getirisi ve risk", "Carry return and risk")) + at(L("Kümülatif carry", "Cumulative carry"), "cum") + R(L("Ortalama getiri (yıllık)", "Mean return (annualised)"), "ret", "%") + R(L("Getiri volatilitesi (yıllık)", "Return volatility (annualised)"), "sd", "%") +
      R(L("Sharpe oranı", "Sharpe ratio"), "sharpe") + R(L("En büyük düşüş", "Maximum drawdown"), "mdd", "%") + R(L("En kötü ay", "Worst month"), "worst", "%") + R(L("Aylık getirilerin çarpıklığı", "Skewness of monthly returns"), "skew") + R(L("Çıkışta kur değişimi (3 ay)", "FX change at exit (3 months)"), "shock", "%") +
      G(L("Faiz, kur ve enflasyon", "Rates, FX and inflation")) + R(L("Medyan faiz farkı", "Median interest rate differential"), "diff", "%") + R(L("Medyan kur volatilitesi", "Median FX volatility"), "vol", "%") + R(L("Medyan CVR", "Median CVR"), "cvr") +
      R(L("Enflasyon, ilk ay", "Inflation, first month"), "inf0", "%") + R(L("Enflasyon, son ay", "Inflation, last month"), "inf1", "%") + R(L("Medyan reel faiz", "Median real rate"), "real", "%") + at(L("Kur değişimi (+ = değer kaybı)", "FX change (+ = depreciation)"), "fx") + at(L("Reel değerlenme", "Real appreciation"), "reer") +
      G(L("Büyüme ve dış denge", "Growth and external balance")) + R(L("Ortalama GSYH büyümesi", "Mean GDP growth"), "gdp", "%") + R(L("Tüketimin büyümeye katkısı (ortalama)", "Consumption contribution to growth (mean)"), "cons", "%") + R(L("Ortalama reel kredi büyümesi", "Mean real credit growth"), "cr", "%") +
      R(L("Cari denge / GSYH", "Current account / GDP"), "ca", "%") + row(L("Cari dengede değişim (program öncesi yıla göre)", "Change in current account (from the year before the program)"), A.dca, B.dca, pp) + R(L("Portföy ve diğer yatırım girişi / GSYH (ortalama)", "Portfolio and other investment inflows / GDP (mean)"), "flow", "%") +
      G(L("İşgücü piyasası", "Labour market")) + R(L("Ortalama işsizlik oranı", "Mean unemployment rate"), "un", "%") + row(L("İşsizlik oranında değişim (program öncesi yıla göre)", "Change in unemployment rate (from the year before the program)"), A.dun, B.dun, pp) +
      R(L("Ortalama işgücüne katılma oranı", "Mean participation rate"), "lfp", "%") + R(L("Ortalama istihdam oranı", "Mean employment rate"), "epr", "%") + R(L("Ortalama istihdam artışı (yıllık)", "Mean employment growth (annual)"), "emN", "%") +
      G(L("Rezerv ve dış kırılganlık", "Reserves and external vulnerability")) + R(L("Ortalama EMP", "Mean EMP"), "emp") + R(L("En yüksek EMP (3 aylık ortalama)", "Highest EMP (3-month average)"), "empX") + at(L("Rezerv değişimi", "Change in reserves"), "res") + R(L("İthalat karşılama süresi", "Import cover"), "imp", mon) +
      R(L("Rezerv / kısa vadeli dış borç", "Reserves / short-term external debt"), "std", L("kat", "×")) + R(L("Yabancı bankaların yurt içi bankalardan alacakları, değişim (USD)", "Change in foreign bank claims on domestic banks (USD)"), "bank", "%") +
      G(L("Kamu maliyesi", "Public finances")) + R(L("Faiz dışı denge / GSYH (ortalama)", "Primary balance / GDP (mean)"), "pb", "%") + R(L("Faiz gideri / GSYH (ortalama)", "Interest expense / GDP (mean)"), "intr", "%") + R(L("Kamu brüt borcu / GSYH", "Gross public debt / GDP"), "debt", "%") + "</tbody>";
    S.ewCmp = { D, a: p.id, b: b.id, N };
    $("ewCmpNote").textContent = L(`İki programın ilk ${N} ayı karşılaştırılır. Çıkış ayı yalnızca “Çıkışta kur değişimi” satırına dâhildir. Yıllık göstergelerde en az altı ayı bu döneme giren yıllar kullanılır.`,
      `The table covers the first ${N} months of both programs. The exit month is included only in “FX change at exit”. Annual indicators use years with at least six months in this period.`) + (A.imp.low || B.imp.low ? " " + LOWTXT() : "");
  }
  function dlEwCmp() {
    const C = S.ewCmp; if (!C) return;
    download(`program_karsilastirma_${C.a}_${C.b}_${C.N}.csv`, [L("Gösterge", "Metric"), C.a, C.b, L("Birim", "Unit")], C.D.map((d) => [d[0].replace(/[;,]/g, " "), ...(d.length > 1 ? [fcsv(d[1], 4), fcsv(d[2], 4), d[3]] : ["", "", ""])]));
  }
  function dlOlay() {
    const D = S.ewData || []; if (!D.length) return;
    const xs = [...new Set(D.flatMap((d) => d.x))].sort((a, b) => a - b), mp = D.map((d) => new Map(d.x.map((x, i) => [x, d.y[i]])));
    const k = cfg(); download(`karsilastirma_${ewNp(k) ? `${ewCs(k).join("-")}_${S.mIso[S.ew.cm].slice(0, 7)}` : ewProg(k).id}.csv`, [L("t (ay)", "t (months)"), ...D.map((d) => d.name.replace(/[;,]/g, " "))], xs.map((x) => [x, ...mp.map((m) => fcsv(m.get(x), 4))]));
  }
  function bindOlay() {
    let rw = window.innerWidth, rt = 0;                  // telefon döndürülünce lejant ve başlık payı yeniden hesaplansın
    window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => { if (Math.abs(window.innerWidth - rw) < 40) return; rw = window.innerWidth; if (S.tab === "olay") renderOlay(cfg()); }, 250); });
    const E = S.ew, go = () => { ewSave(); renderOlay(cfg()); }, setM = (m) => { if (ewNp(cfg())) E.cm = m; else { E.t0 = "m"; E.m = m; } go(); };
    const seg = (id, f) => $(id).addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b || b.disabled) return; f(b.dataset.v); go(); });
    const sel = (id, f) => $(id).addEventListener("change", (e) => { f(e.target.value); go(); });
    $("ewProg").addEventListener("change", (e) => {
      if (!e.target.value) { const k = cfg(); E.cm = E.t0 === "m" ? E.m : ewT0(ewProg(k)); if (!E.cs.length) E.cs = [ewProg(k).cur]; E.np = true; return go(); }
      E.np = false; if (E.t0 === "m") E.t0 = "start"; E.ps = E.ps.filter((x) => x !== e.target.value); ewSave(); selectProgram(e.target.value);
    });
    $("ewCs").addEventListener("change", (e) => { const cs = [...$("ewCs").querySelectorAll("input:checked")].map((x) => x.value); if (!cs.length) { e.target.checked = true; return; } E.np = true; E.cs = cs; go(); });
    $("ewFund").addEventListener("change", (e) => { $("fund").value = e.target.value; renderAll(); });
    seg("ewT0", (v) => { E.t0 = v; });
    const pick = () => setM((+$("ewYr").value - 1957) * 12 + +$("ewMo").value - 1), cur = () => { const k = cfg(), p = ewProg(k); return ewNp(k) ? E.cm : E.t0 === "m" ? E.m : ewT0(p); };
    $("ewYr").addEventListener("change", pick); $("ewMo").addEventListener("change", pick);
    $("ewPrev").addEventListener("click", () => setM(cur() - 1)); $("ewNext").addEventListener("click", () => setM(cur() + 1));
    for (const id of ["pre", "post"]) sel("ew_" + id, (v) => { E[id] = +v; });
    sel("ewDisp", (v) => { E.disp = v; E.dm = {}; });
    $("ewDps").addEventListener("change", (e) => { const m = e.target.dataset.m; if (e.target.value === E.disp) delete E.dm[m]; else E.dm[m] = e.target.value; go(); }); seg("ewLay", (v) => { E.lay = v; });
    $("ewPeer").addEventListener("change", (e) => { E[ewNp(cfg()) ? "npPeer" : "peer"] = e.target.checked; go(); });
    $("ewY2").addEventListener("change", (e) => { E.y2alt = e.target.checked; go(); });
    for (const g of EW_GRP) $("ewA_" + g[0]).addEventListener("change", (e) => { E.avg = e.target.checked ? [...E.avg, g[0]] : E.avg.filter((x) => x !== g[0]); go(); });
    seg("ewStat", (v) => { E.stat = v; });
    sel("ewAdd", (v) => { if (v && !E.ms.includes(v)) E.ms.push(v); });
    $("ewMs").addEventListener("click", (e) => { const b = e.target.closest("button[data-rm]"); if (b) { E.ms = E.ms.filter((m) => m !== b.dataset.rm); go(); } const f = e.target.closest("button[data-fq]"); if (f) { E.fq[f.dataset.fq] = f.dataset.f; go(); } });
    $("ewClr").addEventListener("click", () => { E.ms = []; go(); });
    $("ewPs").addEventListener("change", (e) => { const v = e.target.value; E.ps = e.target.checked ? [...E.ps, v] : E.ps.filter((x) => x !== v); go(); });
    $("ewPsNone").addEventListener("click", () => { E.ps = []; go(); });
    $("ewReset").addEventListener("click", () => { Object.assign(E, JSON.parse(JSON.stringify(EW_DEF))); go(); });
    sel("ewCb", (v) => { E.cb = v; }); sel("ewCn", (v) => { E.cn = +v; });
    $("dlOlay").addEventListener("click", dlOlay); $("dlEwCmp").addEventListener("click", dlEwCmp);
  }

  // ── Programlar sekmesi ────────────────────────────────────────────────
  /* Kümülatif carry endeksi: her ay sonunda yenilenen 1 aylık işlem, ay sonu kurları (fx_m) */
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
    const exitThin = !!p.end && exit.crossN > 0 && exit.cross.length < 0.5 * exit.crossN;   // çıkış işlemlerinin yarısından azı hesaplanabiliyor
    const quality = cov.rate < 0.8 || fxk.k === "avg" || missShare > 0.25 || exitThin ? "weak" : cov.rate >= 0.999 && cov.proxy <= 0.1 && freq === "d" && fxk.k === "d" && missShare <= 0.05 ? "good" : "fair";
    return { exit, missShare, carryMed, fxk, quality, cov, freq, carry, cv, pegShare, vl, prem, premN, compEnd, compEndDay, compMed, cdiEnd, cdiShare: cdiN ? cdiHiN / cdiN : null, cdiCov: cdiN, cdiLong, reerProg, reerEnd12, reerFrom, reerTo, n: rows.length, cumFrom: ci.length ? ci[0].d : null, pos: rs.length ? rows.filter((q) => q.r > 0).length / rows.length : null,
      med: median(rs), var95: rs.length >= 20 ? rs[kq - 1] : null, cum: last && last.m > 0 ? last.x - 1 : null, cumMonths: last ? last.m : 0,
      shock, late: late.length ? mean(late.map((q) => q.r)) : null };
  }
  function renderPrograms(k) {
    $("progTitle").textContent = L(`Program getirileri · ${k.bps ? `${k.f} + ${k.bps} bps` : k.f} fonlama · ${nf(k.n)} gün`,
      `Program returns · ${k.bps ? `${k.f} + ${k.bps} bps` : k.f} funding · ${nf(k.n)}-day trades`);
    S.progOpen = S.progOpen || new Set();
    const qTxt = { good: L("iyi", "good"), fair: L("orta", "fair"), weak: L("zayıf", "weak") };
    let h = `<thead><tr><th class="l">${L("Program", "Program")}</th><th class="l">${L("Veri kalitesi", "Data quality")}</th>` +
      `<th>${L("Medyan faiz farkı", "Median interest rate differential")}</th><th>${L("Medyan getiri (vadesi çıkıştan sonra dolanlar)", "Median return on trades maturing after exit")}</th><th></th></tr></thead><tbody>`;
    for (const p of S.P) {
      const st = progStats(p, k), t = p[isEN() ? "en" : "tr"], open = S.progOpen.has(p.id), X = st.exit;
      const exitCell = !p.end ? `<span class="dim">${L("sürüyor", "ongoing")}</span>`
        : `${X.cross.length ? `<b class="${cls(median(X.cross))}">${pct(median(X.cross), 1)}</b>` : "–"}<br><small class="${X.cross.length < 0.5 * X.crossN ? "warn" : "dim"}" title="${L("Getirisi hesaplanan işlem sayısı / çıkıştan sonra vadesi dolan işlem sayısı", "Trades with a calculated return / trades maturing after exit")}">${nf(X.cross.length)}/${nf(X.crossN)} ${L("hesaplandı", "computed")}</small>`;
      h += `<tr data-id="${p.id}" class="prog-row${p.id === k.prog ? " sel" : ""}${open ? " open" : ""}">` +
        `<td class="l"><span class="caret">${open ? "▾" : "▸"}</span> <b>${esc(t.country)}</b> <span class="dim">${p.cur}</span> <span class="tag ${p.crisis ? "crisis" : p.end ? "ok" : "on"}">${esc(t.outcome)}</span><br><small>${fdate(p.start)}${p.end ? ` – ${fdate(p.end)}` : ""}</small></td>` +
        `<td class="l"><span class="q q-${st.quality}">${qTxt[st.quality]}</span> <small class="dim">${L("faiz", "rates")} ${pct(st.cov.rate, 0)}${st.cov.proxy ? ` (${pct(st.cov.proxy, 0)} ${L("alternatif", "proxy")})` : ""} · ${esc(st.fxk.t)}${st.missShare > 0.005 ? ` · ${L("hesaplanamayan işlem", "trades without data")} ${pct(st.missShare, 0)}` : ""}</small></td>` +
        `<td class="${cls(st.carryMed)}">${st.carryMed == null ? "–" : ppt(st.carryMed, 1)}</td><td>${exitCell}</td>` +
        `<td><button type="button" class="mini prog-pick" data-id="${p.id}">${L("Seç", "Select")}</button></td></tr>`;
      if (open) h += `<tr class="prog-detail"><td colspan="5">${progDetail(p, st, k)}</td></tr>`;
    }
    $("progTable").innerHTML = h + "</tbody>";
    for (const tr of $("progTable").querySelectorAll("tr.prog-row")) tr.addEventListener("click", (e) => {
      if (e.target.closest(".prog-pick")) { S.ew.np = false; ewSave(); selectProgram(tr.dataset.id); setTab("getiri"); return; }
      if (e.target.closest("a")) return;
      S.progOpen.has(tr.dataset.id) ? S.progOpen.delete(tr.dataset.id) : S.progOpen.add(tr.dataset.id);
      renderPrograms(cfg());
    });
    $("progTableNote").textContent = L(
      `Program içinde açılan işlemler · Getirisi hesaplanan / toplam`,
      `Trades opened during the program · With a calculated return / total`);
    renderCum(k);
    renderReerLevel(k);
    // giriş–çıkış tabloları, Türkiye karşılaştırması ve olay takvimi; yayımlanma gecikmesi yalnızca bunları etkiler
    setSeg("lagSeg", String(S.lagMul));
    $("mkLagNote").textContent = lagTxt();
    renderExitTable(k);
    renderResTable(k);
    renderMkTable(k);
    renderSameMonth(k);
    renderEvents(k);
  }
  /* Açılan satır: bütün ölçüler ve işlemlerin üçe ayrılışı */
  function progDetail(p, st, k) {
    const t = p[isEN() ? "en" : "tr"], X = st.exit, d = (lab, val, sub) => `<div class="pd"><span class="pd-l">${lab}</span><b>${val}</b>${sub ? `<small class="dim">${sub}</small>` : ""}</div>`;
    const grp = (lab, rs, extra) => `<tr><td class="l">${lab}</td><td>${nf(rs.length + (extra || 0))}</td><td>${nf(rs.length)}</td><td>${rs.length ? share(rs.filter((r) => r > 0).length / rs.length) : "–"}</td><td class="${cls(median(rs))}">${rs.length ? pct(median(rs), 1) : "–"}</td><td class="${cls(rs.length ? Math.min(...rs) : null)}">${rs.length ? pct(Math.min(...rs), 1) : "–"}</td></tr>`;
    const tbl = `<table class="data pd-tbl"><thead><tr><th class="l">${L("Program içinde açılan işlemler", "Trades opened during the program")}</th><th>${L("Açılış günü", "Opening days")}</th><th>${L("Hesaplanan", "Computed")}</th><th>${L("Kârlı işlemler", "Profitable trades")}</th><th>${L("Medyan", "Median")}</th><th>${L("En kötü", "Worst")}</th></tr></thead><tbody>` +
      grp(L("Vadesi program içinde", "Matures during the program"), X.inside, X.insideMiss) +
      (p.end ? grp(L("Vadesi çıkıştan sonra", "Matures after exit"), X.cross, X.crossMiss) : `<tr><td class="l">${L("Vadesi gelmemiş", "Not yet matured")}</td><td>${nf(X.pending)}</td><td>–</td><td>–</td><td>–</td><td>–</td></tr>`) +
      `<tr class="dim"><td class="l">${L("Hesaplanamayanlar", "Missing data")}</td><td colspan="5" class="l">${nf(X.insideMiss + X.crossMiss)} ${L("işlem", "trades")}: ${nf(X.missRate)} ${L("eksik faiz", "rate gap")}, ${nf(X.missFx)} ${L("eksik kur", "FX gap")}${X.insideMiss + X.crossMiss ? L(" (özete girmez)", " (left out of the summary)") : ""}</td></tr></tbody></table>`;
    return `<div class="pd-wrap"><div class="pd-txt">${esc(t.regime)}</div>${tbl}<div class="pd-grid">` +
      d(L("Ort. faiz farkı", "Mean interest rate differential"), st.carry == null ? "–" : ppt(st.carry, 1)) +
      d(L("Ort. kur volatilitesi", "Mean FX volatility"), pct(st.vl, 1), esc(st.fxk.t)) +
      d(L("Medyan CVR", "Median CVR"), num(st.cv, 2), st.pegShare > 0.05 ? `${pct(st.pegShare, 0)} ${L("· volatilitenin %0,5’in altında kaldığı ayların payı", "of months below 0.5% volatility")}` : "") +
      d(L("Diğer ülkelere göre ortalama faiz farkı", "Mean rate differential vs EM peers"), st.prem == null ? "–" : ppt(st.prem, 1), st.premN ? `${L("ort.", "avg.")} ${nf(st.premN, 1)} ${L("ülke", "countries")}` : "") +
      d(L("Dönem sonunda volatilitede düşüş", "Volatility decline (at end)"), st.compEnd == null ? "–" : pct(st.compEnd / 100, 0), st.compMed != null ? `${L("medyan", "median")} ${pct(st.compMed / 100, 0)}` : "") +
      (!CDI_ON ? "" : d(L("CDI (bitişte)", "CDI (at end)"), st.cdiEnd == null ? "–" : num(st.cdiEnd, 0), st.cdiShare == null ? "" : `${pct(st.cdiShare, 0)} ${L("gün eşik üstü", "of days above threshold")}, ${L("en uzun", "longest")} ${nf(st.cdiLong)} ${L("gün", "days")}`)) +
      d(L("Reel değerlenme (program boyunca)", "Real appreciation (over the program)"), st.reerProg == null ? "–" : pct(st.reerProg / 100, 0), st.reerEnd12 != null && st.reerProg != null ? `${fmonth(st.reerTo)}: 12${L("a", "m")} ${pct(st.reerEnd12 / 100, 0)}` : "") +
      d(L("%95 VaR (getiri eşiği)", "95% VaR (return threshold)"), pct(st.var95, 1)) +
      d(L("Son 6 ayda açılanların ortalama getirisi", "Mean return on trades opened in last 6 months"), pct(st.late, 1)) +
      d(L("Kümülatif carry getirisi", "Cumulative carry"), pct(st.cum, 0), `${nf(st.cumMonths)} ${L("ay", "mo")}${st.cum != null && st.cumFrom > dnum(p.start) + 45 ? L(`, ${fmonth(iso(st.cumFrom))}'den`, `, from ${fmonth(iso(st.cumFrom))}`) : ""}`) +
      d(L("Çıkışta kur değişimi (3 ay)", "FX change at exit (3 months)"), st.shock == null ? "–" : pct(st.shock, 0), L("pozitif: hedef para değer kaybetti", "positive: target currency depreciated")) +
      `</div></div>`;
  }
  /* Program karşılaştırması (Programlar sekmesi): seçilen gösterge, seçilen programlar; yatay eksen programın başından ay (t = 0),
     her çizgi programın çıkışına kadar (süren program: son veriye kadar); çıkış ✖ krizle, ● düzenli. Kümülatif carry kendi ayrıntılı hesabıyla. */
  S.pcM = safeGet("dzc-progcmp-m") || "reer";
  S.pcScale = safeGet("dzc-progcmp-scale") || "auto";
  S.pcTr = ["raw", "idx", "pct", "diff"].includes(safeGet("dzc-progcmp-tr")) ? safeGet("dzc-progcmp-tr") : "pct";   // değer / t0 = 100 / t0'a göre % / t0'a göre fark
  S.pcAfter = [0, 12, 24].includes(+safeGet("dzc-progcmp-after")) ? +safeGet("dzc-progcmp-after") : 0;   // çizgi çıkışta mı, çıkıştan 12 / 24 ay sonra mı biter
  S.pcSel = null;                                     // program listesi yüklendikten sonra kurulur (renderPcCtl)
  S.pcRt = RTS[safeGet("dzc-progcmp-rt")] ? safeGet("dzc-progcmp-rt") : "rate";   // Faizler: hangi seri (all: dördü birden)
  const pcSave = () => { safeSet("dzc-progcmp-m", S.pcM); safeSet("dzc-progcmp-rt", S.pcRt); safeSet("dzc-progcmp-scale", S.pcScale); safeSet("dzc-progcmp-after", String(S.pcAfter)); safeSet("dzc-progcmp-tr", S.pcTr); safeSet("dzc-progcmp-sel", JSON.stringify([...S.pcSel])); };
  const PV_NOTE = {
    diff: ["Hedef faizden marj dâhil fonlama faizinin farkı.", "Target rate less funding costs including the spread."],
    be: ["O ayın faiz farkı vade boyunca sürerse carry kazancını sıfırlayan değer kaybı.", "Depreciation that would offset carry if that month’s differential lasted for the holding period."],
    premMed: ["Hedef faiz ile diğer ülkelerin medyan faizi arasındaki fark.", "Target rate less the median peer rate."],
    prem: ["Hedef faiz ile diğer ülkelerin ortalama faizi arasındaki fark.", "Target rate less the mean peer rate."],
    rank: ["%100, aynı aydaki en yüksek faizi gösterir.", "100% marks the highest rate that month."],
    realPrem: ["Reel faiz geçmiş 12 aylık TÜFE’ye göre hesaplanır.", "Real rates use trailing 12-month CPI inflation."],
    infPrem: ["Yıllık TÜFE enflasyonu ile diğer ülkelerin medyanı arasındaki fark.", "Year-on-year CPI inflation less the peer median."],
    cvrRel: ["CVR ile diğer ülkelerin medyanı arasındaki fark. Volatilite %0,5’in altındaysa hesaplanmaz.", "CVR less the peer median. Omitted below 0.5% volatility."],
    retRel: ["Ay sonunda açılan işlemlerin vade getirisi ile diğer ülkelerin medyanı arasındaki fark.", "Holding-period return on trades opened at month-end, less the peer median."],
    fxRel: ["Pozitif değer, diğer ülkelere göre daha fazla değer kaybını gösterir.", "Positive values indicate more depreciation than peers."],
    reerRel: ["Pozitif değer, diğer ülkelere göre daha fazla reel değerlenmeyi gösterir.", "Positive values indicate more real appreciation than peers."],
    realDiff: ["Reel faizler geçmiş 12 aylık TÜFE’ye göre hesaplanır. Fonlama marjı dâhil değildir.", "Real rates use trailing 12-month CPI inflation. The funding spread is excluded."],
    infDiff: ["Yıllık TÜFE enflasyonları arasındaki fark.", "Difference between year-on-year CPI inflation rates."],
    cvr12: ["Faiz farkı ve kur volatilitesi katkılarının toplamı.", "Sum of the interest rate differential and FX volatility contributions."],
    cvrD: ["Pozitif değer, açılan faiz farkının CVR’yi yükselttiğini gösterir.", "Positive values mean a wider differential raises the CVR."],
    cvrV: ["Pozitif değer, düşen kur volatilitesinin CVR’yi yükselttiğini gösterir.", "Positive values mean lower FX volatility raises the CVR."],
    emp: ["Pozitif değer para birimi üzerindeki satış baskısını gösterir.", "Positive values indicate selling pressure on the currency."],
    emp3: ["Pozitif değer para birimi üzerindeki satış baskısını gösterir.", "Positive values indicate selling pressure on the currency."],
    resExImf: ["Altın hariç rezervlerden IMF kredileri ve SDR tahsisatı düşülür. Swap ve diğer resmî borçlar düşülmez.", "Reserves excluding gold less IMF credit and SDR allocations. Swaps and other official debt are not deducted."],
    gap5: ["Son 60 ayın geometrik ortalamasından sapma. Denge kurundan sapma anlamına gelmez.", "Deviation from the geometric mean of the last 60 months. It does not measure deviation from equilibrium."],
    gap10: ["Son 120 ayın geometrik ortalamasından sapma. Denge kurundan sapma anlamına gelmez.", "Deviation from the geometric mean of the last 120 months. It does not measure deviation from equilibrium."],
    gapHP: ["Her ay o güne kadarki verilerle hesaplanan HP trendinden sapma. Trend, denge kuru tahmini değildir.", "Gap from the one-sided HP trend using data through each month. The trend does not estimate equilibrium."],
    reerPct: ["Daha düşük REER görülen geçmiş ayların payı. En az 60 ay gerekir.", "Share of past months with a lower REER. At least 60 months are required."],
  };
  function renderPcCtl() {
    if (!S.pcSel) S.pcSel = (() => { try { const v = JSON.parse(safeGet("dzc-progcmp-sel") || "null"); return new Set(Array.isArray(v) ? v : S.P.map((p) => p.id)); } catch (_) { return new Set(S.P.map((p) => p.id)); } })();
    if (!PV_METRICS.some((m) => m[0] === S.pcM)) S.pcM = "cum";
    $("pcM").innerHTML = pvOptions(S.pcM);
    $("pcList").innerHTML = S.P.map((p, q) => `<label class="pv-prog"><input type="checkbox" value="${p.id}"${S.pcSel.has(p.id) ? " checked" : ""}>` +
      `<span class="swatch" style="background:${progCol(p, q)};width:12px;height:3px"></span>${esc(pLabel(p))}</label>`).join("");
    $("pcRtCtl").hidden = S.pcM !== "rate"; $("pcRt").innerHTML = Object.keys(RTS).map((f) => `<button type="button" role="radio" data-v="${f}" aria-checked="${f === S.pcRt}">${L(...RTS[f])}</button>`).join("");
    setSeg("pcScale", S.pcScale);
    setSeg("pcAfter", String(S.pcAfter));
    setSeg("pcTr", S.pcTr);
  }
  function renderCum(k) {
    renderPcCtl();
    const rtm = S.pcM === "rate", rtAll = rtm && S.pcRt === "all", mt0 = rtm && !rtAll ? pvMeta(S.pcRt, true) : pvMeta(S.pcM), cum = mt0[0] === "cum", lvl = cum || mt0[5];
    // t0 = 100 ve % yalnız seviye serilerinde (kümülatif carry, REER, kur, rezerv…); oran serilerinde (enflasyon, faiz, büyüme) fark
    $("pcTr").querySelectorAll('[data-v="idx"],[data-v="pct"]').forEach((b) => { b.disabled = !lvl; b.title = lvl ? "" : L("Oranlarda yalnızca fark gösterilir", "Rates show changes only"); });
    const tr = !lvl && (S.pcTr === "idx" || S.pcTr === "pct") ? "diff" : S.pcTr;
    setSeg("pcTr", tr);
    const gd = $("cumChart"), traces = []; let lowImp = false;
    // t0 dönüşümü: taban, programın başladığı aydaki değer (yıllık / çeyreklik seride t0'dan sonraki ilk nokta, en geç 12. ay)
    const tf = (v, b) => (v == null ? null : tr === "idx" ? (v / b) * 100 : tr === "pct" ? (v / b - 1) * 100 : tr === "diff" ? v - b : v);
    const aft = S.pcAfter;
    $("cumTitle").textContent = cum ? L(`Kümülatif carry endeksi · ${k.f} fonlama`, `Cumulative carry index · ${k.f} funding`)
      : L(mt0[1], mt0[2]);
    const one = (p, q, mt) => {
      if (!S.pcSel.has(p.id)) return;
      const sel = p.id === k.prog, b = pEnd(p), col = progCol(p, q), an = p.start.slice(0, 7);
      const base = { type: "scatter", mode: "lines", name: pLabel(p), legendgroup: p.id, line: { color: col, width: sel ? 3 : 1.5, dash: rtAll ? RT[mt[0]][3] : "solid" }, opacity: sel || !k.prog ? 1 : 0.8 };
      if (rtAll && traces.some((t) => t.legendgroup === p.id)) base.showlegend = false;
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
        const dly = coverage(p, k).daily, sr = pvSeries({ m: mt[0], c: p.cur, an }, Object.assign({}, k, dly ? null : { freq: "m", win: 365 }), 0, S.lastDay);   // günlük kuru olmayan programda ay sonu kuru
        const xe = p.end ? evMonths(iso(b), an) : Infinity;
        if (mt[0] === "res") { const m0 = S.mOf[dnum(p.start)], m1 = S.mOf[b]; for (let m = m0; m <= m1; m++) if (resMAt(p.cur, m) != null && impLow(p.cur, m)) { base.name += " †"; lowImp = true; break; } }
        xs = []; ys = []; const ds = [];
        sr.x.forEach((d, i) => { const x = evMonths(d, an); if (x >= 0 && x <= xe + aft + 0.5 && sr.y[i] != null && isFinite(sr.y[i])) { xs.push(x); ys.push(sr.y[i]); ds.push((sr.f ? perLab(sr.f, d) : fdate(d)) + (x > xe + 0.5 ? L(" · çıkıştan sonra", " · after exit") : "")); } });
        if (!xs.length) { return; }
        if (p.end) { let q = xs.length - 1; while (q >= 0 && xs[q] > xe + 0.5) q--; if (q >= 0 && xe - xs[q] <= 13) endPt = [xs[q], ys[q]]; }
        traces.push(Object.assign(base, { x: xs, y: ys, customdata: ds,
          hovertemplate: `<b>${esc(pLabel(p))}</b> · %{customdata} (${L("ay", "month")} %{x:.0f})<br>${esc(isEN() ? mt[2] : mt[1])}${tr === "idx" ? L(" (başlangıç = 100)", " (start = 100)") : tr === "pct" ? L(" (başlangıca göre)", " (from start)") : tr === "diff" ? L(" (başlangıca göre fark)", " (change from start)") : ""}: <b>%{y:,.2f}${tr === "pct" ? "%" : tr === "diff" ? (mt[3] === "%" || mt[3] === "pp" ? L(" puan", " pp") : "") : tr === "raw" && mt[3] === "%" ? "%" : mt[3] === "pp" ? L(" puan", " pp") : ""}</b><extra></extra>` }));
      }
      if (tr !== "raw" && xs && xs.length) {
        let q0 = xs.findIndex((x, q) => x >= -0.5 && ys[q] != null);
        const b0 = q0 >= 0 && xs[q0] <= 12.5 ? ys[q0] : null;
        if (b0 == null || ((tr === "idx" || tr === "pct") && b0 <= 0)) { traces.pop(); return; }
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
      if (endPt) traces.push({ type: "scatter", mode: "markers", x: [endPt[0]], y: [endPt[1]], legendgroup: p.id, showlegend: false, hoverinfo: "skip",
        marker: { symbol: p.crisis ? "x" : "circle", size: 10, color: col, line: { width: 2, color: col } } });
    };
    S.P.forEach((p, q) => (rtAll ? RTK : [null]).forEach((s) => one(p, q, s ? pvMeta(s, true) : mt0)));
    const mt = mt0;
    if (!traces.length) return msg(gd, L("Seçili programlar için bu göstergede veri yok.", "No data for this metric in the selected programs."));
    clearMsg(gd);
    const posOnly = traces.every((tr) => tr.y.every((v) => v == null || v > 0));
    const log = S.pcScale === "log" ? posOnly : S.pcScale === "auto" ? cum && (tr === "raw" || tr === "idx") && posOnly : false;
    const yt = tr === "idx" ? L("Endeks (başlangıç = 100)", "Index (start = 100)") : tr === "pct" ? L("Başlangıca göre % değişim", "% change from start")
      : tr === "diff" ? (cum ? L("Başlangıca göre fark (endeks puanı)", "Change from start (index points)") : mt[3] === "%" || mt[3] === "pp" ? L("Başlangıca göre fark (yüzde puan)", "Change from start (pp)") : L("Başlangıca göre fark", "Change from start"))
      : cum ? L("Endeks (başlangıç = 100)", "Index (start = 100)") : pvUnit(mt[0], "raw", k);   // gösterge adı başlıkta; eksende yalnız birim
    S.cumSub = tr === "raw" ? "" : yt;
    const layout = baseLayout(yt + (log ? L(", log ölçek", ", log scale") : ""));
    Object.assign(layout, { hovermode: "closest" });
    layout.xaxis = { title: { text: L("Programın başlangıcından itibaren ay", "Months since program start"), font: { color: css("--muted"), size: 12 } },
      showgrid: true, gridcolor: css("--grid"), griddash: "dot", zeroline: false, rangemode: "tozero" };
    layout.yaxis.type = log ? "log" : "linear"; layout.yaxis.fixedrange = false;
    if (tr === "pct" || (tr === "raw" && mt[3] === "%")) layout.yaxis.ticksuffix = "%";
    layout.legend = { orientation: "v", x: 1.01, xanchor: "left", y: 1, font: { size: 11 } };
    layout.margin.r = narrow() ? 10 : 190; layout.showlegend = !narrow();          // telefonda renkler üstteki program listesinde
    layout.shapes = (cum && tr === "raw") || tr === "idx" ? [{ type: "line", xref: "paper", x0: 0, x1: 1, y0: 100, y1: 100, line: { color: css("--ink"), width: 1 } }]
      : [{ type: "line", xref: "paper", x0: 0, x1: 1, y0: 0, y1: 0, line: { color: css("--rule"), width: 1 } }];
    inTitle(layout, $("cumTitle").textContent);
    Plotly.react(gd, traces, tidyAnn(layout), plotConfig());
    $("cumNote").textContent = [PV_NOTE[mt[0]] ? L(...PV_NOTE[mt[0]]) : "", L("✖ Krizle çıkış · ● Düzenli çıkış.", "✖ Crisis exit · ● Orderly exit."), lowImp ? LOWTXT() : "",
      rtAll ? L("Düz: gecelik · kesikli: politika · noktalı: 2 yıl · çizgi-nokta: 10 yıl.", "Solid: overnight · dashed: policy · dotted: 2Y · dash-dot: 10Y.") : ""].filter(Boolean).join(" ");
  }
  /* REER başlangıç seviyesi: başta = programın başladığı ay, sonda = çıkış ayından önceki ay (çıkıştaki devalüasyon ortalamaya karışmasın).
     Çubuk iki ucu da BAŞLANGIÇTAKİ trende göre ölçer: uzunluğu programdaki reel değerlenme, yeri tarihsel seviyedir. */
  S.rgT = ["gap5", "gap10", "gapHP"].includes(safeGet("dzc-reergap")) ? safeGet("dzc-reergap") : "gap5";
  function renderReerLevel(k) {
    setSeg("rgT", S.rgT);
    const p0 = (v, d = 0) => (v == null || !isFinite(v) ? "–" : pct(v / 100, d)), sm = (s) => (s ? `<br><small class="dim">${s}</small>` : "");
    const srcT = { 1: "BIS", 2: "IMF", 3: "OECD", 4: L("TÜFE bazlı (SDR sepeti)", "CPI-based (SDR basket)") };
    const mkRow = (p, q, c) => {
      const m0 = S.mOf[dnum(p.start)]; let m1 = p.end ? S.mOf[dnum(p.end)] - 1 : lastDataMonth((m) => reerAt(c, m));
      const tr = reerTrend(c, S.rgT), pc = reerPctl(c), r0 = reerAt(c, m0), r1 = reerAt(c, m1), t0 = tr[m0], t1 = tr[m1], first = MAC(c).reer.findIndex((v) => v != null);
      const e = MAC(c);
      return { p, q, c, m0, m1, r0, r1, g0: t0 && r0 ? (r0 / t0 - 1) * 100 : null, gx: t0 && r1 ? (r1 / t0 - 1) * 100 : null, g1: t1 && r1 ? (r1 / t1 - 1) * 100 : null,
        ap: r0 && r1 ? (r1 / r0 - 1) * 100 : null, pc0: pc[m0], pc1: pc[m1], from: first >= 0 ? S.mIso[first - S.macOff] : null, src: r0 != null && e.reerSrc ? srcT[e.reerSrc[mIdx(m0)]] : null, n: m0 - (first - S.macOff) };
    };
    const rows = S.P.map((p, q) => mkRow(p, q, p.cur));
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
  }
  function bindProgCmp() {
    $("rgT").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; S.rgT = b.dataset.v; safeSet("dzc-reergap", S.rgT); renderReerLevel(cfg()); });
    $("pcM").addEventListener("change", (e) => { S.pcM = e.target.value; pcSave(); renderCum(cfg()); });
    $("pcRt").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; S.pcRt = b.dataset.v; pcSave(); renderCum(cfg()); });
    $("pcList").addEventListener("change", (e) => { const v = e.target.value; if (e.target.checked) S.pcSel.add(v); else S.pcSel.delete(v); pcSave(); renderCum(cfg()); });
    $("pcAll").addEventListener("click", () => { S.pcSel = new Set(S.P.map((p) => p.id)); pcSave(); renderCum(cfg()); });
    $("pcNone").addEventListener("click", () => { S.pcSel = new Set(); pcSave(); renderCum(cfg()); });
    $("pcTr").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; S.pcTr = b.dataset.v; pcSave(); renderCum(cfg()); });
    $("pcAfter").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; S.pcAfter = +b.dataset.v; pcSave(); renderCum(cfg()); });
    $("pcScale").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; S.pcScale = b.dataset.v; pcSave(); renderCum(cfg()); });
  }

  // ── Kapsam tablosu ────────────────────────────────────────────────────
  function renderCoverage() {
    const month = (i) => S.mIso[i].slice(0, 7);
    const interval = (a, b) => a === b ? a : `${a} – ${b}`;
    function rateCell(values) {
      if (!values) return "–";
      const periods = [];
      let count = 0;
      values.forEach((value, i) => {
        if (value == null) return;
        count++;
        const last = periods[periods.length - 1];
        if (last && last[1] === i - 1) last[1] = i;
        else periods.push([i, i]);
      });
      if (!count) return "–";
      const title = `${interval(month(periods[0][0]), month(periods[periods.length - 1][1]))} (${nf(count)})`;
      if (periods.length === 1) return title;
      const parts = periods.map(([a, b]) => interval(month(a), month(b))).join("<br>");
      return `<details><summary>${title}</summary><div class="cov-parts dim">${parts}</div></details>`;
    }
    const headings = [L("Para birimi", "Currency"), L("Ana faiz serisi", "Primary rate"), L("Alternatif faiz", "Proxy rate"),
      L("Günlük kur", "Daily FX"), L("Aylık kur", "Monthly FX")];
    let h = "<thead><tr>" + headings.map((v, i) => `<th scope="col"${i ? "" : ' class="l"'}>${v}</th>`).join("") + "</tr></thead>";
    for (const [title, codes] of [[L("Hedef para birimleri", "Target currencies"), TARGETS], [L("Fonlama para birimleri", "Funding currencies"), FUND]]) {
      h += `<tbody><tr class="cov-group"><th class="l" colspan="5" scope="rowgroup">${title} (${codes.length})</th></tr>`;
      for (const c of codes) {
        const rates = S.R.cur[c], quotes = S.FX[c], avg = S.M.avg[c] || [], eop = S.M.eop[c] || [];
        let daily = c === "USD" ? L("Baz para", "Base currency") : "–", lastFX = "";
        if (c !== "USD" && quotes) {
          const first = quotes.findIndex((v) => v != null);
          let last = quotes.length - 1;
          while (last >= first && last >= 0 && quotes[last] == null) last--;
          if (first >= 0) {
            daily = interval(fdate(iso(S.days[first])), fdate(iso(S.days[last])));
            lastFX = iso(S.days[last]).slice(0, 7);
          }
        }
        const span = (a, t) => (a.length ? [`${interval(month(a[0]), month(a[a.length - 1]))} <small class="dim">${t}</small>`] : []);
        const monthly = [...span(avg, L("ortalama", "average")), ...span(eop, L("ay sonu", "month-end"))].join("<br>") || "–";
        const name = (c === "FRF" || c === "NLG") ? nm(c).split(" (")[0] : nm(c);
        const endNote = lastFX && rates.rate.some((v, i) => v != null && month(i) > lastFX)
          ? `<br><small class="dim">${L("Kur serisi faizden önce sona eriyor.", "FX coverage ends before rate coverage.")}</small>` : "";
        h += `<tr><td class="l"><b>${c}</b> <span class="dim">${esc(name)}</span>${endNote}</td>` +
          `<td>${rateCell(rates.rate)}</td><td>${rateCell(rates.proxy)}</td><td>${daily}</td><td>${monthly}</td></tr>`;
      }
      h += "</tbody>";
    }
    $("covTable").innerHTML = h;
  }

  // ── Kontroller ────────────────────────────────────────────────────────
  function fillSelects() {
    const k0 = { prog: $("prog").value, c: $("target").value, f: $("fund").value };
    $("prog").innerHTML = `<option value="">${L("— Program seçilmedi —", "— No program —")}</option>` +
      S.P.map((p) => `<option value="${p.id}">${esc(pLabel(p))} · ${p.cur}</option>`).join("");
    const mk = S.tab === "makro";                        // Makro'da ülke adı, öbür sekmelerde para birimi
    $("target").innerHTML = TARGETS.map((c) => `<option value="${c}">${mk ? esc(cn(c)) : `${c} · ${esc(nm(c))}`}</option>`).join("");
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
    S.stSc = null;
    $("prog").value = id;
    const p = progById(id);
    if (p) {
      $("target").value = p.cur;
      if (!fundOk(p.cur, $("fund").value, p)) $("fund").value = "USD";
      const k = cfg();
      setSeg("freqSeg", coverage(p, k).daily ? "d" : "m");
      S.ranges = {};                               // varsayılan görünüm hep tüm dönem; program düğmesi daraltır
      const PP = pair(p.cur, k.f, segVal("freqSeg")), i0 = firstAtOrAfter(PP, dnum(p.start));
      $("cStart").value = i0 < PP.n && PP.d[i0] <= pEnd(p) ? PP.iso[i0] : p.start;    // programdaki ilk kur gözlemi
      setHeatMonth(p.end ? S.mOf[dnum(p.end) - 1] : lastMonth());
    }
    renderAll();
  }
  function setTab(t) {
    S.tab = t;
    if (t !== "risk") stopPlay();
    document.querySelector(".controls").classList.toggle("only-c", t === "makro"); document.querySelector(".controls").classList.toggle("only-p", t === "programlar"); document.querySelector(".controls").hidden = t === "olay" || t === "yontem"; if (S.P) fillSelects();
    $("cursCtl").hidden = !["risk", "cdi"].includes(t);
    for (const a of $("tabs").querySelectorAll("a")) { if (a.dataset.tab === t) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); }
    for (const id of TABS) $("tab-" + id).hidden = id !== t;
    if (location.hash !== "#" + t) history.replaceState(null, "", "#" + t);
    renderAll();
    window.dispatchEvent(new Event("resize"));
  }
  function renderAll() {
    if (!S.R) return;
    syncFund();
    const k = cfg();
    syncInputs(k);
    markTarget(k);
    renderProgNote(k);
    if (S.tab === "getiri") { renderCalc(k); renderMain(k); renderRates(k); renderFx(k); }
    else if (S.tab === "risk") { renderHeat(k); renderCvr(k); renderDec(k); renderEmp(k); renderPrem(k); renderVol(k); renderComp(k); renderBe(k); renderTail(k); }
    else if (S.tab === "cdi" && CDI_ON) renderCdi(k);
    else if (S.tab === "olay") renderOlay(k);
    else if (S.tab === "makro") renderMakro(k);
    else if (S.tab === "programlar") renderPrograms(k);
    else renderCoverage();
  }
  function applyLanguage() {
    document.documentElement.lang = LANG;
    $("langBtn").textContent = isEN() ? "Türkçe" : "English";
    document.title = L("Döviz Kuruna Dayalı Dezenflasyon ve Carry Trade", "Exchange Rate-Based Disinflation and Carry Trade");
    if (S.R) {
      fillSelects();
      $("metaLine").hidden = true;   // yükleme ve hata iletisi
    }
  }
  function bind() {
    $("langBtn").addEventListener("click", () => { LANG = isEN() ? "tr" : "en"; safeSet("dzc-lang", LANG); applyLanguage(); renderAll(); });
    for (const a of $("tabs").querySelectorAll("a")) a.addEventListener("click", (e) => { e.preventDefault(); setTab(a.dataset.tab); });
    $("prog").addEventListener("change", () => { S.stSc = null; if ($("prog").value) { S.ew.np = false; ewSave(); selectProgram($("prog").value); } else renderAll(); });
    $("target").addEventListener("change", () => {
      const p = progById($("prog").value);
      if (p && p.cur !== $("target").value) $("prog").value = "";
      S.ranges = {}; S.stSc = null; $("cStart").value = ""; renderAll();
    });
    for (const id of ["fund", "margin", "useProxy"]) $(id).addEventListener("change", renderAll);
    const debounce = (fn) => { let t = null; return () => { clearTimeout(t); t = setTimeout(fn, 400); }; };
    $("days").addEventListener("input", debounce(renderAll));
    $("winSeg2").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; setSeg("winSeg", b.dataset.v); renderAll(); });
    $("trySeg").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; S.tryRate = b.dataset.v; setSeg("trySeg", S.tryRate); renderAll(); });
    for (const id of ["freqSeg", "annSeg", "convSeg", "winSeg", "tailAnnSeg", "cdiVer", "cdiBasket"]) $(id).addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return; setSeg(id, b.dataset.v); renderAll();
    });
    const onDate = () => {
      const a = $("dFrom").value, b = $("dTo").value;
      if (a && b) { S.range = [dnum(a), dnum(b)]; S.range = range(cfg()); renderAll(); }
    };
    $("dFrom").addEventListener("change", onDate); $("dTo").addEventListener("change", onDate);
    $("dAll").addEventListener("click", () => { S.range = null; renderAll(); });
    for (const id of ["stats", "tailScope"]) $(id).addEventListener("click", (e) => { const b = e.target.closest("button[data-sc]"); if (!b || b.disabled) return; S.stSc = { ...S.stSc, [id]: b.dataset.sc }; renderAll(); });
    $("dProg").addEventListener("click", () => { const p = rangeProg(); if (p) { S.range = progRange(p); renderAll(); } });
    const calcThenMark = () => { renderCalc(cfg()); renderMain(cfg()); };
    $("cStart").addEventListener("change", calcThenMark);
    $("cDays").addEventListener("input", debounce(calcThenMark));
    $("cAmount").addEventListener("input", debounce(() => renderCalc(cfg())));
    $("dlMain").addEventListener("click", dlMain);
    $("dlCalc").addEventListener("click", dlCalc);
    $("dlCdi").addEventListener("click", dlCdi);
    bindOlay();
    // Geniş ekranda ayar bölümü sayfayla birlikte yukarı kayar; tamamen çıkınca tek satırlık çubuk olarak üstte belirir.
    // Kaybolan yükseklik alt boşluk olarak korunur, bu yüzden içerik yerinden oynamaz ve daralma ekranda görünmez.
    {
      const ctl = document.querySelector(".controls"), sen = $("ctlSentinel"), BAR = 50, wide = matchMedia("(min-width: 900px)");
      const unstick = () => { ctl.classList.remove("stuck"); ctl.style.marginBottom = ""; };
      const sync = () => {
        const stuck = wide.matches && sen.getBoundingClientRect().top < BAR;
        if (stuck === ctl.classList.contains("stuck")) return;
        if (!stuck) return unstick();
        const h = () => ctl.getBoundingClientRect().height, full = h();
        ctl.classList.add("stuck");
        ctl.style.marginBottom = Math.max(0, full - h()) + "px";
      };
      if (ctl && sen && "IntersectionObserver" in window) {
        new IntersectionObserver(sync, { rootMargin: `-${BAR}px 0px 0px 0px` }).observe(sen);
        // sekme ya da pencere genişliği değişince ayar bölümünün tam boyu da değişir: yeniden ölçülür
        window.addEventListener("resize", () => { if (ctl.classList.contains("stuck")) { unstick(); sync(); } });
      }
    }
    bindProgCmp();
    bindEmp();
    $("mkFreq").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; S.mkFreq = b.dataset.v; renderAll(); });
    $("shChecks").addEventListener("change", (e) => { if (e.target.checked) S.shOff.delete(e.target.value); else S.shOff.add(e.target.value); renderAll(); });
    $("mkLabFreq").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; S.labFreq = b.dataset.v; renderAll(); });
    for (const id of ["mkGrowFreq", "mkVolFreq", "mkFiscFreq"]) $(id).addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; S.qv[id] = b.dataset.v; renderAll(); });
    $("mkVolView").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; S.volView = b.dataset.v; renderAll(); });
    $("mkImpFreq").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; S.impFreq = b.dataset.v; renderAll(); });
    $("mkGoldBox").addEventListener("toggle", () => { if ($("mkGoldBox").open && $("mkGold").data) Plotly.Plots.resize($("mkGold")); });   // kapalıyken çizilen grafik açılınca genişliğe otursun
    $("mkCaUnit").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; S.mkCaUnit = b.dataset.v; renderAll(); });
    $("lagSeg").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; S.lagMul = +b.dataset.v; safeSet("dzc-lagmul", String(S.lagMul)); renderAll(); });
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
    // yazı tipi çizimden önce yüklenir (en çok 2 sn beklenir): lejant satırları ve alt boşluk doğru ölçülsün
    const fonts = document.fonts ? Promise.race([Promise.all(["12px", "600 13px"].map((z) => document.fonts.load(`${z} "IBM Plex Sans"`, "aığ"))).catch(() => 0), new Promise((ok) => setTimeout(ok, 2000))]) : 0;
    try {
      const get = (u) => fetch(u, { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error(u + " " + r.status); return r.json(); });
      const all = [...TARGETS, ...FUND.filter((c) => c !== "USD")];
      const [days, M, R, PR, MAC, TRYJ, DLYJ, ...fx] = await Promise.all([get("data/days.json"), get("data/fx_m.json"), get("data/rates.json"), get("data/programs.json"), get("data/macro.json"), get("data/try_rates.json"), get("data/daily_rates.json"),
        ...all.map((c) => get(`data/fx_d/${c}.json`))]);
      S.days = days; S.M = M; S.R = R; S.P = PR.programs; S.FX = {}; S.MAC = MAC;
      try { S.FXP = (await get("data/fx_paths.json")).paths || []; } catch (_) { S.FXP = []; }   // ilan edilen kur patikaları (isteğe bağlı)
      S.macOff = 0;   // macro.json, rates.json ile aynı aydan başlar
      all.forEach((c, i) => { S.FX[c] = fx[i]; });
      S.lastDay = Math.max(days[days.length - 1], M.days[M.days.length - 1]);
      buildCalendar();
      loadTryDaily(TRYJ);
      loadDaily(DLYJ);
      S.lastDay = Math.min(S.lastDay, S.ND);
      // ısı haritası en az beş para biriminin faizi olan ilk aydan başlar; öncesi neredeyse boş
      { let m0 = 0; while (m0 < lastMonth() && TARGETS.filter((c) => rateM(c, m0, true)[0] != null).length < 5) m0++; $("hmSlider").max = lastMonth(); $("hmSlider").min = m0; }
      $("hmDate").min = S.mIso[+$("hmSlider").min].slice(0, 7); $("hmDate").max = S.mIso[lastMonth()].slice(0, 7);
      setHeatMonth(lastMonth());
      registerLocale();
      applyLanguage();
      await fonts;
      const t = location.hash.slice(1) === "pivot" ? "olay" : location.hash.slice(1);   // eski Pivot bağlantıları
      if (TABS.includes(t)) S.tab = t;
      S.shOff = new Set(S.P.map((p) => p.id));             // Makro'da gölgeler kapalı başlar
      selectProgram((progById(params.get("p")) || progById("TRY-2023")).id);   // açılışta Türkiye 2023 seçili; ?p= ile başka program
      setTab(S.tab);
    } catch (e) {
      console.error(e);
      $("metaLine").hidden = false; $("metaLine").textContent = L("Veri yüklenemedi: ", "Data could not be loaded: ") + e.message;
    }
  }
  init();
})();
