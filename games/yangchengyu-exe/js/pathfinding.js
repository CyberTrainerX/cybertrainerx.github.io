export class Pathfinder {
  constructor(grid, cellSize) {
    this.grid = grid;
    this.cellSize = cellSize;
    this.cols = grid[0].length;
    this.rows = grid.length;
  }
  findPath(sx, sz, ex, ez) {
    const start = { x: Math.floor(sx / this.cellSize), y: Math.floor(sz / this.cellSize) };
    const end = { x: Math.floor(ex / this.cellSize), y: Math.floor(ez / this.cellSize) };
    const s = this.nearestFree(start.x, start.y);
    const e = this.nearestFree(end.x, end.y);
    if (!s || !e) return [];
    if (s.x === e.x && s.y === e.y) return [{ x: (e.x + 0.5) * this.cellSize, z: (e.y + 0.5) * this.cellSize }];

    let open = [s];
    const cameFrom = new Map();
    const gScore = new Map();
    const fScore = new Map();
    const key = (p) => `${p.x},${p.y}`;
    gScore.set(key(s), 0);
    fScore.set(key(s), this.heur(s, e));

    let iter = 0;
    while (open.length > 0 && iter++ < 900) {
      let cur = open.reduce((a, b) => (fScore.get(key(a)) || 1e9) < (fScore.get(key(b)) || 1e9) ? a : b);
      if (cur.x === e.x && cur.y === e.y) {
        return this.reconstruct(cameFrom, cur, this.cellSize);
      }
      open = open.filter((p) => p !== cur);
      const dirs = [[1,0],[-1,0],[0,1],[0,-1]];
      for (const [dx, dz] of dirs) {
        const n = { x: cur.x + dx, y: cur.y + dz };
        if (!this.valid(n.x, n.y)) continue;
        const tg = (gScore.get(key(cur)) || 0) + 1;
        if (tg < (gScore.get(key(n)) || Infinity)) {
          cameFrom.set(key(n), cur);
          gScore.set(key(n), tg);
          fScore.set(key(n), tg + this.heur(n, e));
          if (!open.some((p) => p.x === n.x && p.y === n.y)) open.push(n);
        }
      }
    }
    return [];
  }
  nearestFree(gx, gy) {
    if (this.valid(gx, gy)) return { x: gx, y: gy };
    for (let r = 1; r < 8; r++) {
      for (let dx = -r; dx <= r; dx++) {
        for (let dz = -r; dz <= r; dz++) {
          if (this.valid(gx + dx, gy + dz)) return { x: gx + dx, y: gy + dz };
        }
      }
    }
    return null;
  }
  heur(a, b) { return Math.abs(a.x - b.x) + Math.abs(a.y - b.y); }
  valid(x, y) { return x >= 0 && x < this.cols && y >= 0 && y < this.rows && this.grid[y][x] === 0; }
  reconstruct(cameFrom, cur, cellSize) {
    const path = [cur];
    const key = (p) => `${p.x},${p.y}`;
    while (cameFrom.has(key(cur))) {
      cur = cameFrom.get(key(cur));
      path.unshift(cur);
    }
    return path.map((p) => ({ x: (p.x + 0.5) * cellSize, z: (p.y + 0.5) * cellSize }));
  }
}
