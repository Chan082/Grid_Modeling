/* Điều khiển ứng dụng: dựng lưới, chạy PSO, animation & tương tác */
(function (global) {
  'use strict';

  const GT = global.GT;
  const $ = (id) => document.getElementById(id);

  const state = {
    model: null,
    pso: null,
    renderer: null,
    chart: null,
    playing: false,
    followLive: true,
    viewIndex: 0,
    speed: 40,
    showArrows: true,
    showChords: true,
    showCrossing: true,
    editMode: false,
    pendingRecalc: false,
    raf: 0,
    lastTs: 0,
    acc: 0,
    seed: 'grid-4',
    psoSeed: ''
  };

  const ui = {
    gridW: $('gridW'),
    gridH: $('gridH'),
    cityCount: $('cityCount'),
    obstacleDensity: $('obstacleDensity'),
    metric: $('metric'),
    seed: $('seed'),
    particles: $('particles'),
    maxIter: $('maxIter'),
    w: $('w'),
    c1: $('c1'),
    c2: $('c2'),
    twoOpt: $('twoOpt'),
    speed: $('speed'),
    showArrows: $('showArrows'),
    showChords: $('showChords'),
    showCrossing: $('showCrossing'),
    followLive: $('followLive'),
    timeline: $('timeline'),
    btnPlay: $('btnPlay'),
    btnEdit: $('btnEditObstacles'),
    seedPill: $('seedPill'),
    connPill: $('connPill'),
    gridLabel: $('gridLabel'),
    mapSub: $('mapSub'),
    statusLine: $('statusLine'),
    cellReadout: $('cellReadout'),
    warnBanner: $('warnBanner'),
    statIter: $('statIter'),
    statPhase: $('statPhase'),
    statBest: $('statBest'),
    statMetric: $('statMetric'),
    statImprove: $('statImprove'),
    statInitial: $('statInitial'),
    statCross: $('statCross'),
    statCrossNote: $('statCrossNote'),
    chartMeta: $('chartMeta'),
    timelineMeta: $('timelineMeta'),
    timelineNow: $('timelineNow'),
    timelineEnd: $('timelineEnd'),
    wVal: $('wVal'),
    c1Val: $('c1Val'),
    c2Val: $('c2Val'),
    speedVal: $('speedVal')
  };

  const metricName = (metric) => (metric === 'manhattan' ? 'Manhattan' : 'Euclid');

  function setStatus(text, tone) {
    ui.statusLine.textContent = text;
    ui.statusLine.style.color =
      tone === 'warn' ? '#fecdd3' : tone === 'ok' ? '#a7f3d0' : '';
  }

  function asInt(el, fallback, lo, hi) {
    const parsed = parseInt(el.value, 10);
    const value = Number.isFinite(parsed) ? parsed : fallback;
    return GT.clamp(value, lo, hi);
  }

  function readGridParams() {
    const params = {
      w: asInt(ui.gridW, 20, 8, 40),
      h: asInt(ui.gridH, 20, 8, 40),
      cityCount: asInt(ui.cityCount, 14, 4, 30),
      density: asInt(ui.obstacleDensity, 12, 0, 35),
      metric: ui.metric.value === 'manhattan' ? 'manhattan' : 'euclid',
      seed: (ui.seed.value || '').trim() || 'grid-4'
    };
    ui.gridW.value = params.w;
    ui.gridH.value = params.h;
    ui.cityCount.value = params.cityCount;
    ui.obstacleDensity.value = params.density;
    ui.seed.value = params.seed;
    return params;
  }

  function readPsoParams() {
    const params = {
      particles: asInt(ui.particles, 30, 6, 80),
      maxIter: asInt(ui.maxIter, 400, 50, 2000),
      w: GT.clamp(parseFloat(ui.w.value) || 0, 0, 0.99),
      c1: GT.clamp(parseFloat(ui.c1.value) || 0, 0, 4),
      c2: GT.clamp(parseFloat(ui.c2.value) || 0, 0, 4),
      twoOpt: ui.twoOpt.checked
    };
    ui.particles.value = params.particles;
    ui.maxIter.value = params.maxIter;
    return params;
  }

  function updateSliderLabels() {
    ui.wVal.textContent = Number(ui.w.value).toFixed(2);
    ui.c1Val.textContent = Number(ui.c1.value).toFixed(2);
    ui.c2Val.textContent = Number(ui.c2.value).toFixed(2);
    ui.speedVal.textContent = ui.speed.value;
    state.speed = Number(ui.speed.value) || 40;
  }

  function updatePlayButton() {
    ui.btnPlay.textContent = state.playing ? '⏸ Tạm dừng' : '▶ Chạy';
    ui.btnPlay.setAttribute('aria-pressed', String(state.playing));
  }

  /* ================= Dựng thế giới ================= */
  function buildWorld(options) {
    options = options || {};
    pause();

    const params = readGridParams();
    if (options.newSeed) {
      params.seed = Math.random().toString(36).slice(2, 8);
      ui.seed.value = params.seed;
    }
    state.seed = params.seed;

    const rng = GT.makeRng(`map|${params.seed}|${params.w}x${params.h}`);
    const model = new GT.GridModel({ w: params.w, h: params.h, metric: params.metric });
    model.generate({
      cityCount: params.cityCount,
      obstacleDensity: params.density / 100,
      rng
    });

    if (model.cities.length < params.cityCount) {
      ui.cityCount.value = model.cities.length;
    }

    state.model = model;
    state.psoSeed = `pso|${params.seed}|${params.w}x${params.h}|${params.metric}|${model.cities.length}`;
    state.viewIndex = 0;
    state.followLive = true;
    state.pendingRecalc = false;
    ui.followLive.checked = true;

    if (state.editMode) {
      state.editMode = false;
      ui.btnEdit.setAttribute('aria-pressed', 'false');
      state.renderer.setEditMode(false);
    }

    state.renderer.setModel(model);
    resetRun(false);
    updateMeta();
    setStatus('Lưới đã sẵn sàng — nhấn ▶ Chạy để xem PSO hội tụ.', 'ok');
    if (state.pso && state.pso.history[0].len === Infinity) {
      setStatus('Lưới hiện không có chu trình hợp lệ — hãy xóa bớt vật cản.', 'warn');
    }
  }

  function resetRun(withStatus) {
    pause();
    if (!state.model) return;

    state.pso = new GT.PSO(state.model, readPsoParams(), GT.makeRng(state.psoSeed));
    state.viewIndex = state.pso.history.length - 1;
    state.followLive = true;
    state.acc = 0;
    ui.followLive.checked = true;
    updateMeta();
    renderAll();
    updatePlayButton();
    if (withStatus !== false) {
      setStatus('Đã khởi tạo lại quần thể PSO từ vòng 0.');
    }
  }

  /* ================= Vòng lặp animation ================= */
  function play() {
    if (!state.pso) return;
    if (state.pso.iter >= state.pso.opts.maxIter) {
      resetRun(false);
    }
    if (state.playing) return;

    state.playing = true;
    state.followLive = true;
    ui.followLive.checked = true;
    state.viewIndex = state.pso.history.length - 1;
    state.lastTs = 0;
    state.acc = 0;
    updatePlayButton();
    setStatus('Đang chạy PSO — lộ trình gBest đang được tối ưu…');
    state.raf = requestAnimationFrame(tick);
  }

  function pause() {
    state.playing = false;
    if (state.raf) cancelAnimationFrame(state.raf);
    state.raf = 0;
    state.lastTs = 0;
    state.acc = 0;
    updatePlayButton();
  }

  function togglePlay() {
    if (state.playing) {
      pause();
      renderAll();
      setStatus('Đã tạm dừng. Nhấn ▶ Chạy để tiếp tục.');
    } else {
      play();
    }
  }

  function tick(ts) {
    if (!state.playing || !state.pso) return;

    if (!state.lastTs) state.lastTs = ts;
    const dt = Math.min(0.25, (ts - state.lastTs) / 1000);
    state.lastTs = ts;

    const maxIter = state.pso.opts.maxIter;
    const remaining = maxIter - state.pso.iter;
    if (remaining <= 0) {
      finishRun();
      return;
    }

    state.acc += state.speed * dt;
    let steps = Math.floor(state.acc);
    if (steps > 0) state.acc -= steps;
    steps = Math.min(steps, remaining, 60);

    let done = 0;
    const started = performance.now();
    while (done < steps) {
      if (!state.pso.step()) break;
      done++;
      if ((done & 7) === 0 && performance.now() - started > 14) break;
    }

    if (done > 0) {
      state.viewIndex = state.pso.history.length - 1;
      state.followLive = true;
      renderAll();
    }

    if (state.pso.iter >= maxIter) {
      finishRun();
      return;
    }
    state.raf = requestAnimationFrame(tick);
  }

  function finishRun() {
    pause();
    state.followLive = true;
    state.viewIndex = state.pso.history.length - 1;
    renderAll();
    setStatus(
      `Hoàn tất sau ${state.pso.iter} vòng · gBest = ${GT.formatDistance(state.pso.gbestLen)} ô · ${state.pso.history[state.pso.history.length - 1].crossings} giao cắt.`,
      'ok'
    );
  }

  function stepOnce() {
    if (!state.pso) return;
    pause();
    if (state.pso.iter >= state.pso.opts.maxIter) {
      setStatus('Đã ở vòng cuối — nhấn ↺ Chạy lại để bắt đầu lại.', 'warn');
      renderAll();
      return;
    }
    state.pso.step();
    state.viewIndex = state.pso.history.length - 1;
    state.followLive = true;
    ui.followLive.checked = true;
    renderAll();
    setStatus(`Bước tới vòng ${state.pso.iter} · gBest = ${GT.formatDistance(state.pso.gbestLen)} ô.`);
    if (state.pso.iter >= state.pso.opts.maxIter) finishRun();
  }

  /* ================= Render & số liệu ================= */
  function currentSnapshot() {
    if (!state.pso) return null;
    const history = state.pso.history;
    const idx = GT.clamp(state.viewIndex, 0, history.length - 1);
    return history[idx];
  }

  function renderAll() {
    if (!state.model || !state.pso) return;
    const snap = currentSnapshot();
    if (!snap) return;

    state.renderer.render(snap, {
      showArrows: state.showArrows,
      showChords: state.showChords,
      showCrossing: state.showCrossing
    });
    state.chart.draw(state.pso.history, state.viewIndex, state.pso.opts.maxIter);
    updateStats(snap);
    updateTimeline(snap);
    updateMeta();
  }

  function updateStats(snap) {
    const pso = state.pso;
    const history = pso.history;
    const initial = history[0];
    const maxIter = pso.opts.maxIter;

    ui.statIter.textContent = `${snap.iter} / ${maxIter}`;

    let phase = 'tạm dừng';
    if (snap.iter === 0) phase = 'khởi tạo';
    if (state.playing) phase = 'đang tối ưu…';
    else if (snap.iter >= maxIter) phase = 'hoàn tất';
    else if (state.viewIndex < history.length - 1) phase = 'đang tua';
    ui.statPhase.textContent = phase;

    ui.statBest.textContent = GT.formatDistance(snap.len);
    ui.statMetric.textContent = state.model.hasObstacles
      ? `${metricName(state.model.metric)} · tránh vật cản`
      : `${metricName(state.model.metric)} · đơn vị ô`;

    if (isFinite(initial.len) && initial.len > 0 && isFinite(snap.len)) {
      const gain = (1 - snap.len / initial.len) * 100;
      ui.statImprove.textContent = `${gain.toFixed(1)}%`;
    } else {
      ui.statImprove.textContent = '—';
    }
    ui.statInitial.textContent = `ban đầu ${GT.formatDistance(initial.len)} ô`;

    ui.statCross.textContent = String(snap.crossings);
    ui.statCrossNote.textContent = `khởi tạo ${initial.crossings} · theo dây cung`;

    ui.chartMeta.textContent = `vòng ${snap.iter} · gBest ${GT.formatDistance(snap.len)}`;
  }

  function updateTimeline(snap) {
    const history = state.pso.history;
    const lastIndex = history.length - 1;
    const lastIter = state.pso.iter;

    ui.timeline.max = String(lastIndex);
    ui.timeline.value = String(GT.clamp(state.viewIndex, 0, lastIndex));
    ui.timelineMeta.textContent = `${snap.iter} / ${lastIter}`;
    ui.timelineNow.textContent = `vòng ${snap.iter}`;
    ui.timelineEnd.textContent = `vòng ${lastIter} · gBest`;
    if (ui.followLive.checked !== state.followLive) {
      ui.followLive.checked = state.followLive;
    }
  }

  function updateMeta() {
    const model = state.model;
    if (!model) return;

    ui.seedPill.textContent = `seed: ${state.seed}`;
    ui.gridLabel.textContent = `${model.w} × ${model.h}`;
    ui.mapSub.textContent =
      `${model.cities.length} thành phố · ${model.totalObstacles} ô cấm · ${metricName(model.metric)}`;

    const bad = model.unreachablePairs > 0;
    ui.connPill.classList.toggle('pill-ok', !bad);
    ui.connPill.classList.toggle('pill-bad', bad);
    ui.connPill.textContent = bad
      ? `⚠ ${model.unreachablePairs} cặp bị chặn`
      : '✓ Liên thông';

    if (bad) {
      ui.warnBanner.hidden = false;
      ui.warnBanner.textContent =
        `Có ${model.unreachablePairs} cặp thành phố không có đường đi do vật cản. Hãy xóa bớt vật cản (nút “Xóa vật cản”) hoặc tạo lưới mới.`;
    } else {
      ui.warnBanner.hidden = true;
    }
  }

  /* ================= Tương tác bản đồ ================= */
  function onPaintCell(x, y, value) {
    if (!state.editMode || !state.model) return;
    const model = state.model;
    const res = model.trySetBlocked(x, y, value);

    if (res.ok) {
      state.pendingRecalc = true;
      state.renderer.refreshStatic();
      setStatus('Đã cập nhật vật cản — nhả chuột để tính lại ma trận và PSO.');
    } else if (res.reason === 'disconnect') {
      setStatus('Không thể chặn ô này: sẽ cô lập một thành phố.', 'warn');
    } else if (res.reason === 'city') {
      setStatus('Không thể đặt vật cản lên ô có thành phố.', 'warn');
    }
  }

  function onPaintEnd() {
    if (!state.pendingRecalc || !state.model) return;
    state.pendingRecalc = false;
    state.model.recompute();
    state.renderer.refreshStatic();
    resetRun(false);
    updateMeta();
    setStatus('Đã tính lại ma trận khoảng cách và khởi tạo lại PSO cho bản đồ mới.', 'ok');
  }

  function setEditMode(on) {
    state.editMode = !!on;
    ui.btnEdit.setAttribute('aria-pressed', String(state.editMode));
    state.renderer.setEditMode(state.editMode);
    if (state.editMode) {
      pause();
      renderAll();
      setStatus('Chế độ sửa vật cản: kéo chuột để thêm; Shift + kéo hoặc chuột phải để xóa.');
    } else {
      setStatus('Đã thoát chế độ sửa vật cản.');
    }
  }

  /* ================= Xuất dữ liệu ================= */
  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function exportPng() {
    const snap = currentSnapshot();
    if (!snap) return;
    const canvas = state.renderer.canvas;
    const name = `grid-tsp-${state.seed}-vong-${snap.iter}.png`;

    if (canvas.toBlob) {
      canvas.toBlob((blob) => {
        if (blob) downloadBlob(blob, name);
        else setStatus('Không thể xuất PNG từ trình duyệt này.', 'warn');
      }, 'image/png');
    } else {
      setStatus('Trình duyệt không hỗ trợ xuất PNG.', 'warn');
    }
  }

  function exportCsv() {
    const snap = currentSnapshot();
    if (!snap || !state.model) return;

    const lines = [];
    lines.push('vong_lap,khoang_cach_gbest,so_giao_cat');
    for (let i = 0; i < state.pso.history.length; i++) {
      const s = state.pso.history[i];
      lines.push(`${s.iter},${isFinite(s.len) ? s.len.toFixed(4) : ''},${s.crossings}`);
    }
    lines.push('');
    lines.push('thu_tu,thanh_pho,x,y');
    for (let k = 0; k < snap.tour.length; k++) {
      const cityId = snap.tour[k];
      const city = state.model.cities[cityId];
      lines.push(`${k + 1},${cityId + 1},${city.x},${city.y}`);
    }

    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    downloadBlob(blob, `grid-tsp-${state.seed}-vong-${snap.iter}.csv`);
    setStatus('Đã xuất CSV: lịch sử hội tụ + thứ tự thành phố của lộ trình đang xem.');
  }

  /* ================= Gắn sự kiện ================= */
  function bindEvents() {
    $('btnRebuild').addEventListener('click', () => {
      buildWorld();
      setStatus('Đã tạo lưới theo tham số hiện tại.', 'ok');
    });

    $('btnRandom').addEventListener('click', () => {
      buildWorld({ newSeed: true });
      setStatus(`Đã tạo lưới ngẫu nhiên với seed “${state.seed}”.`, 'ok');
    });

    ['gridW', 'gridH', 'cityCount', 'obstacleDensity', 'metric', 'seed'].forEach((id) => {
      $(id).addEventListener('change', () => buildWorld());
    });

    ['particles', 'maxIter', 'twoOpt'].forEach((id) => {
      $(id).addEventListener('change', () => {
        resetRun(false);
        setStatus('Đã áp dụng tham số PSO — quần thể được khởi tạo lại từ vòng 0.');
      });
    });

    ['w', 'c1', 'c2'].forEach((id) => {
      $(id).addEventListener('input', updateSliderLabels);
      $(id).addEventListener('change', () => {
        resetRun(false);
        setStatus('Đã cập nhật hệ số PSO — chạy lại từ vòng 0 để so sánh.');
      });
    });

    ui.speed.addEventListener('input', () => {
      updateSliderLabels();
    });

    ui.showArrows.addEventListener('change', () => {
      state.showArrows = ui.showArrows.checked;
      renderAll();
    });
    ui.showChords.addEventListener('change', () => {
      state.showChords = ui.showChords.checked;
      renderAll();
    });
    ui.showCrossing.addEventListener('change', () => {
      state.showCrossing = ui.showCrossing.checked;
      renderAll();
    });

    $('btnPlay').addEventListener('click', togglePlay);
    $('btnStep').addEventListener('click', stepOnce);
    $('btnReset').addEventListener('click', () => {
      resetRun();
      setStatus('Đã chạy lại PSO từ vòng 0 với cùng bản đồ và seed.', 'ok');
    });

    $('btnPng').addEventListener('click', exportPng);
    $('btnCsv').addEventListener('click', exportCsv);

    $('btnEditObstacles').addEventListener('click', () => setEditMode(!state.editMode));

    $('btnClearObstacles').addEventListener('click', () => {
      if (!state.model) return;
      state.model.clearObstacles();
      state.renderer.refreshStatic();
      resetRun(false);
      updateMeta();
      setStatus('Đã xóa toàn bộ vật cản — ma trận khoảng cách được tính lại.', 'ok');
    });

    ui.timeline.addEventListener('input', () => {
      if (!state.pso) return;
      pause();
      const idx = GT.clamp(parseInt(ui.timeline.value, 10) || 0, 0, state.pso.history.length - 1);
      state.viewIndex = idx;
      state.followLive = idx === state.pso.history.length - 1;
      ui.followLive.checked = state.followLive;
      renderAll();
      const snap = currentSnapshot();
      setStatus(`Đang xem lại vòng ${snap.iter} · gBest = ${GT.formatDistance(snap.len)} ô · ${snap.crossings} giao cắt.`);
    });

    ui.followLive.addEventListener('change', () => {
      state.followLive = ui.followLive.checked;
      if (state.followLive && state.pso) {
        state.viewIndex = state.pso.history.length - 1;
        renderAll();
      }
    });

    state.renderer.onHover = (cityId, cell) => {
      if (cityId >= 0 && state.model) {
        const c = state.model.cities[cityId];
        ui.cellReadout.textContent = `TP #${cityId + 1} · (${c.x}, ${c.y})`;
      } else if (cell) {
        ui.cellReadout.textContent = `ô (${cell.x}, ${cell.y})`;
      } else {
        ui.cellReadout.textContent = 'ô —';
      }
    };

    state.renderer.onPaintCell = onPaintCell;
    state.renderer.onPaintEnd = onPaintEnd;

    document.addEventListener('keydown', (e) => {
      const tag = (e.target && e.target.tagName) || '';
      if (/INPUT|SELECT|TEXTAREA|BUTTON|A/.test(tag)) return;
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        stepOnce();
      }
    });

    let resizeRaf = 0;
    window.addEventListener('resize', () => {
      cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        if (state.pso) renderAll();
      });
    });
  }

  /* ================= Khởi động ================= */
  function init() {
    state.chart = new GT.ChartRenderer($('chart'));
    state.renderer = new GT.MapRenderer($('map'), $('mapTooltip'));

    state.showArrows = ui.showArrows.checked;
    state.showChords = ui.showChords.checked;
    state.showCrossing = ui.showCrossing.checked;

    updateSliderLabels();
    updatePlayButton();
    bindEvents();
    buildWorld();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);
