// ---------- Setup ----------
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const overlay = document.getElementById('overlay');
const overlayTitle = document.getElementById('overlay-title');
const overlaySub = document.getElementById('overlay-sub');
const overlayBtn = document.getElementById('overlay-btn');

const TILE = 40;
const GROUND_ROW = 10; // top solid ground row index
const ROWS = 12;
const COLS = 112;
const LEVEL_W = COLS * TILE;
const LEVEL_H = ROWS * TILE;

const GRAVITY = 2200;
const MOVE_ACCEL = 2200;
const MAX_SPEED = 240;
const FRICTION = 2000;
const JUMP_VELOCITY = 680;
const JUMP_CUT_FACTOR = 0.45;

// ---------- Player sprite (optional) ----------
// Para usar sprites propios: crea "assets/player.png", un spritesheet en
// cuadricula de SPRITE_COLS x SPRITE_ROWS celdas del mismo tamano, donde:
//   fila 0 = quieto (solo se usa la columna 0)
//   fila 1 = caminar (columnas 0..SPRITE_COLS-1, se reproducen en ciclo)
//   fila 2 = salto/aire (solo se usa la columna 0)
// El personaje debe mirar hacia la derecha en el sprite (se refleja solo
// para mirar a la izquierda). Mientras el archivo no exista, el juego usa
// automaticamente el personaje dibujado con formas (sin tocar mas codigo).
const SPRITE_COLS = 4;
const SPRITE_ROWS = 3;
const SPRITE_FRAME_SPEED = 0.4; // mas alto = ciclo de piernas mas rapido

// Margen (en px de la imagen original) que se recorta de cada celda para
// descartar la linea de cuadricula entre frames. Cada frame se recorta una
// sola vez a su propio canvas pequeno (en vez de leerlo siempre de la hoja
// grande) para que el navegador nunca mezcle pixeles de la celda vecina al
// escalar el sprite (esto causaba bordes/manchas visibles al moverse).
const SPRITE_INSET = 5;

function sliceSpritesheet(img, cols, rows, inset) {
  const fw = img.width / cols, fh = img.height / rows;
  const w = fw - inset * 2, h = fh - inset * 2;
  const frames = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cv = document.createElement('canvas');
      cv.width = w;
      cv.height = h;
      cv.getContext('2d').drawImage(img, c * fw + inset, r * fh + inset, w, h, 0, 0, w, h);
      frames.push(cv);
    }
  }
  return frames;
}

const playerSprite = new Image();
let playerFrames = null;
let playerSpriteReady = false;
playerSprite.onload = () => {
  playerFrames = sliceSpritesheet(playerSprite, SPRITE_COLS, SPRITE_ROWS, SPRITE_INSET);
  playerSpriteReady = true;
};
playerSprite.onerror = () => { playerSpriteReady = false; };
playerSprite.src = 'assets/player.png';

// ---------- Enemy sprite (optional) ----------
// "assets/zombie.png": spritesheet en cuadricula de ZOMBIE_SPRITE_COLS x
// ZOMBIE_SPRITE_ROWS celdas del mismo tamano, todas usadas como ciclo de
// caminata continuo (los enemigos siempre estan en movimiento).
const ZOMBIE_SPRITE_COLS = 4;
const ZOMBIE_SPRITE_ROWS = 2;
const ZOMBIE_FRAME_SPEED = 6; // frames de animacion por segundo (aprox)
const zombieSprite = new Image();
let zombieFrames = null;
let zombieSpriteReady = false;
zombieSprite.onload = () => {
  zombieFrames = sliceSpritesheet(zombieSprite, ZOMBIE_SPRITE_COLS, ZOMBIE_SPRITE_ROWS, SPRITE_INSET);
  zombieSpriteReady = true;
};
zombieSprite.onerror = () => { zombieSpriteReady = false; };
zombieSprite.src = 'assets/zombie.png';

// ---------- Level data ----------
function buildLevel() {
  const grid = Array.from({ length: ROWS }, () => Array(COLS).fill(' '));

  function fillGround(c0, c1) {
    for (let c = c0; c <= c1; c++) {
      grid[GROUND_ROW][c] = '#';
      grid[GROUND_ROW + 1][c] = 'D';
    }
  }
  function carvePit(c0, c1) {
    for (let c = c0; c <= c1; c++) {
      grid[GROUND_ROW][c] = ' ';
      grid[GROUND_ROW + 1][c] = ' ';
    }
  }
  function platform(c0, c1, row) {
    for (let c = c0; c <= c1; c++) grid[row][c] = 'X';
  }

  fillGround(0, COLS - 1);
  const pits = [[22, 24], [48, 50], [74, 76]];
  pits.forEach(([a, b]) => carvePit(a, b));

  platform(14, 17, 8);
  platform(30, 33, 7);
  platform(40, 43, 8);
  platform(60, 63, 7);
  platform(67, 69, 5);
  platform(88, 91, 8);

  // staircase up then down near the end
  const stair = [
    [96, 1], [97, 2], [98, 3], [99, 4],
    [100, 4], [101, 3], [102, 2], [103, 1]
  ];
  stair.forEach(([c, h]) => {
    for (let i = 0; i < h; i++) {
      grid[GROUND_ROW - 1 - i][c] = 'X';
    }
  });

  const coins = [];
  function coin(c, r) { coins.push({ x: c * TILE + TILE / 2, y: r * TILE + TILE / 2, r: 10, taken: false }); }
  [15, 16, 31, 32, 41, 42, 61, 62, 67, 68, 89, 90].forEach((c, i) => {
    const rows = [7, 7, 6, 6, 7, 7, 6, 6, 4, 4, 7, 7];
    coin(c, rows[i] ?? 7);
  });
  for (let c = 4; c <= 8; c++) coin(c, 6);
  for (let c = 105; c <= 109; c++) coin(c, 9);

  const enemyDefs = [
    { c: 8 }, { c: 18 }, { c: 31, row: 7, range: 45 }, { c: 36 },
    { c: 56 }, { c: 65 }, { c: 84 }, { c: 92 }
  ];
  const enemies = enemyDefs.map(({ c, row = GROUND_ROW, range = 70 }) => {
    const y = row * TILE - 28;
    const x = c * TILE;
    const vx = 70 * (Math.random() < 0.5 ? 1 : -1);
    return {
      x, y, w: 30, h: 28,
      vx,
      minX: x - range, maxX: x + range,
      alive: true,
      facing: vx >= 0 ? 1 : -1,
      animTime: 0,
    };
  });

  const flagCol = 106;
  return {
    grid,
    coins,
    enemies,
    flagX: flagCol * TILE,
    startX: 2 * TILE,
    startY: GROUND_ROW * TILE - 44,
  };
}

let level = buildLevel();

function isSolid(col, row) {
  if (col < 0) return true; // left wall
  if (col >= COLS) return false;
  if (row < 0) return false;
  if (row >= ROWS) return false;
  return level.grid[row][col] !== ' ';
}

// ---------- Player ----------
function freshPlayer() {
  return {
    x: level.startX, y: level.startY, w: 30, h: 44,
    vx: 0, vy: 0, onGround: false, facing: 1,
    alive: true, invincible: 0, animTime: 0,
  };
}

const game = {
  state: 'start', // start | playing | win | gameover
  score: 0,
  lives: 3,
  camX: 0,
  player: freshPlayer(),
  keys: {},
};

// ---------- Input ----------
window.addEventListener('keydown', (e) => {
  game.keys[e.code] = true;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
});
window.addEventListener('keyup', (e) => { game.keys[e.code] = false; });

function isDown(...codes) { return codes.some((c) => game.keys[c]); }

overlayBtn.addEventListener('click', () => {
  if (game.state === 'start') startGame();
  else restartGame();
});

function showOverlay(title, sub, btnText) {
  overlayTitle.textContent = title;
  overlaySub.textContent = sub;
  overlayBtn.textContent = btnText;
  overlay.classList.remove('hidden');
}
function hideOverlay() { overlay.classList.add('hidden'); }

function startGame() {
  game.state = 'playing';
  hideOverlay();
}

function restartGame() {
  level = buildLevel();
  game.score = 0;
  game.lives = 3;
  game.player = freshPlayer();
  game.state = 'playing';
  hideOverlay();
}

function loseLife() {
  game.lives--;
  if (game.lives <= 0) {
    game.state = 'gameover';
    showOverlay('Game Over', `Puntaje final: ${game.score}`, 'Reintentar');
  } else {
    game.player = freshPlayer();
  }
}

function winLevel() {
  game.state = 'win';
  showOverlay('¡Nivel completado!', `Puntaje final: ${game.score}`, 'Jugar de nuevo');
}

// ---------- Collision helpers ----------
function rectVsGridX(p) {
  const dir = Math.sign(p.vx);
  if (dir === 0) return;
  const col = dir > 0 ? Math.floor((p.x + p.w) / TILE) : Math.floor(p.x / TILE);
  const rowTop = Math.floor(p.y / TILE);
  const rowBot = Math.floor((p.y + p.h - 1) / TILE);
  for (let row = rowTop; row <= rowBot; row++) {
    if (isSolid(col, row)) {
      if (dir > 0) p.x = col * TILE - p.w;
      else p.x = (col + 1) * TILE;
      p.vx = 0;
      break;
    }
  }
}

function rectVsGridY(p) {
  const dir = Math.sign(p.vy);
  if (dir === 0) return;
  const row = dir > 0 ? Math.floor((p.y + p.h) / TILE) : Math.floor(p.y / TILE);
  const colL = Math.floor(p.x / TILE);
  const colR = Math.floor((p.x + p.w - 1) / TILE);
  for (let col = colL; col <= colR; col++) {
    if (isSolid(col, row)) {
      if (dir > 0) { p.y = row * TILE - p.h; p.onGround = true; }
      else p.y = (row + 1) * TILE;
      p.vy = 0;
      return;
    }
  }
}

// ---------- Update ----------
function updatePlayer(dt) {
  const p = game.player;
  const left = isDown('ArrowLeft', 'KeyA');
  const right = isDown('ArrowRight', 'KeyD');
  const jumpPressed = isDown('ArrowUp', 'KeyW', 'Space');

  if (left && !right) {
    p.vx -= MOVE_ACCEL * dt;
    p.facing = -1;
  } else if (right && !left) {
    p.vx += MOVE_ACCEL * dt;
    p.facing = 1;
  } else {
    const f = FRICTION * dt;
    if (p.vx > 0) p.vx = Math.max(0, p.vx - f);
    else if (p.vx < 0) p.vx = Math.min(0, p.vx + f);
  }
  p.vx = Math.max(-MAX_SPEED, Math.min(MAX_SPEED, p.vx));

  if (jumpPressed && p.onGround) {
    p.vy = -JUMP_VELOCITY;
    p.onGround = false;
  }
  if (!jumpPressed && p.vy < -JUMP_VELOCITY * JUMP_CUT_FACTOR) {
    p.vy = -JUMP_VELOCITY * JUMP_CUT_FACTOR;
  }

  p.vy += GRAVITY * dt;
  p.onGround = false;

  p.x += p.vx * dt;
  rectVsGridX(p);
  p.y += p.vy * dt;
  rectVsGridY(p);

  if (p.x < 0) p.x = 0;

  if (p.onGround && Math.abs(p.vx) > 10) {
    p.animTime += dt * (8 + (Math.abs(p.vx) / MAX_SPEED) * 6);
  } else if (p.onGround) {
    p.animTime = 0;
  }

  if (p.invincible > 0) p.invincible -= dt;

  // fell into a pit / void
  if (p.y > LEVEL_H + 100) {
    loseLife();
    return;
  }

  // reached the flag
  if (p.x + p.w / 2 >= level.flagX) {
    winLevel();
  }
}

function updateEnemies(dt) {
  for (const e of level.enemies) {
    if (!e.alive) continue;
    e.x += e.vx * dt;
    if (e.x < e.minX || e.x > e.maxX) {
      e.vx *= -1;
      e.x = Math.max(e.minX, Math.min(e.maxX, e.x));
    }
    const col = e.vx > 0 ? Math.floor((e.x + e.w) / TILE) : Math.floor(e.x / TILE);
    const row = Math.floor((e.y + e.h / 2) / TILE);
    if (isSolid(col, row)) e.vx *= -1;

    e.facing = e.vx >= 0 ? 1 : -1;
    e.animTime += dt * ZOMBIE_FRAME_SPEED;
  }
}

function rectsOverlap(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function checkEnemyCollisions() {
  const p = game.player;
  for (const e of level.enemies) {
    if (!e.alive) continue;
    if (!rectsOverlap(p, e)) continue;
    const stomp = p.vy > 0 && p.y + p.h - e.y < 18;
    if (stomp) {
      e.alive = false;
      p.vy = -JUMP_VELOCITY * 0.55;
      game.score += 50;
    } else if (p.invincible <= 0) {
      p.invincible = 1.2;
      p.vx = (p.x < e.x ? -1 : 1) * 260;
      p.vy = -380;
      loseLife();
    }
  }
}

function checkCoinCollisions() {
  const p = game.player;
  const cx = p.x + p.w / 2, cy = p.y + p.h / 2;
  for (const c of level.coins) {
    if (c.taken) continue;
    const dx = cx - c.x, dy = cy - c.y;
    if (Math.hypot(dx, dy) < c.r + 18) {
      c.taken = true;
      game.score += 10;
    }
  }
}

function updateCamera() {
  game.camX = Math.max(0, Math.min(game.player.x - canvas.width / 2, LEVEL_W - canvas.width));
}

function update(dt) {
  if (game.state !== 'playing') return;
  updatePlayer(dt);
  if (game.state !== 'playing') return;
  updateEnemies(dt);
  checkEnemyCollisions();
  checkCoinCollisions();
  updateCamera();
}

// ---------- Rendering ----------
function drawBackground() {
  ctx.fillStyle = '#5c94fc';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // parallax hills
  ctx.fillStyle = '#3aa336';
  for (let i = 0; i < 6; i++) {
    const baseX = i * 500 - (game.camX * 0.3) % 500;
    ctx.beginPath();
    ctx.arc(baseX, 420, 90, Math.PI, 0);
    ctx.fill();
  }
  // clouds
  ctx.fillStyle = '#ffffff';
  for (let i = 0; i < 8; i++) {
    const baseX = (i * 360 - (game.camX * 0.5) % 360) ;
    const y = 60 + (i % 3) * 30;
    drawCloud(baseX, y);
  }
}

function drawCloud(x, y) {
  ctx.beginPath();
  ctx.arc(x, y, 18, 0, Math.PI * 2);
  ctx.arc(x + 20, y - 8, 22, 0, Math.PI * 2);
  ctx.arc(x + 42, y, 18, 0, Math.PI * 2);
  ctx.fill();
}

function drawTiles() {
  const colStart = Math.max(0, Math.floor(game.camX / TILE) - 1);
  const colEnd = Math.min(COLS - 1, Math.ceil((game.camX + canvas.width) / TILE) + 1);
  for (let row = 0; row < ROWS; row++) {
    for (let col = colStart; col <= colEnd; col++) {
      const t = level.grid[row][col];
      if (t === ' ') continue;
      const x = col * TILE - game.camX;
      const y = row * TILE;
      if (t === '#') {
        ctx.fillStyle = '#6abf3f';
        ctx.fillRect(x, y, TILE, TILE);
        ctx.fillStyle = '#4f9a2e';
        ctx.fillRect(x, y + TILE - 6, TILE, 6);
      } else if (t === 'D') {
        ctx.fillStyle = '#9a5a2c';
        ctx.fillRect(x, y, TILE, TILE);
        ctx.strokeStyle = 'rgba(0,0,0,0.15)';
        ctx.strokeRect(x + 0.5, y + 0.5, TILE - 1, TILE - 1);
      } else if (t === 'X') {
        ctx.fillStyle = '#c97b3d';
        ctx.fillRect(x, y, TILE, TILE);
        ctx.strokeStyle = 'rgba(0,0,0,0.25)';
        ctx.strokeRect(x + 0.5, y + 0.5, TILE - 1, TILE - 1);
        ctx.fillStyle = 'rgba(255,255,255,0.15)';
        ctx.fillRect(x, y, TILE, 4);
      }
    }
  }
}

function drawCoins() {
  for (const c of level.coins) {
    if (c.taken) continue;
    const x = c.x - game.camX;
    if (x < -20 || x > canvas.width + 20) continue;
    ctx.beginPath();
    ctx.fillStyle = '#ffd23f';
    ctx.arc(x, c.y, c.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#caa11f';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}

function drawEnemies() {
  for (const e of level.enemies) {
    if (!e.alive) continue;
    const x = e.x - game.camX;
    if (x < -40 || x > canvas.width + 40) continue;
    if (zombieSpriteReady) {
      drawEnemySprite(x, e);
    } else {
      drawEnemyVector(x, e);
    }
  }
}

function drawEnemySprite(x, e) {
  const total = ZOMBIE_SPRITE_COLS * ZOMBIE_SPRITE_ROWS;
  const frameIndex = Math.floor(e.animTime) % total;
  const frame = zombieFrames[frameIndex];

  const EDW = 46, EDH = 50;
  ctx.save();
  ctx.translate(x + e.w / 2, e.y + e.h);
  ctx.scale(e.facing, 1);
  ctx.translate(-EDW / 2, -EDH);
  ctx.drawImage(frame, 0, 0, frame.width, frame.height, 0, 0, EDW, EDH);
  ctx.restore();
}

function drawEnemyVector(x, e) {
  ctx.fillStyle = '#8a4b2e';
  ctx.beginPath();
  ctx.ellipse(x + e.w / 2, e.y + e.h / 2 + 2, e.w / 2, e.h / 2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.fillRect(x + 6, e.y + 8, 6, 6);
  ctx.fillRect(x + e.w - 12, e.y + 8, 6, 6);
  ctx.fillStyle = '#000';
  ctx.fillRect(x + 8, e.y + 10, 3, 3);
  ctx.fillRect(x + e.w - 10, e.y + 10, 3, 3);
  ctx.fillStyle = '#5c2f1a';
  ctx.fillRect(x, e.y + e.h - 6, 10, 6);
  ctx.fillRect(x + e.w - 10, e.y + e.h - 6, 10, 6);
}

function drawFlag() {
  const x = level.flagX - game.camX;
  if (x < -40 || x > canvas.width + 40) return;
  const topY = (GROUND_ROW - 7) * TILE;
  const baseY = GROUND_ROW * TILE;
  ctx.strokeStyle = '#cccccc';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(x, baseY);
  ctx.lineTo(x, topY);
  ctx.stroke();
  ctx.fillStyle = game.state === 'win' ? '#2ecc71' : '#e74c3c';
  ctx.beginPath();
  ctx.moveTo(x, topY);
  ctx.lineTo(x + 34, topY + 10);
  ctx.lineTo(x, topY + 20);
  ctx.closePath();
  ctx.fill();
}

function fillRoundRect(x, y, w, h, r, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
  ctx.fill();
}

function drawPlayerShadow() {
  const p = game.player;
  const x = p.x - game.camX + p.w / 2;
  let groundY = p.y + p.h;
  const col = Math.floor((p.x + p.w / 2) / TILE);
  for (let row = Math.floor(p.y / TILE); row < ROWS; row++) {
    if (isSolid(col, row)) { groundY = row * TILE; break; }
  }
  const dist = Math.max(0, groundY - (p.y + p.h));
  const scale = Math.max(0.4, 1 - dist / 200);
  ctx.fillStyle = `rgba(0,0,0,${0.28 * scale})`;
  ctx.beginPath();
  ctx.ellipse(x, groundY + 2, 14 * scale, 4 * scale, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawPlayer() {
  const p = game.player;
  const x = p.x - game.camX;
  const blink = p.invincible > 0 && Math.floor(p.invincible * 20) % 2 === 0;
  if (blink) return;

  const grounded = p.onGround;
  const running = grounded && Math.abs(p.vx) > 10;
  const phase = running ? Math.sin(p.animTime) : 0;

  ctx.save();
  ctx.translate(x + p.w / 2, p.y + p.h / 2);
  ctx.scale(p.facing, 1);
  ctx.translate(-p.w / 2, -p.h / 2);

  const DW = 34, DH = 48;
  ctx.translate((p.w - DW) / 2, p.h - DH);

  if (playerSpriteReady) {
    drawPlayerSpriteFrame(grounded, running, p.animTime, DW, DH);
  } else {
    drawPlayerVector(grounded, phase, DW, DH);
  }

  ctx.restore();
}

function drawPlayerSpriteFrame(grounded, running, animTime, DW, DH) {
  let row = 0, col = 0;
  if (!grounded) {
    row = 2;
  } else if (running) {
    row = 1;
    col = Math.floor(animTime * SPRITE_FRAME_SPEED) % SPRITE_COLS;
  }
  const frame = playerFrames[row * SPRITE_COLS + col];
  ctx.drawImage(frame, 0, 0, frame.width, frame.height, 0, 0, DW, DH);
}

function drawPlayerVector(grounded, phase, DW, DH) {
  const skin = '#f6c28b';
  const shirt = '#e74c3c';
  const overalls = '#2a5fd6';
  const overallsDark = '#1c3f99';
  const shoe = '#4a2f1a';
  const hair = '#5c3a21';
  const capRed = '#d8312a';

  // legs
  const lift1 = !grounded ? 9 : Math.max(0, phase) * 7;
  const lift2 = !grounded ? 9 : Math.max(0, -phase) * 7;
  const legW = 12, legBottom = DH;
  fillRoundRect(4, 32 + lift1, legW, 16 - lift1, 3, overallsDark);
  fillRoundRect(18, 32 + lift2, legW, 16 - lift2, 3, overallsDark);
  fillRoundRect(4, legBottom - 6 + lift1 * 0.3, legW, 6, 2, shoe);
  fillRoundRect(18, legBottom - 6 + lift2 * 0.3, legW, 6, 2, shoe);

  // back arm
  const swing = phase * 5;
  if (!grounded) {
    fillRoundRect(-2, -8, 7, 16, 3, shirt);
  } else {
    fillRoundRect(-2, 16 - swing, 7, 16, 3, shirt);
  }

  // torso (overalls bib + shirt)
  fillRoundRect(2, 16, DW - 4, 20, 5, shirt);
  fillRoundRect(2, 22, DW - 4, 14, 4, overalls);
  fillRoundRect(8, 16, 6, 10, 2, overalls);
  fillRoundRect(DW - 14, 16, 6, 10, 2, overalls);
  ctx.fillStyle = '#ffd23f';
  ctx.beginPath();
  ctx.arc(9, 24, 1.8, 0, Math.PI * 2);
  ctx.arc(DW - 9, 24, 1.8, 0, Math.PI * 2);
  ctx.fill();

  // front arm (drawn after torso so it overlaps in front)
  if (!grounded) {
    fillRoundRect(DW - 5, -8, 7, 16, 3, shirt);
  } else {
    fillRoundRect(DW - 5, 16 + swing, 7, 16, 3, shirt);
  }
  fillRoundRect(2, 30, 8, 7, 3, skin); // back hand peek
  fillRoundRect(DW - 10, 30, 8, 7, 3, skin); // front hand peek

  // head
  fillRoundRect(6, -2, 22, 18, 6, skin);
  // sideburn
  fillRoundRect(6, 4, 4, 8, 2, hair);
  // ear
  fillRoundRect(8, 8, 4, 4, 2, '#e0a874');
  // nose
  fillRoundRect(25, 6, 6, 5, 2, skin);
  // mustache
  fillRoundRect(17, 10, 12, 4, 2, hair);
  // eye
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.ellipse(22, 5, 3.4, 3.8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#1a1a1a';
  ctx.beginPath();
  ctx.arc(23.4, 5, 1.7, 0, Math.PI * 2);
  ctx.fill();
  // eyebrow
  fillRoundRect(19, 1, 7, 2, 1, hair);

  // cap
  fillRoundRect(4, -8, 26, 11, 5, capRed);
  fillRoundRect(22, -1, 12, 5, 2, capRed); // brim
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.arc(17, -3, 3, 0, Math.PI * 2);
  ctx.fill();
}

function drawHUD() {
  ctx.fillStyle = '#000';
  ctx.font = 'bold 20px Trebuchet MS, Arial';
  ctx.fillText(`Puntos: ${game.score}`, 16, 28);
  ctx.fillText(`Vidas: ${game.lives}`, 16, 52);
}

function render() {
  drawBackground();
  drawTiles();
  drawCoins();
  drawFlag();
  drawEnemies();
  drawPlayerShadow();
  drawPlayer();
  drawHUD();
}

// ---------- Main loop ----------
let lastTime = performance.now();
function loop(now) {
  const dt = Math.min(0.033, (now - lastTime) / 1000);
  lastTime = now;
  update(dt);
  render();
  requestAnimationFrame(loop);
}

showOverlay('Super Plataformas', 'Llega a la bandera, esquiva enemigos y junta monedas', 'Jugar');
requestAnimationFrame(loop);
