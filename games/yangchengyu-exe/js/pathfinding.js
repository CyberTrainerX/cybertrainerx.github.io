export class Pathfinder {
  constructor(grid, cellSize) {
    this.grid = grid;
    this.cellSize = cellSize;
    this.rows = grid.length;
    this.cols = grid[0].length;
    this.total = this.rows * this.cols;

    this.gScore = new Float32Array(this.total);
    this.fScore = new Float32Array(this.total);
    this.cameFrom = new Int32Array(this.total);
    this.closed = new Uint8Array(this.total);
    this.opened = new Uint8Array(this.total);

    this.heapN = [];
    this.heapF = [];
  }

  push(node, f) {
    const hN = this.heapN, hF = this.heapF;
    hN.push(node);
    hF.push(f);
    let i = hN.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (hF[p] <= hF[i]) break;
      const tn = hN[p]; hN[p] = hN[i]; hN[i] = tn;
      const tf = hF[p]; hF[p] = hF[i]; hF[i] = tf;
      i = p;
    }
  }

  pop() {
    const hN = this.heapN, hF = this.heapF;
    const top = hN[0];
    const lastN = hN.pop();
    const lastF = hF.pop();
    if (hN.length > 0) {
      hN[0] = lastN;
      hF[0] = lastF;
      let i = 0;
      const n = hN.length;
      while (true) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < n && hF[l] < hF[m]) m = l;
        if (r < n && hF[r] < hF[m]) m = r;
        if (m === i) break;
        const tn = hN[m]; hN[m] = hN[i]; hN[i] = tn;
        const tf = hF[m]; hF[m] = hF[i]; hF[i] = tf;
        i = m;
      }
    }
    return top;
  }

  nearestFree(gx, gz) {
    if (gx >= 0 && gx < this.cols && gz >= 0 && gz < this.rows && this.grid[gz][gx] === 0) {
      return { x: gx, z: gz };
    }
    for (let r = 1; r <= 6; r++) {
      for (let dx = -r; dx <= r; dx++) {
        for (let dz = -r; dz <= r; dz++) {
          const nx = gx + dx, nz = gz + dz;
          if (nx >= 0 && nx < this.cols && nz >= 0 && nz < this.rows && this.grid[nz][nx] === 0) {
            return { x: nx, z: nz };
          }
        }
      }
    }
    return null;
  }

  // 视线直线检测：两点间没有墙/课桌阻挡返回 true
  lineClear(x1, z1, x2, z2) {
    const dx = x2 - x1, dz = z2 - z1;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.05) return true;
    const steps = Math.ceil(dist / (this.cellSize * 0.3));
    const r = 0.32;
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const px = x1 + dx * t, pz = z1 + dz * t;
      const pts = [
        [px, pz],
        [px + r, pz + r],
        [px - r, pz + r],
        [px + r, pz - r],
        [px - r, pz - r]
      ];
      for (const [sx, sz] of pts) {
        const gx = Math.floor(sx / this.cellSize);
        const gz = Math.floor(sz / this.cellSize);
        if (gx < 0 || gx >= this.cols || gz < 0 || gz >= this.rows) return false;
        if (this.grid[gz][gx] > 0) return false;
      }
    }
    return true;
  }

  findPath(sx, sz, ex, ez) {
    const cols = this.cols, rows = this.rows;
    // 如果直线可走，直接返回终点单点，杜绝绕边
    if (this.lineClear(sx, sz, ex, ez)) {
      return [{ x: ex, z: ez }];
    }

    let gxS = Math.max(0, Math.min(cols - 1, Math.floor(sx / this.cellSize)));
    let gzS = Math.max(0, Math.min(rows - 1, Math.floor(sz / this.cellSize)));
    let gxE = Math.max(0, Math.min(cols - 1, Math.floor(ex / this.cellSize)));
    let gzE = Math.max(0, Math.min(rows - 1, Math.floor(ez / this.cellSize)));

    const s = this.nearestFree(gxS, gzS);
    const e = this.nearestFree(gxE, gzE);
    if (!s || !e) return [];

    const start = s.z * cols + s.x;
    const goal = e.z * cols + e.x;
    if (start === goal) {
      return [{ x: (e.x + 0.5) * this.cellSize, z: (e.z + 0.5) * this.cellSize }];
    }

    this.gScore.fill(Infinity);
    this.fScore.fill(Infinity);
    this.cameFrom.fill(-1);
    this.closed.fill(0);
    this.opened.fill(0);
    this.heapN.length = 0;
    this.heapF.length = 0;

    const heur = (i, j) => {
      const dx = Math.abs(i - e.x), dz = Math.abs(j - e.z);
      return (dx + dz) + (Math.SQRT2 - 2) * Math.min(dx, dz);
    };

    this.gScore[start] = 0;
    this.fScore[start] = heur(s.x, s.z);
    this.push(start, this.fScore[start]);
    this.opened[start] = 1;

    const dirs = [
      [1, 0], [-1, 0], [0, 1], [0, -1],
      [1, 1], [1, -1], [-1, 1], [-1, -1]
    ];
    let iter = 0;
    let found = false;

    while (this.heapN.length > 0 && iter++ < 3500) {
      const cur = this.pop();
      if (this.closed[cur]) continue;
      this.closed[cur] = 1;
      if (cur === goal) { found = true; break; }

      const ci = cur % cols;
      const cj = (cur / cols) | 0;

      for (let d = 0; d < 8; d++) {
        const dx = dirs[d][0], dz = dirs[d][1];
        const ni = ci + dx;
        const nj = cj + dz;
        if (ni < 0 || ni >= cols || nj < 0 || nj >= rows) continue;
        const nidx = nj * cols + ni;
        if (this.closed[nidx] || this.grid[nj][ni] > 0) continue;
        // 斜向不允许穿墙角
        if (dx !== 0 && dz !== 0) {
          if (this.grid[cj][ni] > 0 || this.grid[nj][ci] > 0) continue;
        }
        const cost = (dx !== 0 && dz !== 0) ? Math.SQRT2 : 1;
        const tg = this.gScore[cur] + cost;
        if (tg < this.gScore[nidx]) {
          this.cameFrom[nidx] = cur;
          this.gScore[nidx] = tg;
          this.fScore[nidx] = tg + heur(ni, nj);
          this.push(nidx, this.fScore[nidx]);
          this.opened[nidx] = 1;
        }
      }
    }

    if (!found && !this.closed[goal]) return [];

    const raw = [];
    let cur = goal;
    let guard = 0;
    while (cur !== -1 && guard++ < 4000) {
      const ci = cur % cols;
      const cj = (cur / cols) | 0;
      raw.push({ x: (ci + 0.5) * this.cellSize, z: (cj + 0.5) * this.cellSize });
      cur = this.cameFrom[cur];
    }
    raw.reverse();

    // 路径点视线拉直，去掉多余的网格折角
    const smooth = [raw[0]];
    let idx = 0;
    while (idx < raw.length - 1) {
      let far = raw.length - 1;
      while (far > idx + 1 && !this.lineClear(raw[idx].x, raw[idx].z, raw[far].x, raw[far].z)) {
        far--;
      }
      smooth.push(raw[far]);
      idx = far;
    }
    return smooth;
  }
}
