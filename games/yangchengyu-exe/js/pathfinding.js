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

    // 二叉堆
    this.heapN = new Int32Array(this.total * 2);
    this.heapF = new Float32Array(this.total * 2);
  }

  push(node, f) {
    let i = this.heapN.length;
    this.heapN.push(node);
    this.heapF.push(f);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.heapF[p] <= this.heapF[i]) break;
      const tn = this.heapN[p]; this.heapN[p] = this.heapN[i]; this.heapN[i] = tn;
      const tf = this.heapF[p]; this.heapF[p] = this.heapF[i]; this.heapF[i] = tf;
      i = p;
    }
  }

  pop() {
    const top = this.heapN[0];
    const lastN = this.heapN.pop();
    const lastF = this.heapF.pop();
    if (this.heapN.length > 0) {
      this.heapN[0] = lastN;
      this.heapF[0] = lastF;
      let i = 0;
      const n = this.heapN.length;
      while (true) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < n && this.heapF[l] < this.heapF[m]) m = l;
        if (r < n && this.heapF[r] < this.heapF[m]) m = r;
        if (m === i) break;
        const tn = this.heapN[m]; this.heapN[m] = this.heapN[i]; this.heapN[i] = tn;
        const tf = this.heapF[m]; this.heapF[m] = this.heapF[i]; this.heapF[i] = tf;
        i = m;
      }
    }
    return top;
  }

  findPath(sx, sz, ex, ez) {
    const cols = this.cols, rows = this.rows;
    let gxS = Math.floor(sx / this.cellSize), gzS = Math.floor(sz / this.cellSize);
    let gxE = Math.floor(ex / this.cellSize), gzE = Math.floor(ez / this.cellSize);
    gxS = Math.max(0, Math.min(cols - 1, gxS));
    gzS = Math.max(0, Math.min(rows - 1, gzS));
    gxE = Math.max(0, Math.min(cols - 1, gxE));
    gzE = Math.max(0, Math.min(rows - 1, gzE));

    if (this.grid[gzS][gxS] > 0) {
      for (let r = 1; r <= 5; r++) {
        let ok = false;
        for (let dx = -r; dx <= r && !ok; dx++) {
          for (let dz = -r; dz <= r; dz++) {
            const nx = gxS + dx, nz = gzS + dz;
            if (nx >= 0 && nx < cols && nz >= 0 && nz < rows && this.grid[nz][nx] === 0) {
              gxS = nx; gzS = nz; ok = true; break;
            }
          }
        }
        if (ok) break;
      }
    }
    if (this.grid[gzE][gxE] > 0) {
      for (let r = 1; r <= 5; r++) {
        let ok = false;
        for (let dx = -r; dx <= r && !ok; dx++) {
          for (let dz = -r; dz <= r; dz++) {
            const nx = gxE + dx, nz = gzE + dz;
            if (nx >= 0 && nx < cols && nz >= 0 && nz < rows && this.grid[nz][nx] === 0) {
              gxE = nx; gzE = nz; ok = true; break;
            }
          }
        }
        if (ok) break;
      }
    }

    const start = gzS * cols + gxS;
    const goal = gzE * cols + gxE;
    if (start === goal) {
      return [{ x: (gxE + 0.5) * this.cellSize, z: (gzE + 0.5) * this.cellSize }];
    }

    this.gScore.fill(Infinity);
    this.fScore.fill(Infinity);
    this.cameFrom.fill(-1);
    this.closed.fill(0);
    this.opened.fill(0);
    this.heapN.length = 0;
    this.heapF.length = 0;

    const heur = (i, j) => Math.abs(i - gxE) + Math.abs(j - gzE);
    this.gScore[start] = 0;
    this.fScore[start] = heur(gxS, gzS);
    this.push(start, this.fScore[start]);
    this.opened[start] = 1;

    const dirs = [[1,0],[-1,0],[0,1],[0,-1]];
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
