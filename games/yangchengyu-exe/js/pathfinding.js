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
        
        // 如果终点是墙，或者无效，尝试找一个附近的点
        if (!this.valid(end.x, end.y)) return [];

        let open = [start];
        let cameFrom = new Map();
        let gScore = new Map();
        let fScore = new Map();
        const key = p => `${p.x},${p.y}`;

        gScore.set(key(start), 0);
        fScore.set(key(start), this.heur(start, end));

        while (open.length > 0) {
            let cur = open.reduce((a, b) => fScore.get(key(a)) < fScore.get(key(b)) ? a : b);
            if (cur.x === end.x && cur.y === end.y) return this.reconstruct(cameFrom, cur);

            open = open.filter(p => p !== cur);
            const neighbors = [
                { x: cur.x + 1, y: cur.y }, { x: cur.x - 1, y: cur.y },
                { x: cur.x, y: cur.y + 1 }, { x: cur.x, y: cur.y - 1 }
            ];

            for (let n of neighbors) {
                if (!this.valid(n.x, n.y)) continue;
                let tg = gScore.get(key(cur)) + 1;
                if (tg < (gScore.get(key(n)) || Infinity)) {
                    cameFrom.set(key(n), cur);
                    gScore.set(key(n), tg);
                    fScore.set(key(n), tg + this.heur(n, end));
                    if (!open.some(p => p.x === n.x && p.y === n.y)) open.push(n);
                }
            }
        }
        return [];
    }
    heur(a, b) { return Math.abs(a.x - b.x) + Math.abs(a.y - b.y); }
    valid(x, y) { return x >= 0 && x < this.cols && y >= 0 && y < this.rows && this.grid[y][x] === 0; }
    reconstruct(cameFrom, cur) {
        const path = [cur];
        const key = p => `${p.x},${p.y}`;
        while (cameFrom.has(key(cur))) {
            cur = cameFrom.get(key(cur));
            path.unshift(cur);
        }
        return path.map(p => ({ x: p.x * this.cellSize + this.cellSize / 2, z: p.y * this.cellSize + this.cellSize / 2 }));
    }
}
