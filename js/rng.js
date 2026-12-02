/* Seeded RNG + helpers dùng chung */
(function (global) {
  'use strict';

  const GT = global.GT = global.GT || {};

  function hashString(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  GT.makeRng = function (seed) {
    const base = typeof seed === 'number' ? seed : hashString(String(seed));
    return mulberry32(base);
  };

  GT.hashString = hashString;

  GT.randInt = function (rng, n) {
    return Math.floor(rng() * n);
  };

  GT.shuffle = function (arr, rng) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = a[i];
      a[i] = a[j];
      a[j] = tmp;
    }
    return a;
  };

  GT.clamp = function (v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  };

  GT.formatDistance = function (v) {
    if (!isFinite(v)) return '∞';
    if (v >= 1000) return v.toFixed(0);
    return v.toFixed(2);
  };
})(window);
