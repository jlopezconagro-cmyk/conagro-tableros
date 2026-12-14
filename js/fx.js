/* Módulo "Tipo de cambio" (solo Dirección). Dibuja lo que guardó el proceso diario en la tabla fx_tablero.
   Usa los colores de la app (variables CSS), así que respeta el modo oscuro. */
(function () {
  'use strict';
  const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const t = (s) => new Date(s + 'T00:00:00').getTime();
  const fd = (s) => { const [y, m, d] = s.split('-'); return `${+d} ${MES[m - 1]} ${y}`; };
  const m2 = (v) => '$' + Number(v).toLocaleString('es-MX', {minimumFractionDigits: 2, maximumFractionDigits: 2});
  const m4 = (v) => '$' + Number(v).toLocaleString('es-MX', {minimumFractionDigits: 4, maximumFractionDigits: 4});
  const m0 = (v) => '$' + Math.round(Math.abs(v)).toLocaleString('es-MX');
  const esc = (s) => String(s).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
  const C = {linea: 'var(--verde)', banda: 'var(--verde-2)', txt: 'var(--muted)', grid: 'var(--line)', bad: 'var(--bad)', ok: 'var(--ok)'};
  const AZUL = 'var(--fg)';

  // ---------- gráfico de abanico: DOF del último año + rango 80 % a 12 meses ----------
  function abanico(FX) {
    const W = 960, H = 380, m = {l: 46, r: 76, t: 16, b: 28};
    const hist = FX.hist.map(r => [t(r[0]), r[1]]);
    const fc = FX.filas.map(r => [t(r.fecha_objetivo), r.minimo, r.pronostico, r.maximo]);
    const hoy = t(FX.fecha_emision), x0 = hist[0][0], x1 = fc[fc.length - 1][0];
    const lo = Math.min(...hist.map(r => r[1]), ...fc.map(r => r[1])), hi = Math.max(...hist.map(r => r[1]), ...fc.map(r => r[3]));
    const y0 = Math.floor(lo) - 1, y1 = Math.ceil(hi) + 1, paso = (y1 - y0) > 14 ? 2 : 1;
    const X = (ms) => m.l + (ms - x0) / (x1 - x0) * (W - m.l - m.r), Y = (v) => H - m.b - (v - y0) / (y1 - y0) * (H - m.t - m.b);
    let s = '';
    for (let v = y0; v <= y1; v += paso) s += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}" stroke="${C.grid}"/><text x="${m.l - 8}" y="${Y(v) + 4}" text-anchor="end" font-size="11" fill="${C.txt}">$${v}</text>`;
    const d0 = new Date(x0);
    for (let k = 0; k <= 24; k += 3) { const d = new Date(d0.getFullYear(), d0.getMonth() + k, 1); if (d.getTime() > x1) break; s += `<text x="${X(d.getTime())}" y="${H - 8}" text-anchor="middle" font-size="11" fill="${C.txt}">${MES[d.getMonth()]} ${String(d.getFullYear()).slice(2)}</text>`; }
    const up = fc.map(r => X(r[0]) + ',' + Y(r[3])), dn = fc.slice().reverse().map(r => X(r[0]) + ',' + Y(r[1]));
    s += `<polygon points="${up.concat(dn).join(' ')}" fill="${C.banda}" fill-opacity=".16"/>`;
    for (const k of [1, 3]) s += `<polyline points="${fc.map(r => X(r[0]) + ',' + Y(r[k])).join(' ')}" fill="none" stroke="${C.banda}" stroke-opacity=".6" stroke-width="1.2"/>`;
    s += `<line x1="${X(hoy)}" x2="${X(hoy)}" y1="${m.t}" y2="${H - m.b}" stroke="${C.txt}" stroke-dasharray="4 4"/><text x="${X(hoy) - 6}" y="${m.t + 10}" text-anchor="end" font-size="11" fill="${C.txt}">Hoy</text>`;
    s += `<polyline points="${hist.map(r => X(r[0]) + ',' + Y(r[1])).join(' ')}" fill="none" stroke="${C.linea}" stroke-width="2" stroke-linejoin="round"/>`;
    s += `<polyline points="${fc.map(r => X(r[0]) + ',' + Y(r[2])).join(' ')}" fill="none" stroke="${C.linea}" stroke-width="2" stroke-dasharray="6 4"/>`;
    s += `<circle cx="${X(hoy)}" cy="${Y(FX.ultimo_dof)}" r="4" fill="${C.linea}" stroke="var(--panel)" stroke-width="2"/>`;
    const L = fc[fc.length - 1];
    for (const [k, c] of [[3, 'var(--fg)'], [2, C.linea], [1, 'var(--fg)']]) s += `<text x="${X(L[0]) + 8}" y="${Y(L[k]) + 4}" font-size="12" font-weight="600" fill="${c}">$${L[k].toFixed(2)}</text>`;
    s += `<text x="${X(t(FX.hist[Math.floor(FX.hist.length * 0.25)][0]))}" y="${Y(lo) + 22}" font-size="12" font-weight="600" fill="var(--fg)">DOF real</text>`;
    s += `<text x="${X(hoy + (x1 - hoy) * 0.55)}" y="${Y(L[3]) + 14}" font-size="12" font-weight="600" fill="var(--fg)">Rango 80 %</text>`;
    s += `<line id="fx-cr" y1="${m.t}" y2="${H - m.b}" stroke="${C.txt}" style="display:none"/><rect id="fx-hit" x="${m.l}" y="${m.t}" width="${W - m.l - m.r}" height="${H - m.t - m.b}" fill="transparent"/>`;
    return {svg: `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block" role="img" aria-label="DOF del último año y rango del 80 por ciento a 12 meses">${s}</svg>`, W, m, x0, x1, hoy, hist, fc};
  }

  function hover(box, g, tipo) {
    const tip = box.querySelector('.fx-tip'), cr = box.querySelector('#fx-cr'), hit = box.querySelector('#fx-hit'), svg = box.querySelector('svg');
    hit.addEventListener('mousemove', (e) => {
      const r = svg.getBoundingClientRect(), px = (e.clientX - r.left) / r.width * g.W, ms = g.x0 + (px - g.m.l) / (g.W - g.m.l - g.m.r) * (g.x1 - g.x0);
      let h;
      if (ms <= g.hoy) { let b = g.hist[0]; for (const p of g.hist) if (Math.abs(p[0] - ms) < Math.abs(b[0] - ms)) b = p; const d = new Date(b[0]); h = `<b>${d.getDate()} ${MES[d.getMonth()]} ${d.getFullYear()}</b><br>DOF real: ${m4(b[1])}`; }
      else for (let i = 0; i < g.fc.length - 1; i++) { const a = g.fc[i], n = g.fc[i + 1]; if (a[0] <= ms && ms <= n[0]) { const f = (ms - a[0]) / (n[0] - a[0]), ip = k => a[k] + (n[k] - a[k]) * f, d = new Date(ms); h = `<b>${d.getDate()} ${MES[d.getMonth()]} ${d.getFullYear()}</b><br>Máx: ${m2(ip(3))}<br>Pronóstico: ${m2(ip(2))}<br>Mín: ${m2(ip(1))}`; break; } }
      if (!h) return;
      cr.setAttribute('x1', px); cr.setAttribute('x2', px); cr.style.display = '';
      tip.innerHTML = h; tip.style.display = 'block';
      const c = box.getBoundingClientRect(); tip.style.left = Math.min(e.clientX - c.left + 14, c.width - 170) + 'px'; tip.style.top = (e.clientY - c.top - 10) + 'px';
    });
    hit.addEventListener('mouseleave', () => { tip.style.display = 'none'; cr.style.display = 'none'; });
  }

  // ---------- gráfico de datos pasados (rango dado 30 días antes) ----------
  function pasado(FX) {
    const R = FX.pasado30, W = 960, H = 320, m = {l: 46, r: 16, t: 14, b: 28};
    const xs = R.map(r => t(r[0])), x0 = xs[0], x1 = xs[xs.length - 1];
    const y0 = Math.floor(Math.min(...R.map(r => Math.min(r[1], r[2])))) - 0, y1 = Math.ceil(Math.max(...R.map(r => Math.max(r[1], r[4])))) + 1;
    const X = (ms) => m.l + (ms - x0) / (x1 - x0) * (W - m.l - m.r), Y = (v) => H - m.b - (v - y0) / (y1 - y0) * (H - m.t - m.b);
    let s = '';
    for (let v = y0; v <= y1; v += 1) s += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}" stroke="${C.grid}"/><text x="${m.l - 8}" y="${Y(v) + 4}" text-anchor="end" font-size="11" fill="${C.txt}">$${v}</text>`;
    const d0 = new Date(x0);
    for (let k = 0; k <= 12; k += 2) { const d = new Date(d0.getFullYear(), d0.getMonth() + k, 1); if (d.getTime() > x1) break; s += `<text x="${Math.max(X(d.getTime()), m.l + 12)}" y="${H - 8}" text-anchor="middle" font-size="11" fill="${C.txt}">${MES[d.getMonth()]} ${String(d.getFullYear()).slice(2)}</text>`; }
    s += `<polygon points="${R.map(r => X(t(r[0])) + ',' + Y(r[4])).concat(R.slice().reverse().map(r => X(t(r[0])) + ',' + Y(r[2]))).join(' ')}" fill="${C.banda}" fill-opacity=".16"/>`;
    s += `<polyline points="${R.map(r => X(t(r[0])) + ',' + Y(r[3])).join(' ')}" fill="none" stroke="${C.linea}" stroke-width="1.5" stroke-dasharray="5 4" stroke-opacity=".8"/>`;
    for (let i = 1; i < R.length; i++) { const r = R[i], q = R[i - 1]; if (r[1] > r[4] || r[1] < r[2]) s += `<line x1="${X(t(q[0]))}" y1="${Y(q[1])}" x2="${X(t(r[0]))}" y2="${Y(r[1])}" stroke="${C.bad}" stroke-width="3"/>`; }
    s += `<polyline points="${R.map(r => X(t(r[0])) + ',' + Y(r[1])).join(' ')}" fill="none" stroke="${C.linea}" stroke-width="2"/>`;
    s += `<line id="fx2-cr" y1="${m.t}" y2="${H - m.b}" stroke="${C.txt}" style="display:none"/><rect id="fx2-hit" x="${m.l}" y="${m.t}" width="${W - m.l - m.r}" height="${H - m.t - m.b}" fill="transparent"/>`;
    return {svg: `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block" role="img" aria-label="DOF real contra el rango pronosticado 30 días antes">${s}</svg>`, R, W, m, x0, x1};
  }
  function hoverPasado(box, g) {
    const tip = box.querySelector('.fx-tip'), cr = box.querySelector('#fx2-cr'), hit = box.querySelector('#fx2-hit'), svg = box.querySelector('svg');
    hit.addEventListener('mousemove', (e) => {
      const r = svg.getBoundingClientRect(), px = (e.clientX - r.left) / r.width * g.W, ms = g.x0 + (px - g.m.l) / (g.W - g.m.l - g.m.r) * (g.x1 - g.x0);
      let b = g.R[0]; for (const q of g.R) if (Math.abs(t(q[0]) - ms) < Math.abs(t(b[0]) - ms)) b = q;
      const dif = b[3] - b[1], ok = b[1] >= b[2] && b[1] <= b[4];
      tip.innerHTML = `<b>${fd(b[0])}</b><br>DOF real: ${m4(b[1])}<br>Pronóstico (30 d antes): ${m2(b[3])}<br>Rango: ${m2(b[2])} – ${m2(b[4])} ${ok ? '✓' : '✗ fuera'}<br>Variación: <b style="color:${dif >= 0 ? C.ok : C.bad}">${dif >= 0 ? '+' : '−'}${m2(Math.abs(dif))}</b>`;
      tip.style.display = 'block'; cr.setAttribute('x1', px); cr.setAttribute('x2', px); cr.style.display = '';
      const c = box.getBoundingClientRect(); tip.style.left = Math.min(e.clientX - c.left + 14, c.width - 200) + 'px'; tip.style.top = (e.clientY - c.top - 10) + 'px';
    });
    hit.addEventListener('mouseleave', () => { tip.style.display = 'none'; cr.style.display = 'none'; });
  }

  // ---------- tablas ----------
  const DIAS = {miercoles: 'Miércoles', sabado: 'Sábado'};
  const dia = (s) => DIAS[s] || (s.charAt(0).toUpperCase() + s.slice(1));
  const hor = (h) => String(h).replace(/\bdia(s?)\b/, 'día$1');
  function filasTabla(FX, expo) {
    const u = expo ? Math.max(0, +expo || 0) : 0, sin = expo != null && !u;
    let out = '', sec = '';
    for (const r of FX.filas) {
      const s = r.dias <= 30 ? 'Próximos 30 días (diario)' : 'Mediano y largo plazo';
      if (s !== sec) { sec = s; out += `<tr><td colspan="${expo != null ? 5 : 7}" style="text-align:left;background:var(--verde-claro);font-weight:600;font-size:12px;color:var(--muted)">${s}</td></tr>`; }
      const h = `<b>${fd(r.fecha_objetivo)}</b> <span style="color:var(--muted)">· ${esc(hor(r.horizonte))}</span>`;
      if (expo != null) {
        const ref = r.conocido ? r.pronostico : r.maximo, d = u * (ref - FX.ultimo_dof);
        out += `<tr><td>${h}</td><td>${dia(r.dia)}</td><td class="num">${sin ? '—' : m0(u * r.pronostico)}${r.conocido ? ' <small style="color:var(--muted)">(ya publicado)</small>' : ''}</td><td class="num">${r.conocido || sin ? '—' : m0(u * r.maximo)}</td><td class="num" style="color:${d > 0.5 ? C.bad : d < -0.5 ? C.ok : 'inherit'};font-weight:600">${sin ? '—' : (d > 0.5 ? '+' : d < -0.5 ? '−' : '') + m0(d)}</td></tr>`;
      } else {
        const real = (FX.seguimiento || []).find(x => x.fecha_objetivo === r.fecha_objetivo && x.dof_real != null && x.horizonte === r.horizonte);
        out += r.conocido
          ? `<tr><td>${h}</td><td>${dia(r.dia)}</td><td colspan="3" class="num" style="text-align:center;font-weight:600">${m4(r.pronostico)} <small style="color:var(--muted)">dato ya publicado</small></td><td style="color:var(--muted)">pendiente</td><td style="color:var(--muted)">—</td></tr>`
          : `<tr><td>${h}</td><td>${dia(r.dia)}</td><td class="num">${m2(r.minimo)}</td><td class="num">${m2(r.maximo)}</td><td class="num" style="font-weight:600;color:var(--verde)">${m2(r.pronostico)}</td><td style="color:var(--muted)">pendiente</td><td style="color:var(--muted)">—</td></tr>`;
      }
    }
    return out;
  }
  function tablaSeguimiento(FX) {
    const S = (FX.seguimiento || []).filter(x => x.dof_real != null).slice(-40).reverse();
    if (!S.length) return '<p class="note">Todavía no ha llegado la fecha de ningún pronóstico emitido. Cada día se guardan los de 1, 3, 6 y 12 meses; aquí aparecerán con el DOF real y su variación cuando se cumplan.</p>';
    const f = S.map(x => { const v = x.variacion, c = v >= 0 ? C.ok : C.bad; return `<tr><td><b>${fd(x.fecha_objetivo)}</b> <span style="color:var(--muted)">· ${esc(hor(x.horizonte))}</span></td><td class="num">${m2(x.minimo)}</td><td class="num">${m2(x.maximo)}</td><td class="num">${m2(x.pronostico)}</td><td class="num">${m4(x.dof_real)} <small style="color:${x.dentro_rango ? C.ok : C.bad}">${x.dentro_rango ? '✓ en rango' : '✗ fuera'}</small></td><td class="num" style="color:${c};font-weight:600">${v >= 0 ? '+' : '−'}${m2(Math.abs(v))}</td></tr>`; }).join('');
    return `<div class="tbox" style="max-height:340px"><table><thead><tr><th>Fecha (horizonte)</th><th>Mínimo</th><th>Máximo</th><th>Pronóstico</th><th>DOF real</th><th>Variación</th></tr></thead><tbody>${f}</tbody></table></div><p class="note" style="margin-top:10px">Variación = pronóstico − DOF real. Verde: sobreestimamos el dólar (nos favorece). Rojo: lo subestimamos.</p>`;
  }

  // ---------- vista principal ----------
  function dibujar(box, FX) {
    if (!FX) { box.innerHTML = '<div class="card"><h2>Tipo de cambio</h2><p class="note">Todavía no se ha corrido el proceso diario. Corre «Tipo de cambio diario» en GitHub → Actions.</p></div>'; return; }
    const edad = Math.floor((Date.now() - t(FX.fecha_emision)) / 864e5), ok = edad <= 4;
    const pas = FX.pasado30, dentro = pas.filter(r => r[1] >= r[2] && r[1] <= r[4]).length / pas.length, sob = pas.filter(r => r[3] > r[1]).length / pas.length;
    const mae = pas.reduce((a, r) => a + Math.abs(r[3] - r[1]) / r[1], 0) / pas.length;
    const a = abanico(FX), p = pasado(FX), conocido = FX.filas.find(r => r.conocido && r.dias === Math.max(...FX.filas.filter(x => x.conocido).map(x => x.dias)));
    const alerta = FX.racha_fuera >= 3 ? `<div class="card" style="border-color:${FX.lado === 'arriba' ? C.bad : C.ok}"><b style="color:${FX.lado === 'arriba' ? C.bad : C.ok}">${FX.lado === 'arriba' ? 'Alerta' : 'Ventana a favor'}:</b> el dólar lleva ${FX.racha_fuera} días seguidos ${FX.lado === 'arriba' ? 'por encima' : 'por debajo'} del rango que se dio hace 30 días. ${FX.lado === 'arriba' ? 'El régimen cambió y nos perjudica.' : 'Puede convenir comprar dólares.'}</div>` : '';
    const kpi = (l, v, s) => `<div class="card"><div class="k-label">${l}</div><div class="k-val num">${v}</div><div class="k-sub">${s}</div></div>`;
    box.innerHTML = `
      ${alerta}
      <section class="kpis">
        ${kpi('Último DOF', m4(FX.ultimo_dof), `al ${fd(FX.fecha_emision)} · <b style="color:${ok ? C.ok : C.bad}">${ok ? '● al día' : '● desactualizado (' + edad + ' días)'}</b>`)}
        ${conocido ? kpi('Ya publicado', m4(conocido.pronostico), 'para el ' + fd(conocido.fecha_objetivo)) : ''}
        ${kpi('Dentro del rango (30 d)', (dentro * 100).toFixed(0) + ' %', 'último año · meta ≈ 80 %')}
      </section>
      <div class="card"><h2>¿Dónde puede estar el dólar?</h2>
        <p class="note">Línea sólida: DOF real del último año. A la derecha de «Hoy», la banda es el rango del 80 %: se abre porque la incertidumbre crece. El pronóstico central es casi el último dato: el método no predice dirección; su valor está en el rango.</p>
        <div style="position:relative" id="fx-c1">${a.svg}<div class="fx-tip" style="position:absolute;pointer-events:none;background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:8px 10px;font-size:12px;display:none;line-height:1.5"></div></div></div>
      <div class="card"><h2>Pronósticos vigentes</h2><p class="note">Rango = 80 % de confianza, calibrado con la historia 2012–2026. Para presupuestar conviene mirar el máximo. El DOF de cada día es el FIX de dos días hábiles antes: los dos primeros días ya están publicados.</p>
        <div class="tbox" style="max-height:560px"><table><thead><tr><th>Fecha (horizonte)</th><th>Día</th><th>Mínimo</th><th>Máximo</th><th>Pronóstico</th><th>DOF real</th><th>Variación</th></tr></thead><tbody>${filasTabla(FX, null)}</tbody></table></div></div>
      <div class="card"><h2>Tu exposición en dólares</h2>
        <p class="note">Escribe tu deuda en USD. El monto se queda solo en este navegador: no se guarda en ningún servidor ni se manda por correo.</p>
        <label style="font-size:13px;color:var(--muted)">Deuda en USD&nbsp;<input id="fx-usd" type="number" min="0" step="1000" placeholder="0" style="font-size:15px;padding:6px 8px;border:1px solid var(--line);border-radius:8px;width:160px;background:var(--panel)"></label>
        <div class="tbox" style="max-height:560px;margin:12px -16px 0"><table><thead><tr><th>Fecha de pago (horizonte)</th><th>Día</th><th>Costo en pesos (pronóstico)</th><th>Costo en el máximo del rango</th><th>Riesgo extra vs. pagar hoy</th></tr></thead><tbody id="fx-expo"></tbody></table></div>
        <p class="note" style="margin-top:10px">«Riesgo extra» = lo que costaría de más (rojo) o de menos (verde) frente a pagar hoy al último DOF (${m4(FX.ultimo_dof)}) si el dólar llega al máximo del rango. No es una predicción: es el mal escenario razonable.</p></div>
      <div class="card"><h2>Datos pasados: ¿qué habíamos pronosticado 30 días antes?</h2>
        <section class="kpis" style="margin:8px 0 12px">
          ${kpi('Dólar dentro del rango', (dentro * 100).toFixed(0) + ' %', 'último año')}
          ${kpi('Error promedio', (mae * 100).toFixed(1) + ' %', 'pronóstico vs. DOF real')}
          ${kpi('Veces que sobreestimamos', (sob * 100).toFixed(0) + ' %', 'cerca de 50 % = sin sesgo')}
        </section>
        <div style="position:relative" id="fx-c2">${p.svg}<div class="fx-tip" style="position:absolute;pointer-events:none;background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:8px 10px;font-size:12px;display:none;line-height:1.5"></div></div>
        <p class="note" style="margin-top:8px">Cada día de la banda es el rango que el modelo dio 30 días antes, con datos de ese momento. Tramos en rojo: el dólar salió del rango.</p></div>
      <div class="card"><h2>Seguimiento de pronósticos emitidos</h2>${tablaSeguimiento(FX)}</div>`;
    hover(box.querySelector('#fx-c1'), a); hoverPasado(box.querySelector('#fx-c2'), p);
    const inp = box.querySelector('#fx-usd'), tb = box.querySelector('#fx-expo');
    try { const g = localStorage.getItem('fx_usd'); if (g) inp.value = g; } catch (e) { /* sin almacenamiento */ }
    const pinta = () => { try { localStorage.setItem('fx_usd', inp.value); } catch (e) { /* sin almacenamiento */ } tb.innerHTML = filasTabla(FX, inp.value || 0); };
    inp.addEventListener('input', pinta); pinta();
  }
  window.dibujarFx = dibujar;
})();
