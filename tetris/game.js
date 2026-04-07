(function () {
  'use strict';

  const COLS = 10;
  const ROWS = 20;
  const CELL = 30;

  const COLORS = {
    I: '#00f0f0',
    O: '#f0f000',
    T: '#a000f0',
    S: '#00f000',
    Z: '#f00000',
    J: '#0000f0',
    L: '#f0a000',
  };

  const TYPE_ORDER = ['I', 'O', 'T', 'S', 'Z', 'J', 'L'];

  /** Each rotation: list of [dr, dc] from piece anchor (r, c). */
  const SHAPES = {
    I: [
      [[0, 0], [0, 1], [0, 2], [0, 3]],
      [[0, 2], [1, 2], [2, 2], [3, 2]],
      [[3, 0], [3, 1], [3, 2], [3, 3]],
      [[0, 1], [1, 1], [2, 1], [3, 1]],
    ],
    O: [
      [[0, 0], [0, 1], [1, 0], [1, 1]],
      [[0, 0], [0, 1], [1, 0], [1, 1]],
      [[0, 0], [0, 1], [1, 0], [1, 1]],
      [[0, 0], [0, 1], [1, 0], [1, 1]],
    ],
    T: [
      [[0, 1], [1, 0], [1, 1], [1, 2]],
      [[0, 0], [1, 0], [1, 1], [2, 0]],
      [[0, 0], [0, 1], [0, 2], [1, 1]],
      [[0, 1], [1, 1], [1, 2], [2, 1]],
    ],
    S: [
      [[0, 1], [0, 2], [1, 0], [1, 1]],
      [[0, 1], [1, 0], [1, 1], [2, 1]],
      [[1, 0], [1, 1], [2, 1], [2, 2]],
      [[0, 0], [1, 0], [1, 1], [2, 1]],
    ],
    Z: [
      [[0, 0], [0, 1], [1, 1], [1, 2]],
      [[0, 1], [1, 0], [1, 1], [2, 0]],
      [[1, 0], [1, 1], [2, 1], [2, 2]],
      [[0, 2], [1, 1], [1, 2], [2, 1]],
    ],
    J: [
      [[0, 0], [1, 0], [1, 1], [1, 2]],
      [[0, 0], [0, 1], [1, 0], [2, 0]],
      [[1, 0], [1, 1], [1, 2], [2, 2]],
      [[0, 1], [1, 1], [2, 0], [2, 1]],
    ],
    L: [
      [[0, 2], [1, 0], [1, 1], [1, 2]],
      [[0, 0], [1, 0], [2, 0], [2, 1]],
      [[1, 0], [1, 1], [1, 2], [2, 0]],
      [[0, 0], [0, 1], [1, 1], [2, 1]],
    ],
  };

  const LINE_SCORES = [0, 40, 100, 300, 1200];
  const LINES_PER_LEVEL = 10;
  const BASE_DROP_MS = 800;
  const MIN_DROP_MS = 120;
  const SOFT_DROP_MS = 50;

  const boardCanvas = document.getElementById('board');
  const nextCanvas = document.getElementById('next');
  const scoreEl = document.getElementById('score');
  const linesEl = document.getElementById('lines');
  const levelEl = document.getElementById('level');
  const statusEl = document.getElementById('status');

  const bctx = boardCanvas.getContext('2d');
  const nctx = nextCanvas.getContext('2d');

  let board;
  let piece;
  let nextType;
  let score;
  let linesCleared;
  let level;
  let paused;
  let gameOver;
  let lastTick;
  let dropAccumulator;
  let keysDown;
  let softDropHeld;

  function emptyBoard() {
    const b = [];
    for (let r = 0; r < ROWS; r++) {
      b[r] = [];
      for (let c = 0; c < COLS; c++) b[r][c] = 0;
    }
    return b;
  }

  function randomType() {
    return TYPE_ORDER[(Math.random() * TYPE_ORDER.length) | 0];
  }

  function getCells(type, rot) {
    return SHAPES[type][rot & 3];
  }

  function pieceCells(p) {
    return getCells(p.type, p.rot);
  }

  function spawnOffset(type, rot) {
    const cells = getCells(type, rot);
    let minR = 99;
    let minC = 99;
    let maxC = -99;
    for (let i = 0; i < cells.length; i++) {
      const dr = cells[i][0];
      const dc = cells[i][1];
      if (dr < minR) minR = dr;
      if (dc < minC) minC = dc;
      if (dc > maxC) maxC = dc;
    }
    const width = maxC - minC + 1;
    const col = ((COLS - width) / 2) | 0;
    return { r: -minR, c: col - minC };
  }

  function collides(br, bc, type, rot) {
    const cells = getCells(type, rot);
    for (let i = 0; i < cells.length; i++) {
      const r = br + cells[i][0];
      const c = bc + cells[i][1];
      if (c < 0 || c >= COLS || r >= ROWS) return true;
      if (r >= 0 && board[r][c]) return true;
    }
    return false;
  }

  const WALL_KICKS = [0, -1, 1, -2, 2];

  function tryRotate() {
    if (!piece || gameOver || paused) return;
    const nextRot = (piece.rot + 1) & 3;
    for (let k = 0; k < WALL_KICKS.length; k++) {
      const dc = WALL_KICKS[k];
      if (!collides(piece.r, piece.c + dc, piece.type, nextRot)) {
        piece.rot = nextRot;
        piece.c += dc;
        return;
      }
    }
  }

  function tryMove(dRow, dCol) {
    if (!piece || gameOver || paused) return false;
    if (collides(piece.r + dRow, piece.c + dCol, piece.type, piece.rot)) {
      return false;
    }
    piece.r += dRow;
    piece.c += dCol;
    return true;
  }

  function lockPiece() {
    const cells = pieceCells(piece);
    const t = piece.type;
    for (let i = 0; i < cells.length; i++) {
      const r = piece.r + cells[i][0];
      const c = piece.c + cells[i][1];
      if (r >= 0 && r < ROWS && c >= 0 && c < COLS) {
        board[r][c] = t;
      }
    }
    clearLines();
    spawnPiece();
  }

  function clearLines() {
    let cleared = 0;
    for (let r = ROWS - 1; r >= 0; ) {
      let full = true;
      for (let c = 0; c < COLS; c++) {
        if (!board[r][c]) {
          full = false;
          break;
        }
      }
      if (full) {
        cleared++;
        for (let rr = r; rr > 0; rr--) {
          for (let c = 0; c < COLS; c++) board[rr][c] = board[rr - 1][c];
        }
        for (let c = 0; c < COLS; c++) board[0][c] = 0;
      } else {
        r--;
      }
    }
    if (cleared > 0) {
      linesCleared += cleared;
      score += LINE_SCORES[cleared] * level;
      level = 1 + ((linesCleared / LINES_PER_LEVEL) | 0);
      scoreEl.textContent = String(score);
      linesEl.textContent = String(linesCleared);
      levelEl.textContent = String(level);
    }
  }

  function spawnPiece() {
    const type = nextType;
    nextType = randomType();
    const rot = 0;
    const off = spawnOffset(type, rot);
    piece = { type, rot, r: off.r, c: off.c };
    if (collides(piece.r, piece.c, piece.type, piece.rot)) {
      piece = null;
      gameOver = true;
      statusEl.textContent = 'Game over — press R to restart';
      statusEl.className = 'status gameover';
    }
  }

  function hardDrop() {
    if (!piece || gameOver || paused) return;
    while (tryMove(1, 0)) {
      score += 2;
    }
    scoreEl.textContent = String(score);
    lockPiece();
  }

  function ghostPosition() {
    if (!piece) return null;
    let gr = piece.r;
    while (!collides(gr + 1, piece.c, piece.type, piece.rot)) gr++;
    return gr;
  }

  function drawCell(ctx, x, y, color, alpha) {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.fillRect(x + 1, y + 1, CELL - 2, CELL - 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, CELL - 1, CELL - 1);
    ctx.globalAlpha = 1;
  }

  function drawBoard() {
    bctx.fillStyle = '#1a1d26';
    bctx.fillRect(0, 0, boardCanvas.width, boardCanvas.height);

    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const t = board[r][c];
        if (t) {
          drawCell(bctx, c * CELL, r * CELL, COLORS[t], 1);
        }
      }
    }

    if (piece && !gameOver) {
      const gr = ghostPosition();
      const cells = pieceCells(piece);
      for (let i = 0; i < cells.length; i++) {
        const r = gr + cells[i][0];
        const c = piece.c + cells[i][1];
        if (r >= 0) {
          drawCell(bctx, c * CELL, r * CELL, COLORS[piece.type], 0.22);
        }
      }
      for (let i = 0; i < cells.length; i++) {
        const r = piece.r + cells[i][0];
        const c = piece.c + cells[i][1];
        if (r >= 0) {
          drawCell(bctx, c * CELL, r * CELL, COLORS[piece.type], 1);
        }
      }
    }

    if (paused && !gameOver) {
      bctx.fillStyle = 'rgba(0,0,0,0.55)';
      bctx.fillRect(0, 0, boardCanvas.width, boardCanvas.height);
      bctx.fillStyle = '#f0c674';
      bctx.font = 'bold 28px system-ui,sans-serif';
      bctx.textAlign = 'center';
      bctx.textBaseline = 'middle';
      bctx.fillText('Paused', boardCanvas.width / 2, boardCanvas.height / 2);
    }
  }

  function drawNext() {
    const w = nextCanvas.width;
    const h = nextCanvas.height;
    nctx.fillStyle = '#1a1d26';
    nctx.fillRect(0, 0, w, h);
    if (!nextType) return;
    const cells = getCells(nextType, 0);
    let minR = 99;
    let minC = 99;
    let maxR = -99;
    let maxC = -99;
    for (let i = 0; i < cells.length; i++) {
      const dr = cells[i][0];
      const dc = cells[i][1];
      if (dr < minR) minR = dr;
      if (dc < minC) minC = dc;
      if (dr > maxR) maxR = dr;
      if (dc > maxC) maxC = dc;
    }
    const bw = maxC - minC + 1;
    const bh = maxR - minR + 1;
    const scale = Math.min(w / (bw * CELL), h / (bh * CELL), 1) * 0.85;
    const cs = CELL * scale;
    const ox = (w - bw * cs) / 2 - minC * cs;
    const oy = (h - bh * cs) / 2 - minR * cs;
    const color = COLORS[nextType];
    for (let i = 0; i < cells.length; i++) {
      const dr = cells[i][0];
      const dc = cells[i][1];
      const x = ox + dc * cs;
      const y = oy + dr * cs;
      nctx.fillStyle = color;
      nctx.fillRect(x + 1, y + 1, cs - 2, cs - 2);
      nctx.strokeStyle = 'rgba(255,255,255,0.25)';
      nctx.strokeRect(x + 0.5, y + 0.5, cs - 1, cs - 1);
    }
  }

  function dropIntervalMs() {
    const ms = BASE_DROP_MS - (level - 1) * 70;
    return Math.max(MIN_DROP_MS, ms);
  }

  function tickGravity(dt) {
    if (!piece || gameOver || paused) return;
    const interval = softDropHeld ? SOFT_DROP_MS : dropIntervalMs();
    dropAccumulator += dt;
    while (dropAccumulator >= interval) {
      dropAccumulator -= interval;
      if (!tryMove(1, 0)) {
        lockPiece();
        break;
      }
    }
  }

  function loop(ts) {
    if (lastTick == null) lastTick = ts;
    const dt = ts - lastTick;
    lastTick = ts;
    if (!gameOver && !paused) tickGravity(dt);
    drawBoard();
    drawNext();
    requestAnimationFrame(loop);
  }

  function resetGame() {
    board = emptyBoard();
    score = 0;
    linesCleared = 0;
    level = 1;
    paused = false;
    gameOver = false;
    dropAccumulator = 0;
    lastTick = null;
    nextType = randomType();
    spawnPiece();
    scoreEl.textContent = '0';
    linesEl.textContent = '0';
    levelEl.textContent = '1';
    statusEl.textContent = '';
    statusEl.className = 'status';
  }

  function togglePause() {
    if (gameOver) return;
    paused = !paused;
    if (paused) {
      statusEl.textContent = 'Paused — press P to resume';
      statusEl.className = 'status paused';
    } else {
      statusEl.textContent = '';
      statusEl.className = 'status';
      lastTick = null;
    }
  }

  keysDown = Object.create(null);
  softDropHeld = false;

  window.addEventListener('keydown', function (e) {
    if (e.key === 'r' || e.key === 'R') {
      resetGame();
      e.preventDefault();
      return;
    }
    if (e.key === 'p' || e.key === 'P') {
      togglePause();
      e.preventDefault();
      return;
    }
    if (gameOver) return;

    const k = e.key;
    if (k === 'ArrowDown') {
      keysDown.down = true;
      softDropHeld = true;
      dropAccumulator = SOFT_DROP_MS;
      e.preventDefault();
      return;
    }
    if (paused) return;

    if (k === 'ArrowLeft') {
      tryMove(0, -1);
      e.preventDefault();
    } else if (k === 'ArrowRight') {
      tryMove(0, 1);
      e.preventDefault();
    } else if (k === 'ArrowUp') {
      tryRotate();
      e.preventDefault();
    } else if (k === ' ') {
      hardDrop();
      e.preventDefault();
    }
  });

  window.addEventListener('keyup', function (e) {
    if (e.key === 'ArrowDown') {
      keysDown.down = false;
      softDropHeld = false;
      dropAccumulator = 0;
    }
  });

  resetGame();
  requestAnimationFrame(loop);
})();
