(function () {
  "use strict";
  const D = window.DATA, LG = window.Logic;
  const $ = (id) => document.getElementById(id);
  const MENIT = [15, 30, 60];
  const COLORS = ["#e8f1f2", "#bcd8dc", "#8dbcc4", "#55969f", "#2b6b75"];
  const KEY_STORE = "ors_key_webgis_pati", ISO_STORE = "iso_webgis_pati";
  let renderCek = () => {};
  const state = { menit: 30, luar: false, speed: 30, iso: null, sumber: "radius", tgl: null, key: "", busy: false, routeOn: false };

  function sget(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function sset(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // ---------- data ----------
  const kecs = D.kecamatan.features.map((f) => ({
    nama: f.properties.kecamatan, luas: f.properties.luas_km2, geom: f.geometry,
    pts: LG.samplePoints(f.geometry, 0.0045),
  }));
  const faskes = D.faskes.features.map((f) => ({
    nama: f.properties.nama, jenis: f.properties.jenis, kec: f.properties.kecamatan,
    sumber: f.properties.sumber, catatan: f.properties.catatan, luar: !!f.properties.luar,
    igd: !!f.properties.igd, coord: f.geometry.coordinates,
  }));
  const igdList = faskes.filter((f) => f.igd);

  // ---------- peta ----------
  const map = L.map("map", { zoomSnap: 0.25 });
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: "&copy; OpenStreetMap contributors | Batas: BIG",
  }).addTo(map);

  const byName = {};
  const kecLayer = L.geoJSON(D.kecamatan, {
    style: { color: "#44606a", weight: 1, fillColor: COLORS[0], fillOpacity: 0.75 },
    onEachFeature: (f, layer) => {
      byName[f.properties.kecamatan] = layer;
      layer.on("mouseover", () => layer.setStyle({ weight: 2.5, color: "#0b3b40" }));
      layer.on("mouseout", () => layer.setStyle({ weight: 1, color: "#44606a" }));
    },
  });
  const isoLayer = L.layerGroup();
  const rsLayer = L.layerGroup(), pkmLayer = L.layerGroup(), luarLayer = L.layerGroup();
  const routeLayer = L.layerGroup();

  function popupFaskes(f) {
    return "<b>" + esc(f.nama) + "</b><br>" + esc(f.jenis) + (f.kec ? " &middot; " + esc(f.kec) : "") +
      "<br><span style='color:#5b6b79'>Koordinat: " + esc(f.sumber) + "</span>" + (f.catatan ? "<br><i>" + esc(f.catatan) + "</i>" : "");
  }
  for (const f of faskes) {
    const ll = [f.coord[1], f.coord[0]];
    if (f.igd) {
      const m = L.marker(ll, { icon: L.divIcon({ className: "", html: '<div class="rsicon' + (f.luar ? " luar" : "") + '"><svg viewBox="0 0 24 24"><path d="M9 2h6v7h7v6h-7v7H9v-7H2V9h7z"/></svg></div>', iconSize: [30, 30], iconAnchor: [15, 15] }) });
      m.bindPopup(popupFaskes(f));
      (f.luar ? luarLayer : rsLayer).addLayer(m);
    } else {
      L.marker(ll, { icon: L.divIcon({ className: "", html: '<div class="pkmicon"></div>', iconSize: [16, 16], iconAnchor: [8, 8] }) })
        .bindPopup(popupFaskes(f)).addTo(pkmLayer);
    }
  }
  kecLayer.addTo(map); isoLayer.addTo(map); pkmLayer.addTo(map); rsLayer.addTo(map); routeLayer.addTo(map);
  map.fitBounds(kecLayer.getBounds());

  // ---------- sumber isokron ----------
  function loadIso() {
    if (window.ISOKRON && window.ISOKRON.items && window.ISOKRON.items.length) {
      state.iso = LG.prep(window.ISOKRON.items); state.sumber = "ors"; state.tgl = window.ISOKRON.dibuat; return;
    }
    const s = sget(ISO_STORE);
    if (s) {
      try {
        const o = JSON.parse(s);
        if (o.items && o.items.length) { state.iso = LG.prep(o.items); state.sumber = "ors"; state.tgl = o.dibuat; return; }
      } catch (e) { /* abaikan */ }
    }
    useRadius();
  }
  function useRadius() {
    state.iso = LG.prep(LG.radiusItems(igdList, state.speed, MENIT)); state.sumber = "radius"; state.tgl = null;
  }

  // ---------- tampilan hasil ----------
  function colorFor(p) { return COLORS[Math.min(4, Math.floor(p / 20.0001))]; }
  function refresh() {
    const cov = LG.coverage(kecs, state.iso, state.menit, state.luar);
    const penduduk = Object.keys(D.penduduk || {}).length ? D.penduduk : null;
    const sum = LG.summarize(cov, penduduk);
    $("sLuas").textContent = sum.persenLuas.toFixed(0) + "%";
    $("sKec").textContent = sum.kecKurang + " dari " + kecs.length;
    $("cardPend").style.display = sum.persenPend == null ? "none" : "";
    if (sum.persenPend != null) $("sPend").textContent = sum.persenPend.toFixed(0) + "%";

    const badge = $("sumberBadge");
    if (state.sumber === "ors") { badge.textContent = "Isokron ORS" + (state.tgl ? " (" + state.tgl + ")" : ""); badge.className = "badge"; }
    else { badge.textContent = "Perkiraan radius garis lurus " + state.speed + " km/jam (bukan rute jalan)"; badge.className = "badge warn"; }
    $("btnDl").disabled = state.sumber !== "ors";

    const byKec = {};
    for (const r of cov) byKec[r.nama] = r;
    kecLayer.eachLayer((l) => {
      const r = byKec[l.feature.properties.kecamatan];
      l.setStyle({ fillColor: colorFor(r.persen) });
      l.bindTooltip(esc(r.nama) + ": " + r.persen.toFixed(0) + "% luas kecamatan terjangkau IGD ≤ " + state.menit + " menit", { sticky: true });
    });

    const tbl = $("tbl"); tbl.innerHTML = "";
    cov.slice().sort((a, b) => a.persen - b.persen).forEach((r) => {
      const tr = document.createElement("tr"); tr.className = "k";
      tr.innerHTML = "<td>" + esc(r.nama) + '</td><td><div class="bar"><i style="width:' + r.persen.toFixed(0) + '%;background:' + (r.persen < 50 ? "#c2410c" : "") + '"></i></div></td><td class="pct">' + r.persen.toFixed(0) + "%</td>";
      tr.onclick = () => { const l = byName[r.nama]; if (l) { map.fitBounds(l.getBounds(), { padding: [30, 30] }); l.openTooltip(); } };
      tbl.appendChild(tr);
    });
    drawIso();
    renderCek();
  }
  function drawIso() {
    isoLayer.clearLayers();
    if (!$("lIso").checked) return;
    for (const i of state.iso) {
      if (i.menit !== state.menit || (i.luar && !state.luar)) continue;
      L.geoJSON(i.geom, { style: { color: "#c2410c", weight: 0.8, fillColor: "#fb923c", fillOpacity: 0.12 }, interactive: false }).addTo(isoLayer);
    }
  }
  function toggle(layer, on) { if (on) layer.addTo(map); else map.removeLayer(layer); }

  // legenda
  const leg = L.control({ position: "bottomleft" });
  leg.onAdd = function () {
    const d = L.DomUtil.create("div", "peta-leg");
    const PLUS = '<svg viewBox="0 0 24 24"><path d="M9 2h6v7h7v6h-7v7H9v-7H2V9h7z"/></svg>';
    d.innerHTML = '<b class="t">% luas kecamatan yang terjangkau IGD</b>' +
      '<div class="skala">' + COLORS.map((c) => '<i style="background:' + c + '"></i>').join("") + '</div>' +
      '<div class="lbl"><span>sedikit (pucat)</span><span>banyak (gelap)</span></div>' +
      '<div class="sym"><span class="s"><div class="rsicon">' + PLUS + '</div></span>Rumah sakit ber-IGD</div>' +
      '<div class="sym"><span class="s"><div class="pkmicon"></div></span>Puskesmas</div>' +
      '<div class="sym"><span class="o"></span>Jangkauan dari RS</div>' +
      '<div class="sym opt"><span class="s"><div class="rsicon luar">' + PLUS + '</div></span>RS luar kabupaten</div>' +
      '<div class="sym opt"><span class="s"><div class="klik"></div></span>Lokasi yang dicek</div>';
    L.DomEvent.disableClickPropagation(d);
    return d;
  };
  leg.addTo(map);

  // ---------- kontrol ----------
  $("seg").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    state.menit = +b.dataset.m;
    [...$("seg").children].forEach((x) => x.classList.toggle("on", x === b));
    refresh();
  });
  $("lKec").onchange = (e) => toggle(kecLayer, e.target.checked);
  $("lIso").onchange = drawIso;
  $("lRs").onchange = (e) => { toggle(rsLayer, e.target.checked); toggle(luarLayer, e.target.checked && state.luar); };
  $("lPkm").onchange = (e) => toggle(pkmLayer, e.target.checked);
  $("lLuar").onchange = (e) => { state.luar = e.target.checked; toggle(luarLayer, state.luar && $("lRs").checked); refresh(); };
  $("speed").onchange = (e) => {
    state.speed = Math.max(15, Math.min(60, +e.target.value || 30));
    e.target.value = state.speed;
    if (state.sumber === "radius") { useRadius(); refresh(); }
  };
  $("lRoute").onchange = (e) => { state.routeOn = e.target.checked; if (!state.routeOn) routeLayer.clearLayers(); };
  state.key = sget(KEY_STORE) || ""; $("key").value = state.key;
  $("key").onchange = (e) => { state.key = e.target.value.trim(); sset(KEY_STORE, state.key); };

  function setStatus(msg, bad) { const s = $("status"); s.textContent = msg; s.style.color = bad ? "#b91c1c" : ""; }

  // ---------- OpenRouteService ----------
  async function ors(path, body) {
    const res = await fetch("https://api.openrouteservice.org" + path, {
      method: "POST",
      headers: { Authorization: state.key, "Content-Type": "application/json", Accept: "application/json, application/geo+json" },
      body: JSON.stringify(body),
    });
    let data = null; try { data = await res.json(); } catch (e) { /* kosong */ }
    if (!res.ok) {
      const m = data && data.error && (data.error.message || data.error);
      throw new Error(res.status + ": " + (typeof m === "string" ? m : m ? JSON.stringify(m) : res.statusText));
    }
    return data;
  }
  function roundGeom(g) {
    const r = (c) => (typeof c[0] === "number" ? [+c[0].toFixed(4), +c[1].toFixed(4)] : c.map(r));
    return { type: g.type, coordinates: r(g.coordinates) };
  }

  $("btnIso").onclick = async () => {
    if (state.busy) return;
    state.key = $("key").value.trim(); sset(KEY_STORE, state.key);
    if (!state.key) { setStatus("Isi API key ORS dulu.", true); return; }
    state.busy = true; $("btnIso").disabled = true;
    const items = [];
    try {
      const batches = []; for (let i = 0; i < igdList.length; i += 5) batches.push(igdList.slice(i, i + 5));
      for (let b = 0; b < batches.length; b++) {
        setStatus("Menghitung isokron… (" + (b + 1) + "/" + batches.length + ")");
        const bt = batches[b];
        const data = await ors("/v2/isochrones/driving-car", { locations: bt.map((x) => x.coord), range: [900, 1800, 3600], range_type: "time" });
        for (const f of data.features) {
          const fas = bt[f.properties.group_index];
          items.push({ nama: fas.nama, menit: Math.round(f.properties.value / 60), luar: fas.luar, geometry: roundGeom(f.geometry) });
        }
        if (b < batches.length - 1) await sleep(2500);
      }
      const dibuat = new Date().toLocaleDateString("id-ID");
      const ok = sset(ISO_STORE, JSON.stringify({ dibuat, items }));
      state.iso = LG.prep(items); state.sumber = "ors"; state.tgl = dibuat; window.__isokron = { dibuat, items };
      refresh();
      setStatus("Selesai: " + items.length + " area jangkauan." + (ok ? "" : " (Tidak tersimpan di browser, segera unduh hasilnya.)") + " Klik 'Unduh hasil' lalu simpan sebagai data/isokron.js.");
    } catch (err) {
      setStatus("Gagal: " + err.message, true);
    }
    state.busy = false; $("btnIso").disabled = false;
  };
  $("btnDl").onclick = () => {
    const obj = window.__isokron || (window.ISOKRON && window.ISOKRON.items ? window.ISOKRON : null) || JSON.parse(sget(ISO_STORE) || "null");
    if (!obj) return;
    const blob = new Blob(["window.ISOKRON=" + JSON.stringify(obj) + ";"], { type: "text/javascript" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "isokron.js";
    document.body.appendChild(a); a.click(); a.remove();
  };

  map.on("click", async (e) => {
    if (!state.routeOn || state.busy) return;
    if (!state.key) { setStatus("Isi API key ORS untuk memakai fitur rute.", true); return; }
    state.busy = true; routeLayer.clearLayers();
    const cands = igdList.filter((f) => state.luar || !f.luar);
    const from = [e.latlng.lng, e.latlng.lat];
    try {
      setStatus("Mencari IGD terdekat…");
      const m = await ors("/v2/matrix/driving-car", {
        locations: [from].concat(cands.map((c) => c.coord)),
        sources: [0], destinations: cands.map((_, i) => i + 1), metrics: ["duration", "distance"],
      });
      let best = -1, bd = Infinity;
      m.durations[0].forEach((d, i) => { if (d != null && d < bd) { bd = d; best = i; } });
      if (best < 0) throw new Error("tidak ada rute yang ditemukan dari titik ini");
      const tujuan = cands[best];
      const r = await ors("/v2/directions/driving-car/geojson", { coordinates: [from, tujuan.coord] });
      L.geoJSON(r, { style: { color: "#1d4ed8", weight: 5, opacity: 0.9 } }).addTo(routeLayer);
      const s = r.features[0].properties.summary;
      L.popup().setLatLng(e.latlng).setContent("<b>IGD terdekat: " + esc(tujuan.nama) + "</b><br>" + Math.round(s.duration / 60) + " menit &middot; " + (s.distance / 1000).toFixed(1) + " km (perkiraan, tanpa lalu lintas)").openOn(map);
      setStatus("");
    } catch (err) {
      setStatus("Rute gagal: " + err.message, true);
    }
    state.busy = false;
  });

  // ---------- cek lokasi ----------
  const cekLayer = L.layerGroup().addTo(map);
  const covCache = {};
  function covFor(m) {
    const k = m + "|" + state.luar + "|" + state.sumber + "|" + state.tgl + "|" + state.speed;
    if (!covCache[k]) { const o = {}; for (const r of LG.coverage(kecs, state.iso, m, state.luar)) o[r.nama] = r.persen; covCache[k] = o; }
    return covCache[k];
  }
  function jarakKm(la1, lo1, la2, lo2) {
    const R = 6371, t = (d) => (d * Math.PI) / 180;
    const a = Math.sin(t(la2 - la1) / 2) ** 2 + Math.cos(t(la1)) * Math.cos(t(la2)) * Math.sin(t(lo2 - lo1) / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
  }
  function fmt(n, d) { return n.toFixed(d == null ? 0 : d).replace(".", ","); }

  function hitungCek(lat, lng) {
    const kec = kecs.find((k) => LG.inGeom(lng, lat, k.geom));
    const best = {};
    for (const i of state.iso) {
      if (i.luar && !state.luar) continue;
      if (LG.inGeom(lng, lat, i.geom, i.bb) && (best[i.nama] == null || i.menit < best[i.nama])) best[i.nama] = i.menit;
    }
    const kelas = Object.keys(best).length ? Math.min.apply(null, Object.values(best)) : null;
    const rs = kelas == null ? [] : Object.keys(best).filter((n) => best[n] === kelas);
    let dekat = null, dmin = Infinity;
    for (const f of igdList) {
      if (f.luar && !state.luar) continue;
      const d = jarakKm(lat, lng, f.coord[1], f.coord[0]);
      if (d < dmin) { dmin = d; dekat = f; }
    }
    return { kec, kelas, rs, dekat, dmin };
  }

  function renderHasil(c) {
    const box = $("hasilCek");
    if (!c) { box.innerHTML = ""; return; }
    const r = hitungCek(c.lat, c.lng);
    let h = '<div class="hasil box">';
    h += '<div class="cetak-only"><b>WebGIS Akses IGD Kabupaten Pati</b> &middot; hasil cek lokasi &middot; ' + new Date().toLocaleDateString("id-ID") + '</div>';
    h += '<div class="note">' + esc(c.label) + "</div>";
    if (!r.kec) {
      h += '<h3>Di luar Kabupaten Pati</h3><p class="note">Titik ini berada di luar batas Kabupaten Pati, jadi tidak dihitung.</p>';
    } else {
      const kl = r.kelas == null ? "kx" : "k" + r.kelas;
      h += '<h3>Kecamatan ' + esc(r.kec.nama) + "</h3>";
      h += '<span class="kelas ' + kl + '">' + (r.kelas == null ? "lebih dari 60 menit" : "dalam " + r.kelas + " menit") + "</span>";
      h += '<p style="margin:8px 0 4px">' + (r.kelas == null
        ? "Titik ini belum masuk jangkauan IGD mana pun dalam 60 menit."
        : "IGD yang menjangkau dalam kelas waktu ini: <b>" + r.rs.slice(0, 3).map(esc).join(", ") + "</b>" + (r.rs.length > 3 ? " dan " + (r.rs.length - 3) + " lainnya" : "") + ".") + "</p>";
      h += "<table>";
      for (const m of MENIT) {
        const p = covFor(m)[r.kec.nama] || 0;
        h += "<tr><td>Luas kecamatan terjangkau " + m + " menit</td><td class='pct'>" + fmt(p) + "%</td></tr>";
      }
      h += "</table>";
      if (r.dekat) h += '<p class="note" style="margin-top:6px">RS terdekat berdasarkan garis lurus: ' + esc(r.dekat.nama) + " (&plusmn;" + fmt(r.dmin, 1) + " km).</p>";
    }
    h += '<p class="note">' + (state.sumber === "ors"
      ? "Berdasarkan isokron OpenRouteService (jalan OpenStreetMap), tanpa memperhitungkan kemacetan. Hasil adalah kelas waktu, bukan menit tepat."
      : "Masih memakai perkiraan radius garis lurus, bukan rute jalan.") + "</p>";
    h += '<button class="act alt nocetak" id="btnCetak">Cetak hasil</button></div>';
    box.innerHTML = h;
    const b = $("btnCetak"); if (b) b.onclick = () => window.print();
  }

  function setCek(lat, lng, label, zoom) {
    state.cek = { lat, lng, label };
    cekLayer.clearLayers();
    L.marker([lat, lng], { icon: L.divIcon({ className: "", html: '<div class="klik"></div>', iconSize: [28, 28], iconAnchor: [4, 28] }) }).addTo(cekLayer);
    renderHasil(state.cek);
    if (zoom) map.setView([lat, lng], Math.max(map.getZoom(), 12));
    const hc = $("hasilCek"); if (hc.scrollIntoView) hc.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
  renderCek = () => { if (state.cek) renderHasil(state.cek); };

  map.on("click", (e) => setCek(e.latlng.lat, e.latlng.lng, "Titik di peta (" + fmt(e.latlng.lat, 4) + ", " + fmt(e.latlng.lng, 4) + ")", false));

  async function cari() {
    const q = $("q").value.trim(), list = $("hasilPilih");
    if (!q) return;
    list.innerHTML = '<li class="note">Mencari…</li>';
    try {
      const u = "https://nominatim.openstreetmap.org/search?format=json&limit=5&countrycodes=id&accept-language=id&bounded=1&viewbox=110.6,-6.3,111.3,-7.05&q=" + encodeURIComponent(q);
      const res = await fetch(u, { headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error(res.status);
      const rows = await res.json();
      if (!rows.length) { list.innerHTML = '<li class="note">Tidak ditemukan. Coba nama desa atau kecamatan, atau klik langsung di peta.</li>'; return; }
      list.innerHTML = "";
      rows.forEach((r) => {
        const li = document.createElement("li"); li.textContent = r.display_name;
        li.onclick = () => { list.innerHTML = ""; setCek(+r.lat, +r.lon, r.display_name, true); };
        list.appendChild(li);
      });
      if (rows.length === 1) list.firstChild.click();
    } catch (err) {
      list.innerHTML = '<li class="note">Pencarian gagal (' + esc(err.message) + '). Coba lagi atau klik langsung di peta.</li>';
    }
  }
  $("btnCari").onclick = cari;
  $("q").addEventListener("keydown", (e) => { if (e.key === "Enter") cari(); });

  loadIso();
  refresh();
})();
