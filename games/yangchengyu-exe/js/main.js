import { CONFIG } from './constants.js';
import { NetworkManager } from './network.js';
import { Pathfinder } from './pathfinding.js';
import { StickEntity } from './entity.js';
import { Campus } from './campus.js';
import { BaldiManager } from './baldi.js';
import { ItemManager } from './items.js';

const THREE = window.THREE;
window.__Pathfinder = Pathfinder;
const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && innerWidth < 900);

window.addEventListener('error', (e) => {
  const el = $('error-log');
  if (el) { el.classList.remove('hidden'); el.textContent = '⚠️ 错误: ' + e.message; }
});

const flashDiv = document.createElement('div');
flashDiv.id = 'flash-overlay';
document.body.appendChild(flashDiv);

const ITEM_NAMES = { shoes: '加速鞋👟', flash: '闪光弹💥', trap: '减速陷阱🐌', gun: '真理枪🔫', apple: '咬了一口的苹果🍎' };

class Game {
  constructor() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xbfdcff);
    this.scene.fog = new THREE.Fog(0xbfdcff, 60, 140);
    this.camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.1, 160);
    this.renderer = new THREE.WebGLRenderer({ canvas: $('game'), antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.setSize(innerWidth, innerHeight);
    this.scene.add(new THREE.AmbientLight(0xffffff, 1.1));
    const dir = new THREE.DirectionalLight(0xfff6e0, 0.9);
    dir.position.set(25, 50, 30);
    this.scene.add(dir);

    this.network = new NetworkManager();
    this.clock = new THREE.Clock();
    this.campus = new Campus(this.scene);
    this.baldiMgr = new BaldiManager(this.scene, this.campus);
    this.itemMgr = new ItemManager(this.scene);

    this.player = null;
    this.aiChaser = null;
    this.humanYCY = null;
    this.remoteEntities = {};

    this.userName = '学生';
    this.gameMode = 'sp';
    this.specialMode = 'normal';
    this.dbgMode = false;
    this.dbgSubMode = 'normal';
    this.baldiEnabled = false;
    this.isYCY = false;
    this.isPlaying = false;
    this.chaseStarted = false;
    this.phase2 = false;
    this.timeLeft = CONFIG.BASE_TIME;
    this.surviveTimer = 0;

    this.yaw = 0; this.pitch = 0;
    this.moveInput = { x: 0, y: 0 };
    this.keys = { w: 0, a: 0, s: 0, d: 0 };
    this.isMirror = false;
    this.pointerLocked = false;

    this.pathCooldown = 0;
    this.netCooldown = 0;
    this.timeoutCooldown = 0;
    this.chaserRespawnTimer = 0;
    this.attackCooldown = 0;
    this.toastTimer = null;

    this.ycyThrowTimer = CONFIG.YCY_STICK_INTERVAL;
    this.chaserDistractedTimer = 0;
    this.playerSlowTimer = 0;

    this.dbgSuperSpeed = false;
    this.dbgNoclip = false;
    this.dbgFreeCam = false;
    this.dbgGod = false;
    this.dbgPaused = false;
    this.dbgWaitItemKey = false;
    this.freeCamPos = new THREE.Vector3(0, 10, 0);

    this.baldiMgr.onToast = (msg) => this.toast(msg);
    this.baldiMgr.onDie = (reason) => this.die(reason);
    this.baldiMgr.onQuizToggle = (active) => {
      if (active && document.pointerLockElement) document.exitPointerLock();
    };

    this.bindInput();
    this.bindDebugUI();
    this.animate();
  }

  isProMode() {
    return this.specialMode === 'pro' || (this.dbgMode && this.dbgSubMode === 'pro');
  }

  bindDebugUI() {
    const bind = (id, fn) => {
      const btn = $(id);
      if (!btn) return;
      let last = 0;
      const run = (e) => {
        if (e) { e.preventDefault(); e.stopPropagation(); }
        const now = Date.now();
        if (now - last < 180) return;
        last = now;
        fn();
      };
      btn.addEventListener('touchend', run, { passive: false });
      btn.addEventListener('click', run);
    };

    bind('dbg-toggle', () => $('dbg-panel')?.classList.toggle('hidden'));
    bind('dbg-close', () => $('dbg-panel')?.classList.add('hidden'));

    bind('dbg-submode', () => {
      this.dbgSubMode = this.dbgSubMode === 'pro' ? 'normal' : 'pro';
      this.specialMode = this.dbgSubMode === 'pro' ? 'pro' : 'dbg';
      this.toast('调试子模式: ' + (this.dbgSubMode === 'pro' ? '专业(含第二阶段)' : '普通(无第二阶段)'));
      this.refreshDebugUI();
    });
    bind('dbg-speed', () => { this.dbgSuperSpeed = !this.dbgSuperSpeed; this.toast('调试: 超级加速 ' + (this.dbgSuperSpeed ? '开' : '关')); this.refreshDebugUI(); });
    bind('dbg-noclip', () => { this.dbgNoclip = !this.dbgNoclip; this.toast('调试: 穿墙 ' + (this.dbgNoclip ? '开' : '关')); this.refreshDebugUI(); });
    bind('dbg-cam', () => {
      this.dbgFreeCam = !this.dbgFreeCam;
      if (this.dbgFreeCam && this.player) this.freeCamPos.copy(this.player.group.position).add(new THREE.Vector3(0, 8, 8));
      this.toast('调试: 自由视角 ' + (this.dbgFreeCam ? '开' : '关'));
      this.refreshDebugUI();
    });
    bind('dbg-god', () => { this.dbgGod = !this.dbgGod; this.toast('调试: 无敌屏蔽攻击 ' + (this.dbgGod ? '开' : '关')); this.refreshDebugUI(); });
    bind('dbg-pause', () => { this.dbgPaused = !this.dbgPaused; this.toast('调试: 游戏暂停 ' + (this.dbgPaused ? '开' : '关')); this.refreshDebugUI(); });

    const give = (type) => {
      if (!this.dbgMode) return;
      this.itemMgr.giveDebug(type);
      this.updateInventoryUI();
      this.toast('调试: 获得 ' + ITEM_NAMES[type]);
    };
    bind('dbg-shoes', () => give('shoes'));
    bind('dbg-flash', () => give('flash'));
    bind('dbg-trap', () => give('trap'));
    bind('dbg-gun', () => give('gun'));
    bind('dbg-apple', () => give('apple'));
  }

  refreshDebugUI() {
    $('dbg-speed')?.classList.toggle('active', this.dbgSuperSpeed);
    $('dbg-noclip')?.classList.toggle('active', this.dbgNoclip);
    $('dbg-cam')?.classList.toggle('active', this.dbgFreeCam);
    $('dbg-god')?.classList.toggle('active', this.dbgGod);
    $('dbg-pause')?.classList.toggle('active', this.dbgPaused);
    const subBtn = $('dbg-submode');
    if (subBtn) {
      subBtn.textContent = '模式: ' + (this.dbgSubMode === 'pro' ? '专业' : '普通');
      subBtn.classList.toggle('active', this.dbgSubMode === 'pro');
    }
  }

  toast(msg) {
    const t = $('toast'); if (!t) return;
    t.textContent = msg; t.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
  }

  updateInventoryUI() {
    const box = $('inventory'); if (!box) return;
    box.innerHTML = '';
    const icons = { shoes: '👟', flash: '💥', trap: '🐌', gun: '🔫', apple: '🍎' };
    this.itemMgr.inventory.forEach((t, idx) => {
      const div = document.createElement('div');
      const isSel = idx === this.itemMgr.selectedIndex;
      div.className = 'inv-slot' + (isSel ? ' selected' : '');
      div.textContent = icons[t] || '❓';
      if (isSel) {
        const tag = document.createElement('span');
        tag.className = 'hand-tag';
        tag.textContent = '手持';
        div.appendChild(tag);
      }
      const sel = (e) => { if (e) { e.preventDefault(); e.stopPropagation(); } this.selectItem(idx); };
      div.addEventListener('touchstart', sel, { passive: false });
      div.addEventListener('click', sel);
      box.appendChild(div);
    });
  }

  selectItem(idx) {
    if (this.itemMgr.selectIndex(idx)) {
      this.updateInventoryUI();
      const hand = this.itemMgr.getHandItem();
      this.toast('手持切换: ' + (ITEM_NAMES[hand] || hand));
    }
  }

  switchItem() {
    if (this.itemMgr.switchItem()) {
      this.updateInventoryUI();
      const hand = this.itemMgr.getHandItem();
      this.toast('手持切换: ' + (ITEM_NAMES[hand] || hand));
    }
  }

  clearEntities() {
    this.baldiMgr.clear();
    if (this.player) { this.player.dispose(); this.player = null; }
    if (this.aiChaser) { this.aiChaser.dispose(); this.aiChaser = null; }
    if (this.humanYCY) { this.humanYCY.dispose(); this.humanYCY = null; }
    Object.values(this.remoteEntities).forEach((r) => r.entity.dispose());
    this.remoteEntities = {};
    this.itemMgr.clear();
  }

  startGame(forceYCY = false, overrideMode = null, special = 'normal', dbg = false) {
    if (overrideMode) this.gameMode = overrideMode;
    this.specialMode = special || 'normal';
    this.dbgMode = !!dbg;
    if (this.dbgMode) {
      this.dbgSubMode = (special === 'pro') ? 'pro' : 'normal';
      this.specialMode = this.dbgSubMode === 'pro' ? 'pro' : 'dbg';
    }
    const params = new URLSearchParams(location.search);
    this.baldiEnabled = this.dbgMode && params.get('baldi') === '1';

    $('login-screen')?.classList.add('hidden');
    $('death-card')?.classList.add('hidden');
    $('win-card')?.classList.add('hidden');
    $('hud')?.classList.remove('hidden');

    const dbgMenu = $('dbg-menu');
    if (dbgMenu) {
      dbgMenu.classList.toggle('hidden', !this.dbgMode);
      $('dbg-panel')?.classList.add('hidden');
    }

    if (isMobile) {
      document.body.classList.add('mobile');
      $('mobile-ui')?.classList.remove('hidden');
      $('crosshair')?.classList.add('hidden');
    } else {
      document.body.classList.remove('mobile');
      $('mobile-ui')?.classList.add('hidden');
      $('crosshair')?.classList.remove('hidden');
    }

    this.network.disconnect();
    this.clearEntities();

    this.isYCY = forceYCY;
    this.isPlaying = true;
    this.chaseStarted = this.isYCY;
    this.phase2 = false;
    this.surviveTimer = 0;
    this.ycyThrowTimer = CONFIG.YCY_STICK_INTERVAL;
    this.chaserDistractedTimer = 0;
    this.playerSlowTimer = 0;
    this.timeLeft = this.dbgMode ? 9999 : (this.specialMode === 'pro' ? CONFIG.PRO_TIME : CONFIG.BASE_TIME);

    if (this.specialMode === 'pro' || this.dbgMode) this.gameMode = 'sp';

    this.attackCooldown = 0;
    this.chaserRespawnTimer = 0;
    this.dbgSuperSpeed = false; this.dbgNoclip = false; this.dbgFreeCam = false; this.dbgGod = false; this.dbgPaused = false;
    this.refreshDebugUI();

    $('role-name').textContent = this.isYCY
      ? '杨承谕(本尊)'
      : (this.dbgMode ? ('调试-' + (this.dbgSubMode === 'pro' ? '专业' : '普通')) : (this.specialMode === 'pro' ? '专业学生' : '逃生学生'));
    $('alive-box')?.classList.toggle('hidden', !this.isYCY);
    $('btn-pick')?.classList.toggle('hidden', this.isYCY);
    this.updateInventoryUI();

    if (this.gameMode === 'mp') {
      this.toast('正在同步联机房间...');
      let gotSeed = false;
      const finishSeed = (seed) => { if (gotSeed) return; gotSeed = true; this.initWorld(seed); };
      this.network.onSeed = (seed) => finishSeed(seed);
      this.network.connect(this.userName, this.isYCY, 'mp');
      setTimeout(() => {
        if (!gotSeed) {
          const seed = Math.floor(Math.random() * 900000) + 100000;
          this.network.broadcastSeed(seed);
          finishSeed(seed);
        }
      }, 650);
      return;
    }
    const seed = Math.floor(Math.random() * 900000) + 100000;
    this.initWorld(seed);
  }

  initWorld(seed) {
    this.campus.generate(seed);
    this.itemMgr.spawnFromSpots(this.campus.itemSpots, seed);
    this.updateInventoryUI();

    this.player = new StickEntity(this.scene, this.isYCY, this.userName, false);
    if (this.isYCY) {
      this.player.setPos(this.campus.chaserSpawn.x, this.campus.chaserSpawn.z);
    } else {
      this.player.setPos(this.campus.playerSpawn.x, this.campus.playerSpawn.z);
      this.yaw = Math.atan2(-(this.campus.chaserSpawn.x - this.campus.playerSpawn.x), -(this.campus.chaserSpawn.z - this.campus.playerSpawn.z));
    }
    this.player.group.visible = false;

    if (!this.isYCY) {
      this.aiChaser = new StickEntity(this.scene, true, '杨承谕', false);
      this.aiChaser.setPos(this.campus.chaserSpawn.x, this.campus.chaserSpawn.z);
      $('timer').textContent = '快揍他！';
      $('target-tip')?.classList.remove('hidden');
      $('target-tip').textContent = '👊 去走廊找到打瞌睡的杨承谕并揍醒他！';
    } else {
      $('timer').textContent = '猎杀中';
      $('target-tip')?.classList.remove('hidden');
      $('target-tip').textContent = '👹 本尊模式：第一视角追杀全部玩家！';
    }

    this.baldiMgr.campus = this.campus;
    this.baldiMgr.spawn(this.baldiEnabled);

    if (this.gameMode === 'mp') {
      this.network.onJoin = (id, data) => this.spawnRemotePlayer(id, data);
      this.network.onMove = (id, data) => this.updateRemotePlayer(id, data);
      this.network.onLeave = (id) => this.removeRemotePlayer(id);
      this.network.onEvent = (ev) => this.handleNetEvent(ev);
      for (const id in this.network.others) this.spawnRemotePlayer(id, this.network.others[id]);
      this.network.send({
        type: 'move', name: this.userName, isYCY: this.isYCY,
        x: Number(this.player.group.position.x.toFixed(2)),
        z: Number(this.player.group.position.z.toFixed(2)),
        rot: Number(this.yaw.toFixed(2))
      });
    }
    this.toast(this.dbgMode ? ('调试模式已启动（当前：' + (this.dbgSubMode === 'pro' ? '专业含第二阶段' : '普通无第二阶段') + '）') : '校园已生成！');
  }

  spawnRemotePlayer(id, data) {
    if (id === this.network.playerId) return;
    if (this.remoteEntities[id]) return;
    const hasValid = typeof data.x === 'number' && typeof data.z === 'number' && !isNaN(data.x) && !isNaN(data.z);
    if (!hasValid) { data.x = this.campus.playerSpawn.x; data.z = this.campus.playerSpawn.z; }
    if (data.isYCY) {
      if (!this.isYCY && this.aiChaser) { this.aiChaser.dispose(); this.aiChaser = null; }
      const ent = new StickEntity(this.scene, true, '杨承谕(本尊)', false);
      ent.setPos(data.x, data.z);
      this.remoteEntities[id] = { data, entity: ent };
      this.humanYCY = ent;
      this.toast('⚠️ 本尊降临！');
    } else {
      const ent = new StickEntity(this.scene, false, data.name, this.isYCY);
      ent.setPos(data.x, data.z);
      this.remoteEntities[id] = { data, entity: ent };
    }
    this.updateAliveCount();
  }

  updateRemotePlayer(id, data) {
    if (id === this.network.playerId) return;
    if (!this.remoteEntities[id]) return this.spawnRemotePlayer(id, data);
    const rec = this.remoteEntities[id]; rec.data = data;
    if (typeof data.x === 'number' && typeof data.z === 'number' && !isNaN(data.x) && !isNaN(data.z)) {
      rec.entity.setPos(data.x, data.z); rec.entity.group.rotation.y = data.rot || 0;
    }
  }

  removeRemotePlayer(id) {
    if (this.remoteEntities[id]) {
      this.remoteEntities[id].entity.dispose();
      if (this.remoteEntities[id].data.isYCY) this.humanYCY = null;
      delete this.remoteEntities[id];
    }
    this.updateAliveCount();
  }

  updateAliveCount() {
    const others = Object.values(this.remoteEntities).filter((r) => !r.data.isYCY).length;
    $('alive-count').textContent = String(others + (this.isYCY ? 0 : 1));
  }

  handleNetEvent(ev) {
    if (ev.action === 'item_taken') {
      const idx = this.itemMgr.worldItems.findIndex((i) => i.id === ev.itemId);
      if (idx !== -1) { this.itemMgr.worldItems[idx].dispose(); this.itemMgr.worldItems.splice(idx, 1); }
    } else if (ev.action === 'flash') {
      this.triggerScreenFlash(); if (!this.isYCY) this.itemMgr.buffStun = Math.max(this.itemMgr.buffStun, 2.5);
    } else if (ev.action === 'trap') {
      if (!this.isYCY) this.itemMgr.buffSlow = Math.max(this.itemMgr.buffSlow, 3.5);
    } else if (ev.action === 'gun_hit') {
      if (!this.isYCY) this.hideChaserFor5s();
    } else if (ev.action === 'apple_given') {
      if (!this.isYCY) {
        this.chaserDistractedTimer = CONFIG.APPLE_DISTRACT_TIME;
        this.toast('🍎 苹果生效，杨承谕暂停追击10秒！');
      }
    } else if (ev.action === 'start_chase') {
      this.chaseStarted = true; if (this.campus.goalMesh) this.campus.goalMesh.visible = true;
    } else if (ev.action === 'caught' && ev.targetId === this.network.playerId) {
      this.die('被本尊杨承谕抓住了，直接大亖！');
    }
  }

  triggerScreenFlash() { flashDiv.style.opacity = '0.92'; setTimeout(() => { flashDiv.style.opacity = '0'; }, 160); }

  hideChaserFor5s() {
    if (this.aiChaser) this.aiChaser.group.visible = false;
    if (this.humanYCY) this.humanYCY.group.visible = false;
    this.chaserRespawnTimer = 5.0;
    this.toast('🔫 真理(枪)命中！杨承谕消失5秒');
  }

  aimedAt(target, maxDist) {
    if (!target || typeof target.group.position.x !== 'number') return false;
    const dx = target.group.position.x - this.player.group.position.x;
    const dz = target.group.position.z - this.player.group.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist > maxDist) return false;
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    return (dx * fx + dz * fz) / (dist || 1) > 0.2;
  }

  doAttack() {
    if (!this.isPlaying || this.attackCooldown > 0 || this.baldiMgr.quizActive || this.dbgPaused) return;
    this.attackCooldown = 0.45;
    if (!this.isYCY && !this.chaseStarted) {
      const target = this.humanYCY || this.aiChaser;
      if (!target) return;
      const d = Math.hypot(this.player.group.position.x - target.group.position.x, this.player.group.position.z - target.group.position.z);
      if (d < 3.2) {
        this.chaseStarted = true;
        this.timeLeft = this.dbgMode ? 9999 : (this.specialMode === 'pro' ? CONFIG.PRO_TIME : CONFIG.BASE_TIME);
        if (this.campus.goalMesh) this.campus.goalMesh.visible = true;
        this.itemMgr.buffStun = 3.0;
        this.ycyThrowTimer = CONFIG.YCY_STICK_INTERVAL;
        $('shout-box').textContent = '快跑！！！';
        $('shout-box').classList.add('show');
        setTimeout(() => $('shout-box').classList.remove('show'), 1500);
        this.toast('你揍醒了杨承谕！快跑向教室座位！');
        if (this.gameMode === 'mp') this.network.send({ type: 'event', action: 'start_chase' });
      } else this.toast('太远了！靠近走廊里的杨承谕再打');
    } else if (this.isYCY) {
      Object.entries(this.remoteEntities).forEach(([id, r]) => {
        if (!r.data.isYCY && typeof r.data.x === 'number') {
          const d = Math.hypot(this.player.group.position.x - r.data.x, this.player.group.position.z - r.data.z);
          if (d < 2.2) {
            this.toast('👊 抓住了 ' + r.data.name + '！');
            if (this.gameMode === 'mp') this.network.send({ type: 'event', action: 'caught', targetId: id });
          }
        }
      });
    }
  }

  tryPickup() {
    if (!this.isPlaying || this.isYCY || this.baldiMgr.quizActive || this.dbgPaused) return;
    if (this.itemMgr.inventory.length >= 4) return this.toast('背包满了！按切换选中使用');
    for (let i = 0; i < this.itemMgr.worldItems.length; i++) {
      const it = this.itemMgr.worldItems[i];
      const d = Math.hypot(this.player.group.position.x - it.pos.x, this.player.group.position.z - it.pos.z);
      if (d < 2.2) {
        this.itemMgr.inventory.push(it.type);
        if (this.gameMode === 'mp') this.network.send({ type: 'event', action: 'item_taken', itemId: it.id });
        it.dispose();
        this.itemMgr.worldItems.splice(i, 1);
        this.updateInventoryUI();
        this.toast('拾取了 ' + ITEM_NAMES[it.type]);
        return;
      }
    }
    this.toast('附近没有道具');
  }

  useItem() {
    if (!this.isPlaying || this.isYCY || this.baldiMgr.quizActive || this.dbgPaused) return;
    const hand = this.itemMgr.getHandItem();
    if (!hand) return this.toast('背包是空的');
    if (hand === 'apple') return this.toast('🍎 保持手持苹果去碰到杨承谕，他会拿走并暂停追击10秒！');

    const type = this.itemMgr.consumeSelected();
    this.updateInventoryUI();
    const target = this.humanYCY || this.aiChaser;
    if (type === 'shoes') {
      this.itemMgr.buffSpeed = 5.0;
      this.itemMgr.spawnProjectile('shoes', this.player.group.position, this.yaw);
      this.toast('👟 加速鞋生效！5秒极速');
    } else if (type === 'flash') {
      this.itemMgr.spawnProjectile('flash', this.player.group.position, this.yaw);
      if (this.aimedAt(target, 9.0)) {
        setTimeout(() => this.triggerScreenFlash(), 120);
        this.itemMgr.buffStun = Math.max(this.itemMgr.buffStun, 2.5);
        this.toast('💥 闪光弹扔中！杨承谕被爆闪！');
        if (this.gameMode === 'mp') this.network.send({ type: 'event', action: 'flash' });
      } else this.toast('💥 没扔中！需对准杨承谕9米内投掷');
    } else if (type === 'trap') {
      this.itemMgr.spawnProjectile('trap', this.player.group.position, this.yaw);
      if (this.aimedAt(target, 9.0)) {
        this.itemMgr.buffSlow = Math.max(this.itemMgr.buffSlow, 3.5);
        this.toast('🐌 减速药水扔中！杨承谕减速3.5秒');
        if (this.gameMode === 'mp') this.network.send({ type: 'event', action: 'trap' });
      } else this.toast('🐌 没扔中！需对准杨承谕9米内投掷');
    } else if (type === 'gun') {
      this.itemMgr.spawnProjectile('gun', this.player.group.position, this.yaw);
      if (this.aimedAt(target, 20.0)) {
        this.hideChaserFor5s();
        if (this.gameMode === 'mp') this.network.send({ type: 'event', action: 'gun_hit' });
      } else this.toast('🔫 需瞄准杨承谕且20米内');
    }
  }

  bindInput() {
    addEventListener('resize', () => {
      this.camera.aspect = innerWidth / innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(innerWidth, innerHeight);
    });

    addEventListener('keydown', (e) => {
      if (this.baldiMgr.quizActive) return;
      const k = e.key.toLowerCase();

      if (this.dbgMode) {
        if (k === 't') { this.dbgSuperSpeed = !this.dbgSuperSpeed; this.toast('调试: 超级加速 ' + (this.dbgSuperSpeed ? '开' : '关')); this.refreshDebugUI(); return; }
        if (k === 'y') { this.dbgNoclip = !this.dbgNoclip; this.toast('调试: 穿墙 ' + (this.dbgNoclip ? '开' : '关')); this.refreshDebugUI(); return; }
        if (k === 'i') {
          this.dbgFreeCam = !this.dbgFreeCam;
          if (this.dbgFreeCam && this.player) this.freeCamPos.copy(this.player.group.position).add(new THREE.Vector3(0, 8, 8));
          this.toast('调试: 自由视角 ' + (this.dbgFreeCam ? '开' : '关')); this.refreshDebugUI(); return;
        }
        if (k === 'o') { this.dbgGod = !this.dbgGod; this.toast('调试: 无敌屏蔽攻击 ' + (this.dbgGod ? '开' : '关')); this.refreshDebugUI(); return; }
        if (k === 'p') { this.dbgPaused = !this.dbgPaused; this.toast('调试: 游戏暂停 ' + (this.dbgPaused ? '开' : '关')); this.refreshDebugUI(); return; }
        if (k === 'k') { this.dbgWaitItemKey = true; return; }
        if (this.dbgWaitItemKey) {
          if (['1','2','3','4','5'].includes(k)) {
            this.dbgWaitItemKey = false;
            const map = { '1': 'shoes', '2': 'flash', '3': 'trap', '4': 'gun', '5': 'apple' };
            this.itemMgr.giveDebug(map[k]); this.updateInventoryUI(); this.toast('调试: 获得 ' + map[k]); return;
          } else this.dbgWaitItemKey = false;
        }
      }

      if (k === 'tab' || k === 'x') { e.preventDefault(); this.switchItem(); return; }
      if (['1','2','3','4','5'].includes(k)) { this.selectItem(Number(k) - 1); return; }

      if (this.keys.hasOwnProperty(k)) this.keys[k] = 1;
      if (k === ' ' || k === 'j') { e.preventDefault(); this.doAttack(); }
      if (k === 'e') this.tryPickup();
      if (k === 'q') this.useItem();
      if (k === 'r') this.isMirror = true;
    });

    addEventListener('keyup', (e) => {
      const k = e.key.toLowerCase();
      if (this.keys.hasOwnProperty(k)) this.keys[k] = 0;
      if (k === 'r') this.isMirror = false;
    });

    addEventListener('wheel', () => {
      if (!this.isPlaying || this.baldiMgr.quizActive || this.dbgPaused) return;
      if (this.itemMgr.inventory.length > 1) this.switchItem();
    }, { passive: true });

    $('game').addEventListener('click', () => {
      if (this.isPlaying && !this.baldiMgr.quizActive && !this.dbgPaused && !isMobile && !this.pointerLocked) {
        $('game').requestPointerLock();
      }
    });
    document.addEventListener('pointerlockchange', () => { this.pointerLocked = document.pointerLockElement === $('game'); });
    addEventListener('mousemove', (e) => {
      if (this.pointerLocked && this.isPlaying && !this.baldiMgr.quizActive && !this.dbgPaused) {
        this.yaw -= e.movementX * 0.0023;
        this.pitch = clamp(this.pitch - e.movementY * 0.0023, -1.15, 1.15);
      }
    });

    const base = $('stick-base'), knob = $('stick-knob');
    const STICK_R = 50, STICK_HALF = 63;
    let stickId = null, stickOX = 0, stickOY = 0;
    let lookId = null, lookLX = 0, lookLY = 0;
    const resetStick = () => {
      stickId = null; this.moveInput.x = 0; this.moveInput.y = 0;
      knob.style.transform = 'translate(0,0)';
      base.style.left = ''; base.style.top = ''; base.style.bottom = '';
    };

    window.addEventListener('touchstart', (e) => {
      if (!this.isPlaying || this.baldiMgr.quizActive || this.dbgPaused) return;
      for (const t of e.changedTouches) {
        if (t.target.closest && (t.target.closest('.m-btn') || t.target.closest('#dbg-menu') || t.target.closest('#inventory'))) continue;
        if (stickId === null && t.clientX < innerWidth * 0.5) {
          stickId = t.identifier; stickOX = t.clientX; stickOY = t.clientY;
          base.style.left = (t.clientX - STICK_HALF) + 'px';
          base.style.top = (t.clientY - STICK_HALF) + 'px';
          base.style.bottom = 'auto';
          e.preventDefault();
        } else if (lookId === null) {
          lookId = t.identifier; lookLX = t.clientX; lookLY = t.clientY;
          e.preventDefault();
        }
      }
    }, { passive: false });

    window.addEventListener('touchmove', (e) => {
      if (!this.isPlaying || this.baldiMgr.quizActive || this.dbgPaused) return;
      for (const t of e.changedTouches) {
        if (t.identifier === stickId) {
          e.preventDefault();
          let dx = t.clientX - stickOX, dy = t.clientY - stickOY;
          const d = Math.hypot(dx, dy);
          if (d > STICK_R) { dx = dx / d * STICK_R; dy = dy / d * STICK_R; }
          knob.style.transform = `translate(${dx}px,${dy}px)`;
          this.moveInput.x = dx / STICK_R;
          this.moveInput.y = -dy / STICK_R;
        } else if (t.identifier === lookId) {
          e.preventDefault();
          const dx = t.clientX - lookLX, dy = t.clientY - lookLY;
          lookLX = t.clientX; lookLY = t.clientY;
          this.yaw -= dx * 0.0055;
          this.pitch = clamp(this.pitch - dy * 0.0055, -1.15, 1.15);
        }
      }
    }, { passive: false });

    const endTouch = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === stickId) resetStick();
        if (t.identifier === lookId) lookId = null;
      }
    };
    window.addEventListener('touchend', endTouch, { passive: false });
    window.addEventListener('touchcancel', endTouch, { passive: false });

    const bindBtn = (id, fn) => {
      const btn = $(id); if (!btn) return;
      btn.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); fn(); }, { passive: false });
      btn.addEventListener('click', (e) => { e.preventDefault(); fn(); });
    };
    bindBtn('btn-attack', () => this.doAttack());
    bindBtn('btn-pick', () => this.tryPickup());
    bindBtn('btn-use', () => this.useItem());
    bindBtn('btn-switch', () => this.switchItem());

    const mBtn = $('btn-mirror');
    if (mBtn) {
      mBtn.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); this.isMirror = true; }, { passive: false });
      mBtn.addEventListener('touchend', (e) => { e.preventDefault(); this.isMirror = false; }, { passive: false });
      mBtn.addEventListener('touchcancel', () => { this.isMirror = false; });
    }
  }

  canStand(x, z) {
    if (this.dbgNoclip) return true;
    return this.campus.canStand(x, z);
  }

  moveWithCollision(objPos, dx, dz, ignoreWalls = false) {
    if (ignoreWalls) { objPos.x += dx; objPos.z += dz; return; }
    if (dx !== 0 && this.canStand(objPos.x + dx, objPos.z)) objPos.x += dx;
    if (dz !== 0 && this.canStand(objPos.x, objPos.z + dz)) objPos.z += dz;
  }

  startPhase2() {
    this.phase2 = true;
    this.surviveTimer = CONFIG.PHASE2_SURVIVE;
    this.ycyThrowTimer = CONFIG.YCY_STICK_INTERVAL;
    if (this.campus.goalMesh) this.campus.goalMesh.visible = false;
    this.toast('🔥 杨承谕第二阶段！拿棍穿墙追杀，存活30秒即胜利！');
    $('shout-box').textContent = '第二阶段·暴走穿墙！';
    $('shout-box').classList.add('show');
    setTimeout(() => $('shout-box').classList.remove('show'), 1800);
  }

  update(dt) {
    if (!this.isPlaying || !this.player || this.dbgPaused) return;
    if (this.attackCooldown > 0) this.attackCooldown -= dt;

    this.timeoutCooldown -= dt;
    if (this.gameMode === 'mp' && this.timeoutCooldown <= 0) {
      this.timeoutCooldown = 0.25;
      this.network.checkTimeout();
    }

    const nowT = performance.now() * 0.001;
    this.itemMgr.update(
      dt, nowT, this.player.group.position,
      () => {
        this.playerSlowTimer = CONFIG.YCY_STICK_STUN;
        this.toast('🪵 被杨承谕的棍子砸中，短暂减速！');
      },
      this.isYCY || this.dbgGod
    );

    if (this.playerSlowTimer > 0) this.playerSlowTimer = Math.max(0, this.playerSlowTimer - dt);

    if (this.chaserDistractedTimer > 0) {
      this.chaserDistractedTimer -= dt;
      if (this.chaserDistractedTimer <= 0) {
        this.chaserDistractedTimer = 0;
        this.toast('⚠️ 杨承谕吃完苹果，继续追了！');
      }
    }

    if (!this.isYCY && this.chaseStarted && !this.baldiMgr.quizActive && !this.dbgMode) {
      if (!this.phase2) {
        this.timeLeft -= dt;
        $('timer').textContent = Math.max(0, this.timeLeft).toFixed(1);
        if (this.timeLeft <= 0) { this.die('上课铃响了，你还没跑到教室座位！'); return; }
      } else {
        this.surviveTimer -= dt;
        $('timer').textContent = '存活: ' + Math.max(0, this.surviveTimer).toFixed(1);
        if (this.surviveTimer <= 0) { this.win('你在杨承谕第二阶段的穿墙追杀中存活了30秒！'); return; }
      }
    }

    if (this.chaserRespawnTimer > 0) {
      this.chaserRespawnTimer -= dt;
      if (this.chaserRespawnTimer <= 0) {
        const target = this.aiChaser || this.humanYCY;
        if (target) { target.setPos(this.campus.chaserSpawn.x, this.campus.chaserSpawn.z); target.group.visible = true; }
        this.toast('⚠️ 杨承谕已在走廊出生点重生！');
      }
    }

    let spd = this.isYCY ? CONFIG.YCY_SPEED : CONFIG.PLAYER_SPEED;
    if (this.specialMode === 'pro' && !this.isYCY) spd *= 0.95;
    if (this.dbgSuperSpeed) spd *= 3.2;
    if (this.isYCY && this.itemMgr.buffStun > 0) spd = 0;
    if (this.itemMgr.buffSpeed > 0) spd *= 1.7;
    if (this.playerSlowTimer > 0 && !this.isYCY) spd *= 0.55;
    if (!this.isYCY && this.itemMgr.buffSlow > 0) spd *= 0.65;
    if (this.baldiMgr.quizActive) spd = 0;

    let ix = (this.keys.d - this.keys.a) + this.moveInput.x;
    let iy = (this.keys.w - this.keys.s) + this.moveInput.y;
    const len = Math.hypot(ix, iy);
    if (len > 0.01 && !this.baldiMgr.quizActive) {
      ix /= Math.max(1, len); iy /= Math.max(1, len);
      const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
      const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
      const dx = (fx * iy + rx * ix) * spd * dt;
      const dz = (fz * iy + rz * ix) * spd * dt;
      this.moveWithCollision(this.player.group.position, dx, dz, this.dbgNoclip);
    }

    this.netCooldown -= dt;
    if (this.gameMode === 'mp' && this.netCooldown <= 0) {
      this.netCooldown = 0.1;
      this.network.send({
        type: 'move', name: this.userName, isYCY: this.isYCY,
        x: Number(this.player.group.position.x.toFixed(2)),
        z: Number(this.player.group.position.z.toFixed(2)),
        rot: Number(this.yaw.toFixed(2))
      });
    }

    if (this.dbgFreeCam) {
      this.camera.position.copy(this.freeCamPos);
      this.camera.lookAt(this.player.group.position);
    } else {
      this.camera.position.set(this.player.group.position.x, 1.55, this.player.group.position.z);
      this.camera.rotation.order = 'YXZ';
      this.camera.rotation.y = this.yaw + (this.isMirror ? Math.PI : 0);
      this.camera.rotation.x = this.pitch;
    }
    this.player.group.visible = false;

    Object.values(this.remoteEntities).forEach((rec) => {
      rec.entity.updateAnim(dt, true, rec.data.isYCY, false, false, false, false);
    });

    if (!this.isYCY) {
      const chaserTarget = this.humanYCY || this.aiChaser;

      const hand = this.itemMgr.getHandItem();
      if (hand === 'apple' && this.chaseStarted && chaserTarget && chaserTarget.group.visible && this.chaserDistractedTimer <= 0 && this.chaserRespawnTimer <= 0) {
        const dApple = Math.hypot(this.player.group.position.x - chaserTarget.group.position.x, this.player.group.position.z - chaserTarget.group.position.z);
        if (dApple < CONFIG.APPLE_TOUCH_DIST) {
          this.itemMgr.consumeSelected();
          this.updateInventoryUI();
          this.chaserDistractedTimer = CONFIG.APPLE_DISTRACT_TIME;
          this.toast('🍎 杨承谕拿走了苹果，暂停追击10秒！');
          if (this.gameMode === 'mp') this.network.send({ type: 'event', action: 'apple_given' });
        }
      }

      if (!this.chaseStarted) {
        if (chaserTarget) {
          const d = Math.hypot(this.player.group.position.x - chaserTarget.group.position.x, this.player.group.position.z - chaserTarget.group.position.z);
          $('target-tip').textContent = d < 3.2 ? '👊 就在眼前！按攻击键揍他！' : `👀 寻找走廊里的杨承谕 (${d.toFixed(1)}m)`;
        }
      } else if (!this.phase2) {
        const ds = Math.hypot(this.player.group.position.x - this.campus.seatPos.x, this.player.group.position.z - this.campus.seatPos.z);
        $('target-tip').textContent = `🏃 距教室座位 ${ds.toFixed(1)}m | ⏱ ${Math.max(0, this.timeLeft).toFixed(1)}s`;
        if (ds < 2.2 && !this.baldiMgr.quizActive) {
          if (this.isProMode()) this.startPhase2();
          else { this.win('你成功回到了教室座位！'); return; }
        }
      } else {
        $('target-tip').textContent = `🔥 第二阶段！穿墙+棍子追杀，存活 ${Math.max(0, this.surviveTimer).toFixed(1)}s`;
      }

      if (this.chaseStarted && chaserTarget && chaserTarget.group.visible && this.itemMgr.buffStun <= 0 && this.chaserRespawnTimer <= 0 && !this.baldiMgr.quizActive) {
        const dx = this.player.group.position.x - chaserTarget.group.position.x;
        const dz = this.player.group.position.z - chaserTarget.group.position.z;
        const dist = Math.hypot(dx, dz);
        const distracted = this.chaserDistractedTimer > 0;

        if (dist < 1.15 && !this.dbgGod && !distracted) {
          this.die(this.humanYCY ? '被本尊杨承谕抓住了，直接大亖！' : '杨承谕抓到了你，直接大亖！');
          return;
        }

        if (!this.humanYCY && this.aiChaser && !distracted) {
          let aiSpd = this.specialMode === 'pro' ? CONFIG.YCY_SPEED_PRO : CONFIG.YCY_SPEED;
          if (this.phase2) aiSpd = CONFIG.YCY_SPEED_PHASE2;
          if (this.itemMgr.buffSlow > 0) aiSpd *= 0.45;

          if (this.phase2) {
            this.ycyThrowTimer -= dt;
            if (this.ycyThrowTimer <= 0) {
              this.ycyThrowTimer = CONFIG.YCY_STICK_INTERVAL;
              this.aiChaser.stickThrowAnim = 0.4;
              this.itemMgr.spawnStick(this.aiChaser.group.position, this.player.group.position);
            }
            if (dist > 0.05) {
              this.aiChaser.path = [];
              this.moveWithCollision(this.aiChaser.group.position, (dx / dist) * aiSpd * dt, (dz / dist) * aiSpd * dt, true);
              this.aiChaser.group.rotation.y = Math.atan2(dx, dz);
            }
          } else {
            const clearDirect = this.campus.pathfinder && this.campus.pathfinder.lineClear(
              this.aiChaser.group.position.x, this.aiChaser.group.position.z,
              this.player.group.position.x, this.player.group.position.z
            );
            if (clearDirect) {
              this.aiChaser.path = [];
              if (dist > 0.1) {
                this.moveWithCollision(this.aiChaser.group.position, (dx / dist) * aiSpd * dt, (dz / dist) * aiSpd * dt);
                this.aiChaser.group.rotation.y = Math.atan2(dx, dz);
              }
            } else {
              this.pathCooldown -= dt;
              if (this.pathCooldown <= 0 || !this.aiChaser.path || this.aiChaser.path.length === 0) {
                this.pathCooldown = 0.35;
                this.aiChaser.path = this.campus.pathfinder.findPath(
                  this.aiChaser.group.position.x, this.aiChaser.group.position.z,
                  this.player.group.position.x, this.player.group.position.z
                );
              }
              if (this.aiChaser.path && this.aiChaser.path.length > 0) {
                const next = this.aiChaser.path[0];
                const tx = next.x - this.aiChaser.group.position.x;
                const tz = next.z - this.aiChaser.group.position.z;
                const td = Math.hypot(tx, tz);
                if (td < 0.45) this.aiChaser.path.shift();
                else {
                  this.moveWithCollision(this.aiChaser.group.position, (tx / td) * aiSpd * dt, (tz / td) * aiSpd * dt);
                  this.aiChaser.group.rotation.y = Math.atan2(tx, tz);
                }
              } else if (dist < 12 && dist > 0.1) {
                this.moveWithCollision(this.aiChaser.group.position, (dx / dist) * aiSpd * dt, (dz / dist) * aiSpd * dt);
                this.aiChaser.group.rotation.y = Math.atan2(dx, dz);
              }
            }
          }
        }
      }

      const tAnim = this.humanYCY || this.aiChaser;
      if (tAnim) {
        tAnim.updateAnim(
          dt,
          this.chaseStarted && this.chaserDistractedTimer <= 0,
          this.chaseStarted,
          this.itemMgr.buffStun > 0,
          this.itemMgr.buffSlow > 0,
          this.chaserDistractedTimer > 0,
          this.phase2
        );
      }
    } else {
      for (const id in this.remoteEntities) {
        const r = this.remoteEntities[id];
        if (!r.data.isYCY && typeof r.data.x === 'number' && !this.dbgGod) {
          const d = Math.hypot(this.player.group.position.x - r.data.x, this.player.group.position.z - r.data.z);
          if (d < 1.4) {
            this.toast('👹 抓到 ' + r.data.name + '，他已大亖！');
            if (this.gameMode === 'mp') this.network.send({ type: 'event', action: 'caught', targetId: id });
          }
        }
      }
    }

    if (this.baldiEnabled && !this.isYCY) {
      this.baldiMgr.campus = this.campus;
      this.baldiMgr.update(dt, this.player.group.position, (x, z) => this.canStand(x, z));
    }
  }

  die(reason) {
    if (this.dbgGod) { this.toast('🛡️ 调试无敌模式：已屏蔽攻击/大亖'); return; }
    this.baldiMgr.closeQuiz();
    this.isPlaying = false;
    if (this.gameMode === 'mp') this.network.disconnect();
    if (document.pointerLockElement) document.exitPointerLock();
    $('death-reason').textContent = reason;
    $('death-card').classList.remove('hidden');
  }

  win(reason) {
    this.baldiMgr.closeQuiz();
    this.isPlaying = false;
    if (this.gameMode === 'mp') this.network.disconnect();
    if (document.pointerLockElement) document.exitPointerLock();
    $('win-reason').textContent = reason;
    $('win-card').classList.remove('hidden');
  }

  animate() {
    requestAnimationFrame(() => this.animate());
    const dt = Math.min(0.05, this.clock.getDelta());
    this.update(dt);
    this.renderer.render(this.scene, this.camera);
  }
}

let gameInstance = null;
window.__startThreeGame = function (name, mode, forceYCY, special, dbgMode) {
  try {
    if (!window.THREE || !window.THREE.Scene) { alert('three.js 尚未加载完成'); return; }
    if (!gameInstance) gameInstance = new Game();
    gameInstance.userName = name || '学生';
    gameInstance.gameMode = mode || 'sp';
    gameInstance.specialMode = special || 'normal';
    gameInstance.startGame(!!forceYCY, mode || 'sp', special || 'normal', !!dbgMode);
  } catch (err) {
    const el = $('error-log');
    if (el) { el.classList.remove('hidden'); el.textContent = '⚠️ 启动 3D 场景失败: ' + err.message; }
    alert('启动 3D 场景失败: ' + err.message);
  }
};