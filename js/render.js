/* Renderer Canvas 2D cho bản đồ lưới và biểu đồ hội tụ */
(function (global) {
  'use strict';

  const GT = global.GT;
  const MONO = '"Cascadia Code", Consolas, "SFMono-Regular", monospace';

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function samplePolyline(points, frac) {
    if (!points || points.length < 2) return null;
    const lengths = [];
    let total = 0;
    for (let i = 1; i < points.length; i++) {
      const len = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
      lengths.push(len);
      total += len;
    }
    if (total < 1e-9) return null;

    let target = total * frac;
    for (let i = 0; i < lengths.length; i++) {
      if (target <= lengths[i] || i === lengths.length - 1) {
        const t = lengths[i] ? clamp(target / lengths[i], 0, 1) : 0;
        const a = points[i];
        const b = points[i + 1];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        const d = Math.hypot(dx, dy) || 1;
        dx /= d;
        dy /= d;
        return {
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t,
          dx,
          dy
        };
      }
      target -= lengths[i];
    }
    return null;
  }

  class MapRenderer {
    constructor(canvas, tooltip) {
      this.canvas = canvas;
      this.tooltip = tooltip;
      this.wrap = canvas.parentElement;
      this.ctx = canvas.getContext('2d');
      this.dpr = Math.min(2.5, window.devicePixelRatio || 1);
      this.model = null;
      this.lastSnapshot = null;
      this.lastOpts = {};
      this.geom = { cssW: 0, cssH: 0, pad: 0, cell: 0, ox: 0, oy: 0 };
      this.hoverCity = -1;
      this.hoverCell = null;
      this.editMode = false;
      this.painting = false;
      this.paintValue = true;
      this.lastPaintKey = '';

      this.onHover = null;
      this.onPaintCell = null;
      this.onPaintEnd = null;

      this.staticCanvas = document.createElement('canvas');
      this.staticCtx = this.staticCanvas.getContext('2d');

      this._bindEvents();
      this._observeResize();
    }

    _observeResize() {
      if (typeof ResizeObserver !== 'undefined') {
        this._ro = new ResizeObserver(() => this.resize());
        this._ro.observe(this.wrap);
      }
      window.addEventListener('resize', () => this.resize());
    }

    setModel(model) {
      this.model = model;
      this.hoverCity = -1;
      this.hoverCell = null;
      this.lastSnapshot = null;
      this._hideTooltip();
      this.resize();
    }

    setEditMode(on) {
      this.editMode = !!on;
      this.wrap.classList.toggle('editing', this.editMode);
      if (!this.editMode) {
        this.painting = false;
        this.lastPaintKey = '';
      }
      this.canvas.style.cursor = this.editMode ? 'crosshair' : 'default';
      this._paint();
    }

    resize() {
      if (!this.model) return;
      const wrap = this.wrap;
      const cs = getComputedStyle(wrap);
      const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
      const innerW = Math.max(0, wrap.clientWidth - padX);
      if (innerW < 60) return;

      let cssW = innerW;
      let cssH = Math.round(cssW * this.model.h / this.model.w);

      // Giới hạn chiều cao để toàn bộ bản đồ nằm gọn trong tầm nhìn.
      const maxH = Math.max(400, Math.min(820, window.innerHeight * 0.72));
      if (cssH > maxH) {
        const scale = maxH / cssH;
        cssW = Math.round(cssW * scale);
        cssH = maxH;
      }

      this.dpr = Math.min(2.5, window.devicePixelRatio || 1);

      this.canvas.style.width = cssW + 'px';
      this.canvas.style.height = cssH + 'px';
      this.canvas.width = Math.round(cssW * this.dpr);
      this.canvas.height = Math.round(cssH * this.dpr);
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

      this.staticCanvas.width = this.canvas.width;
      this.staticCanvas.height = this.canvas.height;
      this.staticCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

      const pad = clamp(cssW * 0.045, 22, 44);
      const cell = Math.min(
        (cssW - pad * 2) / this.model.w,
        (cssH - pad * 2) / this.model.h
      );
      const ox = (cssW - cell * this.model.w) / 2;
      const oy = (cssH - cell * this.model.h) / 2;

      this.geom = { cssW, cssH, pad, cell, ox, oy };
      this._drawStatic();
      this._paint();
    }

    cellToPx(x, y) {
      const g = this.geom;
      return {
        x: g.ox + (x + 0.5) * g.cell,
        y: g.oy + (y + 0.5) * g.cell
      };
    }

    refreshStatic() {
      this._drawStatic();
      this._paint();
    }

    render(snapshot, opts) {
      this.lastSnapshot = snapshot;
      this.lastOpts = opts || {};
      this._paint();
    }

    /* ================= Lớp tĩnh: nền, lưới, vật cản ================= */
    _drawStatic() {
      if (!this.model) return;
      const ctx = this.staticCtx;
      const m = this.model;
      const g = this.geom;
      if (!g.cssW) return;

      ctx.clearRect(0, 0, g.cssW, g.cssH);

      const bg = ctx.createRadialGradient(
        g.cssW * 0.5, g.cssH * 0.06, 0,
        g.cssW * 0.5, g.cssH * 0.06, g.cssW * 0.85
      );
      bg.addColorStop(0, '#0b1a2b');
      bg.addColorStop(0.55, '#081320');
      bg.addColorStop(1, '#060d17');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, g.cssW, g.cssH);

      const gw = g.cell * m.w;
      const gh = g.cell * m.h;

      ctx.fillStyle = 'rgba(7, 17, 29, .55)';
      ctx.fillRect(g.ox, g.oy, gw, gh);

      // Vật cản
      for (let y = 0; y < m.h; y++) {
        for (let x = 0; x < m.w; x++) {
          if (!m.isBlocked(x, y)) continue;
          const px = g.ox + x * g.cell;
          const py = g.oy + y * g.cell;
          ctx.fillStyle = 'rgba(251, 113, 133, .13)';
          ctx.fillRect(px + 1, py + 1, g.cell - 2, g.cell - 2);
          ctx.strokeStyle = 'rgba(251, 113, 133, .34)';
          ctx.lineWidth = 1;
          ctx.strokeRect(px + 1.5, py + 1.5, g.cell - 3, g.cell - 3);
          ctx.strokeStyle = 'rgba(251, 113, 133, .20)';
          ctx.beginPath();
          ctx.moveTo(px + 3, py + g.cell - 3);
          ctx.lineTo(px + g.cell - 3, py + 3);
          ctx.moveTo(px + 3, py + 3);
          ctx.lineTo(px + g.cell - 3, py + g.cell - 3);
          ctx.stroke();
        }
      }

      // Lưới
      ctx.lineWidth = 1;
      const labelEvery = g.cell >= 22 ? 5 : (g.cell >= 14 ? 10 : 0);
      for (let x = 0; x <= m.w; x++) {
        const px = Math.round(g.ox + x * g.cell) + 0.5;
        const major = x % 5 === 0;
        ctx.strokeStyle = major ? 'rgba(148, 197, 255, .20)' : 'rgba(148, 197, 255, .07)';
        ctx.beginPath();
        ctx.moveTo(px, g.oy);
        ctx.lineTo(px, g.oy + gh);
        ctx.stroke();
      }
      for (let y = 0; y <= m.h; y++) {
        const py = Math.round(g.oy + y * g.cell) + 0.5;
        const major = y % 5 === 0;
        ctx.strokeStyle = major ? 'rgba(148, 197, 255, .20)' : 'rgba(148, 197, 255, .07)';
        ctx.beginPath();
        ctx.moveTo(g.ox, py);
        ctx.lineTo(g.ox + gw, py);
        ctx.stroke();
      }

      // Nhãn tọa độ
      if (labelEvery) {
        ctx.save();
        ctx.font = `${clamp(g.cell * 0.32, 8, 10)}px ${MONO}`;
        ctx.fillStyle = 'rgba(148, 197, 255, .48)';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        for (let x = 0; x < m.w; x += labelEvery) {
          ctx.fillText(String(x), g.ox + (x + 0.5) * g.cell, g.oy - 5);
        }
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        for (let y = 0; y < m.h; y += labelEvery) {
          ctx.fillText(String(y), g.ox - 6, g.oy + (y + 0.5) * g.cell);
        }
        ctx.restore();
      }

      // Viền lưới
      ctx.strokeStyle = 'rgba(94, 234, 212, .30)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(g.ox - 0.5, g.oy - 0.5, gw + 1, gh + 1);
    }

    /* ================= Lớp động: lộ trình, thành phố ================= */
    _paint() {
      if (!this.model || !this.geom.cssW) return;
      const ctx = this.ctx;
      const g = this.geom;
      ctx.clearRect(0, 0, g.cssW, g.cssH);
      ctx.drawImage(this.staticCanvas, 0, 0, g.cssW, g.cssH);

      const snap = this.lastSnapshot;
      if (!snap) return;

      const opts = this.lastOpts || {};
      const tour = snap.tour;

      if (opts.showChords && !this.editMode) {
        this._drawChords(tour);
      }
      this._drawRoute(tour, opts);
      if (opts.showCrossing && !this.editMode) {
        this._drawCrossings(tour);
      }
      this._drawCities(tour);
    }

    _pointsForSegment(i, j) {
      const m = this.model;
      const a = m.cities[i];
      const b = m.cities[j];
      if (!a || !b) return null;

      const path = m.paths[i] ? m.paths[i][j] : null;
      if (path && path.length) {
        const pts = new Array(path.length);
        for (let k = 0; k < path.length; k++) {
          const cell = path[k];
          pts[k] = this.cellToPx(cell % m.w, (cell / m.w) | 0);
        }
        return pts;
      }

      if (m.hasObstacles) return null; // mất kết nối

      const pa = this.cellToPx(a.x, a.y);
      const pb = this.cellToPx(b.x, b.y);

      if (m.metric === 'manhattan') {
        const corner = ((i + j) & 1)
          ? { x: b.x, y: a.y }
          : { x: a.x, y: b.y };
        return [pa, this.cellToPx(corner.x, corner.y), pb];
      }
      return [pa, pb];
    }

    _drawChords(tour) {
      const m = this.model;
      if (!m.hasObstacles && m.metric !== 'manhattan') return;
      const ctx = this.ctx;
      ctx.save();
      ctx.setLineDash([4, 5]);
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(251, 191, 36, .22)';
      ctx.beginPath();
      const n = tour.length;
      for (let i = 0; i < n; i++) {
        const a = m.cities[tour[i]];
        const b = m.cities[tour[(i + 1) % n]];
        const pa = this.cellToPx(a.x, a.y);
        const pb = this.cellToPx(b.x, b.y);
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
      }
      ctx.stroke();
      ctx.restore();
    }

    _drawRoute(tour, opts) {
      const m = this.model;
      const g = this.geom;
      const ctx = this.ctx;
      const n = tour.length;
      if (!n) return;

      const mainPath = new Path2D();
      const missing = [];
      const segments = [];

      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const pts = this._pointsForSegment(tour[i], tour[j]);
        if (!pts) {
          missing.push([tour[i], tour[j]]);
          segments.push(null);
          continue;
        }
        segments.push(pts);
        mainPath.moveTo(pts[0].x, pts[0].y);
        for (let k = 1; k < pts.length; k++) mainPath.lineTo(pts[k].x, pts[k].y);
      }

      const lw = clamp(g.cell * 0.15, 1.6, 4.2);
      const alpha = this.editMode ? 0.30 : 1;

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.globalAlpha = alpha;

      if (!this.editMode) {
        ctx.shadowColor = 'rgba(52, 211, 153, .55)';
        ctx.shadowBlur = clamp(g.cell * 0.55, 6, 16);
      }
      ctx.strokeStyle = 'rgba(52, 211, 153, .92)';
      ctx.lineWidth = lw;
      ctx.stroke(mainPath);

      if (!this.editMode) {
        ctx.shadowBlur = 0;
        ctx.strokeStyle = 'rgba(214, 255, 244, .42)';
        ctx.lineWidth = Math.max(1, lw * 0.34);
        ctx.stroke(mainPath);
      }
      ctx.restore();

      // Đoạn không có đường đi
      if (missing.length) {
        ctx.save();
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = 'rgba(251, 113, 133, .85)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (let k = 0; k < missing.length; k++) {
          const a = m.cities[missing[k][0]];
          const b = m.cities[missing[k][1]];
          const pa = this.cellToPx(a.x, a.y);
          const pb = this.cellToPx(b.x, b.y);
          ctx.moveTo(pa.x, pa.y);
          ctx.lineTo(pb.x, pb.y);
        }
        ctx.stroke();
        ctx.restore();
      }

      // Mũi tên chiều đi
      if (opts.showArrows && !this.editMode) {
        ctx.save();
        ctx.fillStyle = 'rgba(196, 255, 232, .92)';
        const size = clamp(g.cell * 0.22, 3.2, 6.5);
        for (let i = 0; i < segments.length; i++) {
          const pts = segments[i];
          if (!pts) continue;
          const s = samplePolyline(pts, 0.58);
          if (!s) continue;
          const px = -s.dy;
          const py = s.dx;
          const tipX = s.x + s.dx * size * 0.8;
          const tipY = s.y + s.dy * size * 0.8;
          ctx.beginPath();
          ctx.moveTo(tipX, tipY);
          ctx.lineTo(s.x - s.dx * size * 0.3 + px * size * 0.55, s.y - s.dy * size * 0.3 + py * size * 0.55);
          ctx.lineTo(s.x - s.dx * size * 0.3 - px * size * 0.55, s.y - s.dy * size * 0.3 - py * size * 0.55);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }
    }

    _drawCrossings(tour) {
      const points = GT.crossingPoints(this.model.cities, tour);
      if (!points.length) return;
      const ctx = this.ctx;
      const r = clamp(this.geom.cell * 0.15, 2.5, 5);

      ctx.save();
      ctx.fillStyle = 'rgba(251, 113, 133, .18)';
      ctx.strokeStyle = 'rgba(251, 113, 133, .95)';
      ctx.lineWidth = 1.4;
      for (let i = 0; i < points.length; i++) {
        const p = this.cellToPx(points[i].x, points[i].y);
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(p.x - r, p.y - r);
        ctx.lineTo(p.x + r, p.y + r);
        ctx.moveTo(p.x + r, p.y - r);
        ctx.lineTo(p.x - r, p.y + r);
        ctx.stroke();
      }
      ctx.restore();
    }

    _drawCities(tour) {
      const ctx = this.ctx;
      const m = this.model;
      const g = this.geom;
      const startId = tour && tour.length ? tour[0] : -1;
      const baseR = clamp(g.cell * 0.30, 5.5, 13);

      for (let i = 0; i < m.cities.length; i++) {
        const city = m.cities[i];
        const p = this.cellToPx(city.x, city.y);
        const isStart = i === startId;
        const isHover = i === this.hoverCity;
        const r = baseR + (isHover ? 1.5 : 0);

        ctx.save();

        // Quầng sáng
        if (!this.editMode) {
          ctx.shadowColor = isStart ? 'rgba(56, 189, 248, .85)' : 'rgba(251, 191, 36, .55)';
          ctx.shadowBlur = isHover ? 18 : 10;
        }

        // Vòng ngoài
        ctx.beginPath();
        ctx.arc(p.x, p.y, r + (isStart ? 3.2 : 2), 0, Math.PI * 2);
        ctx.strokeStyle = isStart
          ? 'rgba(56, 189, 248, .95)'
          : 'rgba(251, 191, 36, .55)';
        ctx.lineWidth = isStart ? 2 : 1.2;
        ctx.stroke();

        // Thân nút
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fillStyle = isStart ? '#38bdf8' : '#fbbf24';
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = 'rgba(4, 16, 24, .9)';
        ctx.lineWidth = 1.4;
        ctx.stroke();

        if (isHover) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, r + 5, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(255, 255, 255, .5)';
          ctx.lineWidth = 1;
          ctx.stroke();
        }

        // Số hiệu thành phố
        const fs = clamp(r * 1.08, 8, 12);
        ctx.fillStyle = '#04131f';
        ctx.font = `700 ${fs}px ${MONO}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(i + 1), p.x, p.y + 0.4);

        ctx.restore();
      }
    }

    /* ================= Tương tác ================= */
    _bindEvents() {
      this.canvas.addEventListener('pointermove', (e) => this._onPointerMove(e));
      this.canvas.addEventListener('pointerleave', () => this._clearHover());
      this.canvas.addEventListener('pointerdown', (e) => this._onPointerDown(e));
      this.canvas.addEventListener('pointerup', (e) => this._endPaint(e));
      this.canvas.addEventListener('pointercancel', (e) => this._endPaint(e));
      this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    }

    _cellFromEvent(e) {
      const rect = this.canvas.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const g = this.geom;
      const x = Math.floor((px - g.ox) / g.cell);
      const y = Math.floor((py - g.oy) / g.cell);
      if (!this.model || x < 0 || y < 0 || x >= this.model.w || y >= this.model.h) {
        return null;
      }
      return { x, y };
    }

    _cityNear(e) {
      if (!this.model) return -1;
      const rect = this.canvas.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const g = this.geom;
      const baseR = clamp(g.cell * 0.30, 5.5, 13);
      let best = -1;
      let bestD = Infinity;
      for (let i = 0; i < this.model.cities.length; i++) {
        const c = this.model.cities[i];
        const p = this.cellToPx(c.x, c.y);
        const d = Math.hypot(px - p.x, py - p.y);
        if (d < baseR + 6 && d < bestD) {
          bestD = d;
          best = i;
        }
      }
      return best;
    }

    _onPointerMove(e) {
      if (this.painting && this.editMode) {
        this._paintEvent(e);
        return;
      }

      const cell = this._cellFromEvent(e);
      this.hoverCell = cell;

      const cityId = this._cityNear(e);
      if (cityId !== this.hoverCity) {
        this.hoverCity = cityId;
        this._paint();
      }

      if (cityId >= 0) {
        this._showTooltip(e, cityId);
      } else {
        this._hideTooltip();
      }
      if (this.onHover) this.onHover(cityId, cell);
    }

    _showTooltip(e, cityId) {
      const city = this.model.cities[cityId];
      const wrapRect = this.wrap.getBoundingClientRect();
      const isStart = this.lastSnapshot && this.lastSnapshot.tour[0] === cityId;
      this.tooltip.innerHTML =
        `<b>TP #${cityId + 1}</b>` +
        `<span>(x = ${city.x}, y = ${city.y})</span>` +
        (isStart ? '<span>điểm xuất phát (kho)</span>' : '');
      this.tooltip.style.left = (e.clientX - wrapRect.left) + 'px';
      this.tooltip.style.top = (e.clientY - wrapRect.top) + 'px';
      this.tooltip.hidden = false;
    }

    _hideTooltip() {
      if (this.tooltip) this.tooltip.hidden = true;
    }

    _clearHover() {
      const changed = this.hoverCity !== -1;
      this.hoverCity = -1;
      this.hoverCell = null;
      this._hideTooltip();
      if (changed) this._paint();
      if (this.onHover) this.onHover(-1, null);
    }

    _onPointerDown(e) {
      if (!this.editMode) return;
      const cell = this._cellFromEvent(e);
      if (!cell) return;
      if (this.model.isCityCell(cell.x, cell.y)) return;

      const erase = e.button === 2 || e.shiftKey;
      const currentlyBlocked = this.model.isBlocked(cell.x, cell.y);
      this.paintValue = erase ? false : !currentlyBlocked;
      this.painting = true;
      this.lastPaintKey = '';
      if (this.canvas.setPointerCapture) {
        try { this.canvas.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
      }
      this._paintEvent(e);
      e.preventDefault();
    }

    _paintEvent(e) {
      const cell = this._cellFromEvent(e);
      if (!cell) return;
      if (this.model.isCityCell(cell.x, cell.y)) return;
      const key = cell.x + ',' + cell.y;
      if (key === this.lastPaintKey) return;
      this.lastPaintKey = key;
      if (this.onPaintCell) this.onPaintCell(cell.x, cell.y, this.paintValue);
      this._hideTooltip();
    }

    _endPaint() {
      if (!this.painting) return;
      this.painting = false;
      this.lastPaintKey = '';
      if (this.onPaintEnd) this.onPaintEnd();
    }
  }

  /* ================= Biểu đồ hội tụ ================= */
  class ChartRenderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.dpr = Math.min(2.5, window.devicePixelRatio || 1);
    }

    draw(history, viewIndex, maxIter) {
      const rect = this.canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const cssW = rect.width;
      const cssH = rect.height;
      const dpr = Math.min(2.5, window.devicePixelRatio || 1);

      if (
        this.canvas.width !== Math.round(cssW * dpr) ||
        this.canvas.height !== Math.round(cssH * dpr)
      ) {
        this.canvas.width = Math.round(cssW * dpr);
        this.canvas.height = Math.round(cssH * dpr);
      }
      const ctx = this.ctx;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);

      const padL = 38;
      const padR = 34;
      const padT = 10;
      const padB = 20;
      const plotW = cssW - padL - padR;
      const plotH = cssH - padT - padB;
      if (plotW <= 10 || plotH <= 10) return;

      const finite = [];
      for (let i = 0; i < history.length; i++) {
        if (isFinite(history[i].len)) finite.push(history[i].len);
      }

      if (!finite.length) {
        ctx.fillStyle = 'rgba(139, 161, 185, .75)';
        ctx.font = `11px ${MONO}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('Không có lộ trình hợp lệ — hãy xóa vật cản chặn đường', cssW / 2, cssH / 2);
        return;
      }

      let minLen = Math.min.apply(null, finite);
      let maxLen = Math.max.apply(null, finite);
      if (maxLen - minLen < 1e-6) {
        maxLen += 1;
        minLen = Math.max(0, minLen - 1);
      }
      const span = maxLen - minLen;
      minLen = Math.max(0, minLen - span * 0.12);
      maxLen += span * 0.12;

      const maxIterSafe = Math.max(1, maxIter || history[history.length - 1].iter || 1);
      const maxCross = Math.max(
        1,
        history.reduce((acc, s) => Math.max(acc, s.crossings), 0)
      );

      const xOf = (iter) => padL + (iter / maxIterSafe) * plotW;
      const yOf = (len) => padT + (1 - (len - minLen) / (maxLen - minLen)) * plotH;
      const yCross = (c) => padT + (1 - c / maxCross) * plotH;

      // Lưới ngang + nhãn trục trái
      ctx.save();
      ctx.font = `9px ${MONO}`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 1;
      for (let k = 0; k <= 4; k++) {
        const v = minLen + (maxLen - minLen) * (k / 4);
        const y = yOf(v);
        ctx.strokeStyle = 'rgba(148, 197, 255, .09)';
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + plotW, y);
        ctx.stroke();
        ctx.fillStyle = 'rgba(139, 161, 185, .68)';
        ctx.fillText(v.toFixed(1), padL - 6, y);
      }

      // Nhãn trục phải (giao cắt)
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(251, 113, 133, .72)';
      ctx.fillText(String(maxCross), padL + plotW + 6, padT);
      ctx.fillText('0', padL + plotW + 6, padT + plotH);

      // Trục X
      ctx.fillStyle = 'rgba(139, 161, 185, .62)';
      ctx.textAlign = 'left';
      ctx.fillText('0', padL, cssH - 5);
      ctx.textAlign = 'right';
      ctx.fillText(String(maxIterSafe), padL + plotW, cssH - 5);
      ctx.restore();

      // Vùng tô dưới đường gBest
      ctx.save();
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < history.length; i++) {
        const s = history[i];
        if (!isFinite(s.len)) continue;
        const x = xOf(s.iter);
        const y = yOf(s.len);
        if (!started) {
          ctx.moveTo(x, padT + plotH);
          ctx.lineTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      if (started) {
        ctx.lineTo(xOf(history[history.length - 1].iter), padT + plotH);
        ctx.closePath();
        const grad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
        grad.addColorStop(0, 'rgba(52, 211, 153, .24)');
        grad.addColorStop(1, 'rgba(52, 211, 153, 0)');
        ctx.fillStyle = grad;
        ctx.fill();
      }
      ctx.restore();

      // Đường gBest
      ctx.save();
      ctx.strokeStyle = 'rgba(52, 211, 153, .95)';
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      started = false;
      for (let i = 0; i < history.length; i++) {
        const s = history[i];
        if (!isFinite(s.len)) continue;
        const x = xOf(s.iter);
        const y = yOf(s.len);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
      ctx.restore();

      // Đường giao cắt (trục phải)
      ctx.save();
      ctx.setLineDash([3, 4]);
      ctx.strokeStyle = 'rgba(251, 113, 133, .62)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let i = 0; i < history.length; i++) {
        const s = history[i];
        const x = xOf(s.iter);
        const y = yCross(s.crossings);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();

      // Marker vòng hiện tại
      const current = history[clamp(viewIndex, 0, history.length - 1)];
      if (current) {
        const x = xOf(current.iter);
        ctx.save();
        ctx.strokeStyle = 'rgba(56, 189, 248, .45)';
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 3]);
        ctx.beginPath();
        ctx.moveTo(x, padT);
        ctx.lineTo(x, padT + plotH);
        ctx.stroke();
        ctx.restore();

        if (isFinite(current.len)) {
          ctx.save();
          ctx.fillStyle = '#a7f3d0';
          ctx.shadowColor = 'rgba(52, 211, 153, .9)';
          ctx.shadowBlur = 8;
          ctx.beginPath();
          ctx.arc(x, yOf(current.len), 3, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        ctx.save();
        ctx.fillStyle = 'rgba(251, 113, 133, .9)';
        ctx.beginPath();
        ctx.arc(x, yCross(current.crossings), 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  GT.MapRenderer = MapRenderer;
  GT.ChartRenderer = ChartRenderer;
})(window);
