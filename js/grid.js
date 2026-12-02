/* Mô hình lưới W×H: thành phố, vật cản, ma trận khoảng cách + đường đi thực tế */
(function (global) {
  'use strict';

  const GT = global.GT;
  const SQRT2 = Math.SQRT2;
  const DIRS4 = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1]];
  const DIRS8 = DIRS4.concat([
    [1, 1, SQRT2], [1, -1, SQRT2], [-1, 1, SQRT2], [-1, -1, SQRT2]
  ]);

  class MinHeap {
    constructor() {
      this.items = [];
      this.prios = [];
    }
    get size() {
      return this.items.length;
    }
    swap(i, j) {
      const it = this.items;
      const pr = this.prios;
      const ti = it[i]; it[i] = it[j]; it[j] = ti;
      const tp = pr[i]; pr[i] = pr[j]; pr[j] = tp;
    }
    push(item, prio) {
      this.items.push(item);
      this.prios.push(prio);
      let i = this.items.length - 1;
      while (i > 0) {
        const parent = (i - 1) >> 1;
        if (this.prios[parent] <= this.prios[i]) break;
        this.swap(i, parent);
        i = parent;
      }
    }
    pop() {
      if (!this.items.length) return undefined;
      const top = this.items[0];
      const lastItem = this.items.pop();
      const lastPrio = this.prios.pop();
      if (this.items.length) {
        this.items[0] = lastItem;
        this.prios[0] = lastPrio;
        let i = 0;
        const n = this.items.length;
        for (;;) {
          const left = 2 * i + 1;
          const right = left + 1;
          let best = i;
          if (left < n && this.prios[left] < this.prios[best]) best = left;
          if (right < n && this.prios[right] < this.prios[best]) best = right;
          if (best === i) break;
          this.swap(i, best);
          i = best;
        }
      }
      return top;
    }
  }

  class GridModel {
    constructor(opts) {
      opts = opts || {};
      this.w = opts.w || 20;
      this.h = opts.h || 20;
      this.metric = opts.metric === 'manhattan' ? 'manhattan' : 'euclid';
      this.blocked = new Uint8Array(this.w * this.h);
      this.cities = [];
      this.matrix = [];
      this.paths = [];
      this.hasObstacles = false;
      this.totalObstacles = 0;
      this.unreachablePairs = 0;
      this.largestComponentSize = 0;
    }

    idx(x, y) {
      return y * this.w + x;
    }

    inBounds(x, y) {
      return x >= 0 && y >= 0 && x < this.w && y < this.h;
    }

    isBlocked(x, y) {
      return this.blocked[this.idx(x, y)] === 1;
    }

    isCityCell(x, y) {
      const cities = this.cities;
      for (let i = 0; i < cities.length; i++) {
        if (cities[i].x === x && cities[i].y === y) return true;
      }
      return false;
    }

    /* ---------- Sinh bản đồ ---------- */

    generate(opts) {
      opts = opts || {};
      const rng = opts.rng;
      const requested = Math.max(3, Math.round(opts.cityCount || 12));
      const density = GT.clamp(Number(opts.obstacleDensity) || 0, 0, 0.35);

      this.cities = [];
      this.matrix = [];
      this.paths = [];
      this.blocked.fill(0);

      const total = this.w * this.h;
      const target = Math.round(total * density);
      if (target > 0) this._carveObstacles(target, rng);

      let comp = this._largestComponent();
      if (comp.cells.length < 6) {
        this.blocked.fill(0);
        comp = this._largestComponent();
      }

      const maxCities = Math.max(3, Math.min(30, comp.cells.length - 2));
      const n = Math.min(requested, maxCities);
      const cells = this._pickCityCells(comp.cells, n, rng);

      this.cities = cells.map((cell, i) => ({
        id: i,
        x: cell % this.w,
        y: Math.floor(cell / this.w)
      }));

      this.recompute();
      return this;
    }

    _carveObstacles(target, rng) {
      const total = this.w * this.h;
      const goal = Math.min(target, Math.floor(total * 0.35));
      let placed = 0;
      let guard = 0;

      while (placed < goal && guard++ < 1200) {
        const bw = 1 + Math.floor(rng() * Math.min(5, this.w));
        const bh = 1 + Math.floor(rng() * Math.min(5, this.h));
        const x0 = Math.floor(rng() * this.w);
        const y0 = Math.floor(rng() * this.h);

        for (let dy = 0; dy < bh; dy++) {
          for (let dx = 0; dx < bw; dx++) {
            if (placed >= goal) break;
            const x = x0 + dx;
            const y = y0 + dy;
            if (x >= this.w || y >= this.h) continue;
            if (rng() < 0.88) {
              const k = this.idx(x, y);
              if (!this.blocked[k]) {
                this.blocked[k] = 1;
                placed++;
              }
            }
          }
        }
      }
    }

    _largestComponent() {
      const w = this.w;
      const h = this.h;
      const total = w * h;
      const seen = new Uint8Array(total);
      const queue = new Int32Array(total);
      let bestCells = [];
      let bestSize = 0;

      for (let start = 0; start < total; start++) {
        if (seen[start] || this.blocked[start]) continue;

        let head = 0;
        let tail = 0;
        queue[tail++] = start;
        seen[start] = 1;
        const cells = [];

        while (head < tail) {
          const cur = queue[head++];
          cells.push(cur);
          const cx = cur % w;
          const cy = (cur / w) | 0;

          for (let d = 0; d < 4; d++) {
            const nx = cx + DIRS4[d][0];
            const ny = cy + DIRS4[d][1];
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
            const nk = ny * w + nx;
            if (seen[nk] || this.blocked[nk]) continue;
            seen[nk] = 1;
            queue[tail++] = nk;
          }
        }

        if (cells.length > bestSize) {
          bestSize = cells.length;
          bestCells = cells;
        }
      }

      this.largestComponentSize = bestSize;
      return { cells: bestCells, size: bestSize };
    }

    _pickCityCells(componentCells, n, rng) {
      const pool = GT.shuffle(componentCells, rng);
      const chosen = [];
      const w = this.w;

      // Lượt 1: ưu tiên các thành phố cách nhau ít nhất 2 ô để nhìn rõ.
      for (let i = 0; i < pool.length && chosen.length < n; i++) {
        const cell = pool[i];
        const cx = cell % w;
        const cy = (cell / w) | 0;
        let ok = true;
        for (let j = 0; j < chosen.length; j++) {
          const other = chosen[j];
          const ox = other % w;
          const oy = (other / w) | 0;
          const dx = cx - ox;
          const dy = cy - oy;
          if (dx * dx + dy * dy < 4) { ok = false; break; }
        }
        if (ok) chosen.push(cell);
      }

      // Lượt 2: nếu lưới quá chật, lấp thêm ô bất kỳ.
      if (chosen.length < n) {
        for (let i = 0; i < pool.length && chosen.length < n; i++) {
          if (chosen.indexOf(pool[i]) === -1) chosen.push(pool[i]);
        }
      }

      return chosen.slice(0, n);
    }

    /* ---------- Ma trận khoảng cách + đường đi ---------- */

    recompute() {
      const n = this.cities.length;
      this.hasObstacles = false;
      this.totalObstacles = 0;
      for (let i = 0; i < this.blocked.length; i++) {
        if (this.blocked[i]) {
          this.hasObstacles = true;
          this.totalObstacles++;
        }
      }

      this.matrix = [];
      this.paths = [];
      this.unreachablePairs = 0;

      for (let i = 0; i < n; i++) {
        const row = new Array(n).fill(Infinity);
        row[i] = 0;
        this.matrix.push(row);
        const prow = new Array(n).fill(null);
        prow[i] = [this.idx(this.cities[i].x, this.cities[i].y)];
        this.paths.push(prow);
      }

      if (!this.hasObstacles) {
        for (let i = 0; i < n; i++) {
          for (let j = i + 1; j < n; j++) {
            const a = this.cities[i];
            const b = this.cities[j];
            const dx = a.x - b.x;
            const dy = a.y - b.y;
            const d = this.metric === 'euclid'
              ? Math.hypot(dx, dy)
              : Math.abs(dx) + Math.abs(dy);
            this.matrix[i][j] = d;
            this.matrix[j][i] = d;
            this.paths[i][j] = null; // vẽ đường thẳng / chữ L ở renderer
            this.paths[j][i] = null;
          }
        }
        return this;
      }

      const use8 = this.metric === 'euclid';
      for (let i = 0; i < n; i++) {
        const source = this.cities[i];
        const { dist, prev } = this._dijkstra(source, use8);
        for (let j = i + 1; j < n; j++) {
          const target = this.cities[j];
          const targetCell = this.idx(target.x, target.y);
          const d = dist[targetCell];
          this.matrix[i][j] = d;
          this.matrix[j][i] = d;

          if (isFinite(d)) {
            const path = this._reconstruct(prev, targetCell);
            this.paths[i][j] = path;
            this.paths[j][i] = path.slice().reverse();
          } else {
            this.unreachablePairs++;
          }
        }
      }
      return this;
    }

    _dijkstra(startCity, use8) {
      const w = this.w;
      const h = this.h;
      const total = w * h;
      const dist = new Float64Array(total);
      dist.fill(Infinity);
      const prev = new Int32Array(total);
      prev.fill(-1);
      const done = new Uint8Array(total);
      const dirs = use8 ? DIRS8 : DIRS4;

      const start = this.idx(startCity.x, startCity.y);
      dist[start] = 0;
      const heap = new MinHeap();
      heap.push(start, 0);

      while (heap.size) {
        const cur = heap.pop();
        if (done[cur]) continue;
        done[cur] = 1;

        const cx = cur % w;
        const cy = (cur / w) | 0;
        const base = dist[cur];

        for (let d = 0; d < dirs.length; d++) {
          const dx = dirs[d][0];
          const dy = dirs[d][1];
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;

          const nk = ny * w + nx;
          if (this.blocked[nk]) continue;

          // Không cho cắt góc: đi chéo chỉ khi cả hai ô cạnh đều trống.
          if (dx !== 0 && dy !== 0) {
            if (this.blocked[cy * w + nx] || this.blocked[ny * w + cx]) continue;
          }

          const nd = base + dirs[d][2];
          if (nd < dist[nk] - 1e-12) {
            dist[nk] = nd;
            prev[nk] = cur;
            heap.push(nk, nd);
          }
        }
      }

      return { dist, prev };
    }

    _reconstruct(prev, target) {
      const path = [];
      let cur = target;
      let guard = 0;
      while (cur !== -1 && guard++ < this.w * this.h + 5) {
        path.push(cur);
        cur = prev[cur];
      }
      return path.reverse();
    }

    /* ---------- Chỉnh vật cản thủ công ---------- */

    trySetBlocked(x, y, value) {
      if (!this.inBounds(x, y)) return { ok: false, reason: 'outside' };
      if (this.isCityCell(x, y)) return { ok: false, reason: 'city' };

      const k = this.idx(x, y);
      const next = value ? 1 : 0;
      if (this.blocked[k] === next) return { ok: false, reason: 'same' };

      this.blocked[k] = next;
      if (next === 1 && !this.citiesConnected()) {
        this.blocked[k] = 0;
        return { ok: false, reason: 'disconnect' };
      }
      return { ok: true };
    }

    citiesConnected() {
      const cities = this.cities;
      if (cities.length < 2) return true;
      const w = this.w;
      const h = this.h;
      const total = w * h;
      const seen = new Uint8Array(total);
      const queue = new Int32Array(total);
      let head = 0;
      let tail = 0;

      const start = this.idx(cities[0].x, cities[0].y);
      if (this.blocked[start]) return false;
      seen[start] = 1;
      queue[tail++] = start;

      while (head < tail) {
        const cur = queue[head++];
        const cx = cur % w;
        const cy = (cur / w) | 0;
        for (let d = 0; d < 4; d++) {
          const nx = cx + DIRS4[d][0];
          const ny = cy + DIRS4[d][1];
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const nk = ny * w + nx;
          if (seen[nk] || this.blocked[nk]) continue;
          seen[nk] = 1;
          queue[tail++] = nk;
        }
      }

      for (let i = 0; i < cities.length; i++) {
        if (!seen[this.idx(cities[i].x, cities[i].y)]) return false;
      }
      return true;
    }

    clearObstacles() {
      this.blocked.fill(0);
      this.recompute();
      return this;
    }
  }

  GT.GridModel = GridModel;
})(window);
