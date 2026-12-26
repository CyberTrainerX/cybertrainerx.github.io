import { CONFIG } from './constants.js';

export class BaldiManager {
  constructor(scene, campus) {
    this.scene = scene;
    this.campus = campus;
    this.enabled = false;
    this.frames = [];
    this.unit = 2.3 / 240;
    this.baldi = null;
    this.angry = false;
    this.wrongBuffer = 0;
    this.chasing = false;
    this.chaseTimer = 0;
    this.quizActive = false;
    this.quizStep = 0;
    this.problems = [];
    this.cooldown = 0;
    this.patrolPath = [];
    this.stepTimer = 0;
    this.frameTimer = 0;
    this.frameIdx = 0;
    this.animPlaying = false;
    this.overlay = null;
    this.onToast = null;
    this.onDie = null;
    this.onQuizToggle = null;
  }

  initAssets() {
    if (this.frames.length > 0) return;
    const THREE = window.THREE;
    const loader = new THREE.TextureLoader();
    const urls = [
      './assets/bal0.webp', './assets/bal1.webp', './assets/bal2.webp',
      './assets/bal3.webp', './assets/bal4.webp', './assets/bal5.webp'
    ];
    const canvas = document.createElement('canvas');
    canvas.width = 128; canvas.height = 256;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#2ecc71'; ctx.fillRect(40, 70, 48, 110);
    const fallback = new THREE.CanvasTexture(canvas);
    this.frames = urls.map(() => ({ tex: fallback, sx: 1.25, sy: 2.35, loaded: false }));
    urls.forEach((url, idx) => {
      loader.load(url, (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace || tex.colorSpace;
        tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.LinearFilter;
        this.frames[idx].tex = tex; this.frames[idx].loaded = true;
        const img = tex.image;
        if (img && img.width && img.height) {
          if (idx === 0) this.unit = 2.3 / img.height;
          const u = this.unit || (2.3 / 240);
          this.frames[idx].sx = img.width * u;
          this.frames[idx].sy = img.height * u;
        }
        if (idx === 0 && this.baldi && !this.angry && !this.animPlaying) this.applyFrame(0);
      }, undefined, () => {});
    });
  }

  applyFrame(idx) {
    if (!this.baldi) return;
    const f = this.frames[idx];
    if (!f) return;
    this.baldi.sprite.material.map = f.tex;
    this.baldi.sprite.material.needsUpdate = true;
    this.baldi.sprite.center.set(0.5, 0);
    this.baldi.sprite.scale.set(f.sx, f.sy, 1);
    this.baldi.sprite.position.y = 0;
  }

  spawn(enabled) {
    this.enabled = !!enabled;
    if (!this.enabled) return;
    const THREE = window.THREE;
    this.initAssets();
    if (this.baldi) { this.scene.remove(this.baldi.group); this.baldi = null; }
    const group = new THREE.Group();
    const mat = new THREE.SpriteMaterial({ map: this.frames[0].tex, transparent: true, alphaTest: 0.08 });
    const sprite = new THREE.Sprite(mat);
    sprite.center.set(0.5, 0);
    sprite.scale.set(this.frames[0].sx, this.frames[0].sy, 1);
    group.add(sprite);
    this.scene.add(group);
    this.baldi = { group, sprite };
    this.applyFrame(0);

    const cs = this.campus.cellSize;
    let bx = this.campus.playerSpawn.x, bz = this.campus.playerSpawn.z;
    for (let t = 0; t < 80; t++) {
      const tx = (6 + Math.floor(Math.random() * (this.campus.cols - 12))) * cs + cs / 2;
      const tz = (6 + Math.floor(Math.random() * (this.campus.rows - 12))) * cs + cs / 2;
      const gx = Math.floor(tx / cs), gz = Math.floor(tz / cs);
      if (this.campus.grid[gz] && this.campus.grid[gz][gx] === 0) {
        const d1 = Math.hypot(tx - this.campus.playerSpawn.x, tz - this.campus.playerSpawn.z);
        const d2 = Math.hypot(tx - this.campus.chaserSpawn.x, tz - this.campus.chaserSpawn.z);
        if (d1 > 16 && d2 > 10) { bx = tx; bz = tz; break; }
      }
    }
    group.position.set(bx, 0, bz);
    this.angry = false; this.wrongBuffer = 0; this.chasing = false; this.chaseTimer = 0;
    this.quizActive = false; this.cooldown = 3.0; this.patrolPath = []; this.stepTimer = 0; this.animPlaying = false;
  }

  clear() {
    this.quizActive = false;
    if (this.overlay) this.overlay.style.display = 'none';
    if (this.baldi) { this.scene.remove(this.baldi.group); this.baldi = null; }
    this.angry = false; this.wrongBuffer = 0; this.chasing = false; this.chaseTimer = 0; this.cooldown = 0; this.patrolPath = [];
  }

  showQuiz() {
    this.quizActive = true; this.quizStep = 0; this.problems = [];
    for (let i = 0; i < 3; i++) {
      const a = 2 + Math.floor(Math.random() * 18), b = 2 + Math.floor(Math.random() * 18);
      if (Math.random() < 0.55) this.problems.push({ text: `${a} + ${b} = ?`, ans: a + b });
      else { const hi = Math.max(a, b), lo = Math.min(a, b); this.problems.push({ text: `${hi} - ${lo} = ?`, ans: hi - lo }); }
    }
    if (!this.overlay) {
      const div = document.createElement('div');
      div.id = 'baldi-quiz';
      div.style.cssText = 'position:absolute;inset:0;z-index:60;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,0.72);padding:16px;';
      div.innerHTML = `
        <div style="background:#1e2538;border:2px solid #2ecc71;border-radius:14px;padding:20px;max-width:340px;width:100%;text-align:center;color:#fff;">
          <h2 style="color:#2ecc71;margin-bottom:8px;">巴迪老师提问！</h2>
          <p id="baldi-progress" style="font-size:13px;color:#b5c0d8;margin-bottom:12px;">第 1 / 3 题</p>
          <div id="baldi-question" style="font-size:28px;font-weight:900;margin-bottom:14px;color:#ffe74a;">1 + 1 = ?</div>
          <input id="baldi-answer" type="number" inputmode="numeric" style="width:100%;padding:10px;border-radius:8px;border:1px solid #555;background:#0e1320;color:#fff;font-size:20px;text-align:center;outline:none;margin-bottom:12px;" placeholder="输入答案">
          <button id="baldi-submit" type="button" style="padding:10px 28px;border-radius:10px;border:none;background:#2ecc71;color:#08140c;font-size:16px;font-weight:800;cursor:pointer;">提交答案</button>
          <p style="font-size:11px;color:#ff8b95;margin-top:10px;">答错后巴迪老师停顿3秒并红温追杀！</p>
        </div>`;
      document.body.appendChild(div);
      this.overlay = div;
      const submit = () => {
        const inp = div.querySelector('#baldi-answer');
        if (inp.value.trim() === '') return;
        this.submitAnswer(Number(inp.value.trim()));
      };
      div.querySelector('#baldi-submit').addEventListener('click', submit);
      div.querySelector('#baldi-answer').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
    }
    this.overlay.style.display = 'flex';
    this.renderQuestion();
    if (document.pointerLockElement) document.exitPointerLock();
    if (this.onQuizToggle) this.onQuizToggle(true);
    setTimeout(() => { const inp = this.overlay.querySelector('#baldi-answer'); if (inp) { inp.value = ''; inp.focus(); } }, 50);
  }

  renderQuestion() {
    if (!this.overlay) return;
    const q = this.problems[this.quizStep];
    if (!q) return;
    this.overlay.querySelector('#baldi-progress').textContent = `第 ${this.quizStep + 1} / 3 题`;
    this.overlay.querySelector('#baldi-question').textContent = q.text;
    const inp = this.overlay.querySelector('#baldi-answer'); if (inp) inp.value = '';
  }

  submitAnswer(val) {
    const q = this.problems[this.quizStep];
    if (!q) return;
    if (val === q.ans) {
      this.quizStep++;
      if (this.quizStep >= 3) {
        this.closeQuiz(); this.cooldown = 14.0;
        if (this.onToast) this.onToast('✅ 3题全对！巴迪老师暂时放过你了');
      } else {
        this.renderQuestion();
        if (this.overlay) this.overlay.querySelector('#baldi-answer')?.focus();
      }
    } else {
      this.closeQuiz();
      this.wrongBuffer = CONFIG.BALDI_WRONG_BUFFER;
      this.angry = true; this.chasing = false; this.patrolPath = [];
      this.stepTimer = this.wrongBuffer;
      if (this.onToast) this.onToast('❌ 答错了！巴迪老师停顿3秒后红温追杀！');
    }
  }

  closeQuiz() {
    this.quizActive = false;
    if (this.overlay) this.overlay.style.display = 'none';
    if (this.onQuizToggle) this.onQuizToggle(false);
  }

  update(dt, playerPos, canStandFn) {
    if (!this.enabled || !this.baldi || this.quizActive) return;
    const bPos = this.baldi.group.position;
    const dxP = playerPos.x - bPos.x, dzP = playerPos.z - bPos.z;
    const distP = Math.hypot(dxP, dzP);
    const pf = this.campus.pathfinder;
    const canSee = pf && pf.lineClear(bPos.x, bPos.z, playerPos.x, playerPos.z);

    if (this.cooldown > 0) this.cooldown -= dt;

    if (this.wrongBuffer > 0) {
      this.wrongBuffer -= dt;
      this.playChopAnim(dt);
      return;
    }

    if (!this.angry && !this.chasing && this.cooldown <= 0 && distP < CONFIG.BALDI_SEE_DIST && canSee) {
      this.chasing = true; this.chaseTimer = CONFIG.BALDI_CHASE_TIME;
      this.patrolPath = []; this.stepTimer = 0;
      if (this.onToast) this.onToast('⚠️ 巴迪老师发现你了！快跑（5秒未追上会放弃）');
    }

    if (this.chasing) {
      this.chaseTimer -= dt;
      if (distP < CONFIG.BALDI_CATCH_DIST && canSee) {
        this.chasing = false; this.chaseTimer = 0; this.showQuiz(); return;
      } else if (this.chaseTimer <= 0) {
        this.chasing = false; this.cooldown = 2.5; this.patrolPath = [];
        if (this.onToast) this.onToast('巴迪老师没追上，返回巡逻了');
      }
    }

    if (this.angry && distP < 1.25) {
      if (this.onDie) this.onDie('被红温巴迪老师抓住了，直接大亖！');
      return;
    }

    this.stepTimer -= dt;
    let stepInterval = CONFIG.BALDI_STEP_INTERVAL, stepDist = CONFIG.BALDI_STEP_DIST;
    if (this.angry) { stepInterval = CONFIG.BALDI_ANGRY_STEP; stepDist = CONFIG.BALDI_ANGRY_DIST; }
    else if (this.chasing) { stepInterval = CONFIG.BALDI_CHASE_STEP; stepDist = CONFIG.BALDI_CHASE_DIST; }

    if (this.stepTimer <= 0) {
      let tx = bPos.x, tz = bPos.z, has = false;
      if (this.angry || this.chasing) { tx = playerPos.x; tz = playerPos.z; has = true; }
      else {
        if (!this.patrolPath || this.patrolPath.length === 0) {
          const cs = this.campus.cellSize;
          for (let tries = 0; tries < 40; tries++) {
            const rx = (4 + Math.floor(Math.random() * (this.campus.cols - 8))) * cs + cs / 2;
            const rz = (4 + Math.floor(Math.random() * (this.campus.rows - 8))) * cs + cs / 2;
            const gx = Math.floor(rx / cs), gz = Math.floor(rz / cs);
            if (this.campus.grid[gz] && this.campus.grid[gz][gx] === 0) {
              const path = pf.findPath(bPos.x, bPos.z, rx, rz);
              if (path && path.length > 1) { this.patrolPath = path; break; }
            }
          }
        }
        if (this.patrolPath && this.patrolPath.length > 0) {
          tx = this.patrolPath[0].x; tz = this.patrolPath[0].z; has = true;
        }
      }
      if (has) {
        let mx = tx - bPos.x, mz = tz - bPos.z;
        const md = Math.hypot(mx, mz);
        if (md > 0.05) {
          mx /= md; mz /= md;
          const len = Math.min(stepDist, md);
          const nx = bPos.x + mx * len, nz = bPos.z + mz * len;
          if (canStandFn(nx, bPos.z)) bPos.x = nx;
          if (canStandFn(bPos.x, nz)) bPos.z = nz;
        }
        if (!this.chasing && !this.angry && this.patrolPath.length > 0) {
          const p0 = this.patrolPath[0];
          if (Math.hypot(p0.x - bPos.x, p0.z - bPos.z) < 0.7) this.patrolPath.shift();
        }
      }
      this.animPlaying = true; this.frameIdx = 1; this.applyFrame(1);
      this.stepTimer = stepInterval;
    }
    this.playChopAnim(dt);
  }

  playChopAnim(dt) {
    if (!this.animPlaying) return;
    this.frameTimer -= dt;
    if (this.frameTimer <= 0) {
      this.frameTimer = 0.09;
      this.frameIdx++;
      if (this.frameIdx >= 6) { this.animPlaying = false; this.applyFrame(0); }
      else this.applyFrame(this.frameIdx);
    }
  }
}
