export const CONFIG = {
  COLS: 64,
  ROWS: 48,
  CELL_SIZE: 2.0,
  WALL_H: 3.8,
  PASS_YCY: '123456',
  PASS_DBG: 'yangcydbg@2026',
  BASE_TIME: 90,
  PRO_TIME: 80,
  PHASE2_SURVIVE: 30.0,
  YCY_SPEED: 6.4,
  YCY_SPEED_PRO: 7.2,
  YCY_SPEED_PHASE2: 7.6,
  PLAYER_SPEED: 5.0,
  BALDI_STEP_INTERVAL: 0.62,
  BALDI_STEP_DIST: 1.15,
  BALDI_CHASE_STEP: 0.42,
  BALDI_CHASE_DIST: 1.55,
  BALDI_ANGRY_STEP: 0.34,
  BALDI_ANGRY_DIST: 2.15,
  BALDI_GRACE: 3.0,
  BALDI_SEE_DIST: 16,
  BALDI_CATCH_DIST: 2.2,
  BALDI_CHASE_TIME: 5.0,
  BALDI_WRONG_BUFFER: 3.0
};

export function mulberry32(a) {
  return function () {
    let t = a += 0x6D2B79F5;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
