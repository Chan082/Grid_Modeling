/* PSO rời rạc cho TSP (hoán vị + chuỗi swap) kết hợp tinh chỉnh 2-opt */
(function (global) {
  'use strict';

  const GT = global.GT;

  function tourLength(matrix, tour) {
    const n = tour.length;
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const a = tour[i];
      const b = tour[(i + 1) % n];
      const d = matrix[a][b];
      if (!isFinite(d)) return Infinity;
      sum += d;
    }
    return sum;
  }

  function randomTour(n, rng) {
    const arr = new Array(n);
    for (let i = 0; i < n; i++) arr[i] = i;
    return GT.shuffle(arr, rng);
  }

  /* Chuẩn hoá chu trình: xoay để thành phố 0 đứng đầu và chọn chiều
     cố định (phần tử thứ hai nhỏ hơn phần tử cuối). Giúp nút "kho/xuất
     phát" và chiều mũi tên không nhảy giữa các vòng. */
  function canonicalTour(tour) {
    const n = tour.length;
    if (n < 2) return tour.slice();
    const k = tour.indexOf(0);
    const t = new Array(n);
    for (let i = 0; i < n; i++) t[i] = tour[(k + i) % n];
    if (t[1] > t[n - 1]) {
      for (let i = 1, j = n - 1; i < j; i++, j--) {
        const tmp = t[i];
        t[i] = t[j];
        t[j] = tmp;
      }
    }
    return t;
  }

  function applyOps(tour, ops) {
    const t = tour.slice();
    for (let k = 0; k < ops.length; k++) {
      const i = ops[k][0];
      const j = ops[k][1];
      const tmp = t[i];
      t[i] = t[j];
      t[j] = tmp;
    }
    return t;
  }

  /* Chuỗi swap biến `from` thành `to` (hoán vị). */
  function swapDiff(from, to) {
    const a = from.slice();
    const ops = [];
    const n = a.length;
    for (let i = 0; i < n; i++) {
      if (a[i] !== to[i]) {
        let j = i + 1;
        while (j < n && a[j] !== to[i]) j++;
        if (j < n) {
          const tmp = a[i];
          a[i] = a[j];
          a[j] = tmp;
          ops.push([i, j]);
        }
      }
    }
    return ops;
  }

  /* 2-opt giới hạn: chỉ sửa tối đa `maxMoves` cặp cạnh mỗi lần gọi.
     Nhờ vậy lộ trình tiến hoá dần thay vì nhảy thẳng tới cục bộ tối ưu. */
  function limitedTwoOpt(matrix, tour, maxMoves) {
    const n = tour.length;
    const t = tour.slice();
    let len = tourLength(matrix, t);
    if (!isFinite(len)) return { tour: t, len, moves: 0 };

    let moves = 0;
    const limit = Math.max(1, maxMoves || 1);

    outer:
    for (let i = 0; i < n - 1; i++) {
      for (let j = i + 2; j < n; j++) {
        if (i === 0 && j === n - 1) continue;
        const a = t[i];
        const b = t[(i + 1) % n];
        const c = t[j];
        const d = t[(j + 1) % n];
        const delta = matrix[a][c] + matrix[b][d] - matrix[a][b] - matrix[c][d];
        if (isFinite(delta) && delta < -1e-9) {
          let lo = i + 1;
          let hi = j;
          while (lo < hi) {
            const tmp = t[lo];
            t[lo] = t[hi];
            t[hi] = tmp;
            lo++;
            hi--;
          }
          len += delta;
          moves++;
          if (moves >= limit) break outer;
        }
      }
    }
    return { tour: t, len, moves };
  }

  function segmentCrossPoint(a, b, c, d) {
    const rx = b.x - a.x;
    const ry = b.y - a.y;
    const sx = d.x - c.x;
    const sy = d.y - c.y;
    const denom = rx * sy - ry * sx;
    if (Math.abs(denom) < 1e-12) return null;

    const qpx = c.x - a.x;
    const qpy = c.y - a.y;
    const t = (qpx * sy - qpy * sx) / denom;
    const u = (qpx * ry - qpy * rx) / denom;
    const eps = 1e-9;

    if (t > eps && t < 1 - eps && u > eps && u < 1 - eps) {
      return { x: a.x + t * rx, y: a.y + t * ry };
    }
    return null;
  }

  /* Các giao điểm thực sự giữa những dây cung nối tâm thành phố. */
  function crossingPoints(cities, tour) {
    const n = tour.length;
    const points = [];
    if (n < 4) return points;

    for (let i = 0; i < n; i++) {
      const a = cities[tour[i]];
      const b = cities[tour[(i + 1) % n]];
      for (let j = i + 1; j < n; j++) {
        if (j === i || j === (i + 1) % n || (j + 1) % n === i) continue;
        const c = cities[tour[j]];
        const d = cities[tour[(j + 1) % n]];
        const p = segmentCrossPoint(a, b, c, d);
        if (p) points.push(p);
      }
    }
    return points;
  }

  function countCrossings(cities, tour) {
    return crossingPoints(cities, tour).length;
  }

  class PSO {
    constructor(model, opts, rng) {
      opts = opts || {};
      this.model = model;
      this.matrix = model.matrix;
      this.cities = model.cities;
      this.n = model.cities.length;
      this.rng = rng || Math.random;

      this.opts = {
        particles: GT.clamp(Math.round(opts.particles || 30), 6, 80),
        maxIter: GT.clamp(Math.round(opts.maxIter || 400), 10, 5000),
        w: GT.clamp(Number(opts.w), 0, 0.99),
        c1: GT.clamp(Number(opts.c1), 0, 4),
        c2: GT.clamp(Number(opts.c2), 0, 4),
        twoOpt: opts.twoOpt !== false,
        mutation: opts.mutation == null ? 0.1 : GT.clamp(Number(opts.mutation), 0, 0.5)
      };
      if (!isFinite(this.opts.w)) this.opts.w = 0.72;
      if (!isFinite(this.opts.c1)) this.opts.c1 = 1.5;
      if (!isFinite(this.opts.c2)) this.opts.c2 = 1.6;

      // Rải ngân sách 2-opt đều trên toàn bộ số vòng để animation thể hiện
      // quá trình tiến hoá thay vì tối ưu xong ngay 2-3 vòng đầu.
      const autoEvery = Math.max(2, Math.round(this.opts.maxIter / 40));
      this.opts.optEvery = opts.optEvery == null
        ? autoEvery
        : GT.clamp(Math.round(Number(opts.optEvery)), 1, 1000);
      this.opts.optMoves = opts.optMoves == null
        ? (this.n <= 16 ? 1 : 2)
        : GT.clamp(Math.round(Number(opts.optMoves)), 1, 20);

      this.iter = 0;
      this.stagnation = 0;
      this.history = [];
      this._init();
    }

    _init() {
      const n = this.n;
      const count = this.opts.particles;
      this.particles = [];
      let gTour = null;
      let gLen = Infinity;

      for (let p = 0; p < count; p++) {
        const tour = randomTour(n, this.rng);
        const len = tourLength(this.matrix, tour);
        this.particles.push({
          tour,
          len,
          pbest: tour.slice(),
          pbestLen: len,
          vel: []
        });
        if (len < gLen) {
          gLen = len;
          gTour = tour.slice();
        }
      }

      this.gbest = gTour || randomTour(n, this.rng);
      this.gbestLen = isFinite(gLen) ? gLen : tourLength(this.matrix, this.gbest);
      this.history.push(this._snapshot());
    }

    _snapshot() {
      return {
        iter: this.iter,
        tour: canonicalTour(this.gbest),
        len: this.gbestLen,
        crossings: countCrossings(this.cities, this.gbest)
      };
    }

    step() {
      if (this.iter >= this.opts.maxIter) return false;
      this.iter++;

      const order = GT.shuffle(
        Array.from({ length: this.particles.length }, (_, i) => i),
        this.rng
      );

      let improved = false;
      for (let k = 0; k < order.length; k++) {
        if (this._updateParticle(this.particles[order[k]])) improved = true;
      }

      // Tinh chỉnh cục bộ gBest theo "ngân sách" nhỏ, rải đều các vòng:
      // mỗi `optEvery` vòng chỉ sửa tối đa `optMoves` cặp cạnh.
      // Nhờ vậy lộ trình tiến hoá dần qua hàng trăm vòng thay vì nhảy
      // thẳng tới cục bộ tối ưu ngay vài vòng đầu.
      if (this.opts.twoOpt && isFinite(this.gbestLen) && this.iter % this.opts.optEvery === 0) {
        const res = limitedTwoOpt(this.matrix, this.gbest, this.opts.optMoves);
        if (res.len < this.gbestLen - 1e-9) {
          this.gbest = res.tour;
          this.gbestLen = res.len;
          improved = true;
        }
      }

      if (improved) this.stagnation = 0;
      else this.stagnation++;

      this.history.push(this._snapshot());
      return true;
    }

    _updateParticle(p) {
      const n = this.n;
      const opt = this.opts;
      const rng = this.rng;
      const velocity = [];

      // 1) Quán tính: giữ lại một phần vận tốc cũ.
      for (let k = 0; k < p.vel.length; k++) {
        if (rng() < opt.w) velocity.push(p.vel[k]);
      }

      // 2) Thành phần nhận thức: tiến về pBest.
      const cogProb = Math.min(0.95, opt.c1 / 3);
      const cog = swapDiff(p.tour, p.pbest);
      for (let k = 0; k < cog.length; k++) {
        if (rng() < cogProb) velocity.push(cog[k]);
      }

      // 3) Thành phần xã hội: tiến về gBest.
      const socProb = Math.min(0.95, opt.c2 / 3);
      const soc = swapDiff(p.tour, this.gbest);
      for (let k = 0; k < soc.length; k++) {
        if (rng() < socProb) velocity.push(soc[k]);
      }

      // 4) Đột biến nhỏ để thoát cục bộ; tăng dần khi lâu không cải thiện.
      const mut = opt.mutation + Math.min(0.22, this.stagnation * 0.003);
      if (rng() < mut) {
        velocity.push(this._randomSwap(n));
        if (rng() < 0.3) velocity.push(this._randomSwap(n));
      }

      if (velocity.length > n * 2) velocity.length = n * 2;

      p.vel = velocity;
      p.tour = applyOps(p.tour, velocity);
      p.len = tourLength(this.matrix, p.tour);

      let improved = false;
      if (p.len < p.pbestLen - 1e-9) {
        p.pbest = p.tour.slice();
        p.pbestLen = p.len;
        improved = true;
      }
      if (p.len < this.gbestLen - 1e-9) {
        this.gbest = p.tour.slice();
        this.gbestLen = p.len;
        improved = true;
      }
      return improved;
    }

    _randomSwap(n) {
      const i = Math.floor(this.rng() * n);
      let j = Math.floor(this.rng() * (n - 1));
      if (j >= i) j++;
      return [i, j];
    }
  }

  GT.PSO = PSO;
  GT.tourLength = tourLength;
  GT.crossingPoints = crossingPoints;
  GT.countCrossings = countCrossings;
})(window);
