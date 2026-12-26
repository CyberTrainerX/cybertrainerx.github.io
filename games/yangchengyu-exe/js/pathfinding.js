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

    // 使用普通数组作为二叉堆，避免 TypedArray 只读 length 报错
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

  findPath(sx, sz, ex, ez) {
    const cols = this.cols, rows = this.rows;
    let gxS = Math.floor(sx / this.cellSize), gzS = Math.floor(sz / this.cellSize);
    let gxE = Math.floor(ex / this.cellSize), gzE = Math.floor(ez / this.cellSize);
    gxS = Math.max(0, Math.min(cols - 1, gxS));
    gzS = Math.max(0, Math.min(rows - 1, gzS));
    gxE = Math.max(0, Math.min(cols - 1, gxE));
    gzE = Math.max(0, Math.min(rows - 1, gzE));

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

    const heur = (i, j) => Math.abs(i - e.x) + Math.abs(j - e.z);
    this.gScore[start] = 0;
    this.fScore[start] = heur(s.x, s.z);
    this.push(start, this.fScore[start]);
    this.opened[start] = 1;

    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    let iter = 0;
    let found = false;

    while (this.heapN.length > 0 && iter++ < 3500) {
      const cur = this.pop();
      if (this.closed[cur]) continue;
      this.closed[cur] = 1;
      if (cur === goal) { found = true; break; }

      const ci = cur % cols;
      const cj = (cur / cols) | 0;

      for (let d = 0; d < 4; d++) {
        const ni = ci + dirs[d][0];
        const nj = cj + dirs[d][1];
        if (ni < 0 || ni >= cols || nj < 0 || nj >= rows) continue;
        const nidx = nj * cols + ni;
        if (this.closed[nidx] || this.grid[nj][ni] > 0) continue;
        const tg = this.gScore[cur] + 1;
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

    const path = [];
    let cur = goal;
    let guard = 0;
    while (cur !== -1 && guard++ < 4000) {
      const ci = cur % cols;
      const cj = (cur / cols) | 0;
      path.push({
        x: (ci + 0.5) * this.cellSize,
        z: (cj + 0.5) * this.cellSize
      });
      cur = this.cameFrom[cur];
    }
    path.reverse();
    return path;
  }
}
