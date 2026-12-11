(function () {
  // ===== STATE =====
  let balance = 100000;
  let bet = 1000;
  let isPlaying = false;
  let hasCashedOut = false;
  let multiplier = 1;
  let crashPoint = 1;
  let serverSeed = '';
  let serverHash = '';
  let gameLoop = null;
  let startTime = 0;
  let astronautX = 0;
  let astronautY = 0;

  // ===== DOM =====
  const $ = id => document.getElementById(id);
  const gameBalance = $('gameBalance');
  const settingsBalanceInput = $('settingsBalanceInput');
  const saveBalanceBtn = $('saveBalanceBtn');
  
  const betInput = $('betInput');
  const autoInput = $('autoInput');
  const actionBtn = $('actionBtn');
  const btnMain = actionBtn.querySelector('.btn-main');
  const btnSub = actionBtn.querySelector('.btn-sub');
  
  const multiplierEl = $('multiplier');
  const statusEl = $('status');
  const astronautWrap = $('astronautWrap');
  const trail = $('trail');
  const stage = $('stage');
  const crashOverlay = $('crashOverlay');
  const crashAt = $('crashAt');
  const historyBar = $('historyBar');
  
  const canvas = $('canvas');
  const ctx = canvas.getContext('2d');

  // ===== NAVIGATION TAB =====
  window.switchTab = function(tab) {
    if (isPlaying) {
      alert("Selesaikan ronde atau tunggu crash sebelum pindah tab!");
      return;
    }
    
    // Sembunyikan semua layar
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));

    // Tampilkan yang dipilih
    if (tab === 'game') {
      $('screen-game').classList.add('active');
      $('nav-game').classList.add('active');
      setTimeout(initStars, 50); // Re-calc canvas size
    } else if (tab === 'settings') {
      $('screen-settings').classList.add('active');
      $('nav-settings').classList.add('active');
      settingsBalanceInput.value = balance;
    }
  };

  // ===== SETTINGS LOGIC =====
  document.querySelectorAll('[data-preset]').forEach(btn => {
    btn.addEventListener('click', () => {
      settingsBalanceInput.value = btn.getAttribute('data-preset');
    });
  });

  saveBalanceBtn.addEventListener('click', () => {
    let val = parseInt(settingsBalanceInput.value);
    if (isNaN(val) || val < 1000) {
      alert("Saldo minimal Rp 1.000");
      return;
    }
    balance = val;
    updateBalanceUI();
    switchTab('game'); // Kembali ke game setelah simpan
  });

  function updateBalanceUI() {
    gameBalance.textContent = 'Rp ' + Math.round(balance).toLocaleString('id-ID');
  }

  // ===== CANVAS / STARS =====
  let stars = [];
  function initStars() {
    if (stage.clientWidth === 0) return;
    canvas.width = stage.clientWidth;
    canvas.height = stage.clientHeight;
    stars = [];
    for (let i = 0; i < 80; i++) {
      stars.push({
        x: Math.random() * canvas.width,
        y: Math.random() * canvas.height,
        z: Math.random() * 2 + 0.3,
        size: Math.random() * 1.5 + 0.3
      });
    }
  }

  function drawStars() {
    if (canvas.width === 0) { requestAnimationFrame(drawStars); return; }
    ctx.fillStyle = 'rgba(5, 0, 17, 0.35)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    stars.forEach(s => {
      ctx.globalAlpha = 0.3 + (s.z / 2.3) * 0.7;
      ctx.fillStyle = s.z > 1.5 ? '#b57aff' : '#ffffff';
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.size, 0, Math.PI * 2);
      ctx.fill();

      s.x -= isPlaying ? s.z * 3 : s.z * 0.3;
      if (s.x < 0) {
        s.x = canvas.width;
        s.y = Math.random() * canvas.height;
      }
    });
    ctx.globalAlpha = 1;
    requestAnimationFrame(drawStars);
  }

  window.addEventListener('resize', initStars);
  setTimeout(() => { initStars(); drawStars(); }, 50);

  // ===== CRYPTO =====
  async function sha256(str) {
    const buf = new TextEncoder().encode(str);
    const hash = await crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, '0')).join('');
  }

  function randomHex(bytes = 16) {
    const arr = new Uint8Array(bytes);
    crypto.getRandomValues(arr);
    return Array.from(arr).map(b => b.toString(16).padStart(2, '0')).join('');
  }

  async function computeCrashPoint(seed, client) {
    const hash = await sha256(seed + client);
    const intVal = parseInt(hash.slice(0, 13), 16);
    const maxVal = Math.pow(16, 13);
    const rand = intVal / maxVal;
    const houseEdge = 0.96;
    let crash = houseEdge / (1 - rand);
    crash = Math.max(1.00, Math.min(10000, crash));
    return { crashPoint: Math.floor(crash * 100) / 100 };
  }

  // ===== GAME LOGIC =====
  function updateActionBtn() {
    actionBtn.classList.remove('bet', 'cashout', 'waiting');
    actionBtn.disabled = false;

    if (isPlaying && !hasCashedOut) {
      actionBtn.classList.add('cashout');
      btnMain.textContent = 'CASH OUT';
      btnSub.textContent = 'Ambil ' + (bet * multiplier).toLocaleString('id-ID');
    } else if (isPlaying && hasCashedOut) {
      actionBtn.classList.add('waiting');
      btnMain.textContent = 'MENUNGGU';
      btnSub.textContent = 'Cashed out @ ' + cashedOutAt.toFixed(2) + 'x';
      actionBtn.disabled = true;
    } else {
      actionBtn.classList.add('bet');
      btnMain.textContent = 'PASANG TARUHAN';
      btnSub.textContent = 'Rp ' + bet.toLocaleString('id-ID');
    }
  }

  function addHistory(crash) {
    const chip = document.createElement('span');
    const cls = crash < 2 ? 'low' : crash < 10 ? 'mid' : 'high';
    chip.className = 'history-chip ' + cls + ' new';
    chip.textContent = crash.toFixed(2) + 'x';
    historyBar.prepend(chip);
    while (historyBar.children.length > 20) historyBar.removeChild(historyBar.lastChild);
  }

  async function startRound() {
    bet = parseInt(betInput.value) || 0;
    if (bet < 100) { alert('Taruhan minimal Rp 100'); return; }
    if (bet > balance) { alert('Saldo tidak cukup!'); return; }

    serverSeed = randomHex(16);
    serverHash = await sha256(serverSeed + 'player');
    const result = await computeCrashPoint(serverSeed, 'player');
    crashPoint = result.crashPoint;

    balance -= bet;
    updateBalanceUI();
    
    multiplier = 1.00;
    isPlaying = true;
    hasCashedOut = false;
    cashedOutAt = 0;
    
    multiplierEl.textContent = '1.00x';
    multiplierEl.className = 'multiplier';
    statusEl.textContent = 'TERBANG KE BULAN...';
    
    astronautWrap.classList.add('active');
    trail.classList.add('active');
    crashOverlay.classList.remove('show');

    astronautX = 15;
    astronautY = 75;
    astronautWrap.style.left = astronautX + '%';
    astronautWrap.style.top = astronautY + '%';

    updateActionBtn();

    startTime = Date.now();
    if (gameLoop) clearInterval(gameLoop);

    gameLoop = setInterval(() => {
      const elapsed = (Date.now() - startTime) / 1000;
      multiplier = Math.pow(1.0718, elapsed);

      if (multiplier >= crashPoint) {
        multiplier = crashPoint;
        multiplierEl.textContent = multiplier.toFixed(2) + 'x';
        endRound();
        return;
      }

      multiplierEl.textContent = multiplier.toFixed(2) + 'x';

      if (multiplier >= 10) multiplierEl.className = 'multiplier fire';
      else if (multiplier >= 3) multiplierEl.className = 'multiplier hot';
      else multiplierEl.className = 'multiplier';

      const progress = Math.min(1, elapsed / 25);
      astronautX = 15 + progress * 60 * (1 - progress * 0.15);
      astronautY = 75 - progress * 55;
      
      astronautWrap.style.left = astronautX + '%';
      astronautWrap.style.top = astronautY + '%';
      trail.style.transform = `translate(-50%, -50%) scale(${1 + multiplier * 0.05})`;

      if (!hasCashedOut && parseFloat(autoInput.value) > 0) {
        if (multiplier >= parseFloat(autoInput.value)) {
          doCashout();
        }
      }

      if (!hasCashedOut) {
        btnSub.textContent = 'Ambil Rp ' + Math.round(bet * multiplier).toLocaleString('id-ID');
      }
    }, 50);
  }

  function doCashout() {
    if (!isPlaying || hasCashedOut) return;
    hasCashedOut = true;
    cashedOutAt = multiplier;
    const win = bet * multiplier;
    balance += win;
    updateBalanceUI();
    
    statusEl.textContent = '✓ CASHED OUT';
    actionBtn.classList.remove('cashout');
    actionBtn.classList.add('waiting');
    btnMain.textContent = 'MENUNGGU';
    btnSub.textContent = 'Menang Rp ' + Math.round(win).toLocaleString('id-ID');
    actionBtn.disabled = true;
    
    if (navigator.vibrate) navigator.vibrate(80);
  }

  function endRound() {
    isPlaying = false;
    if (gameLoop) { clearInterval(gameLoop); gameLoop = null; }
    
    astronautWrap.classList.remove('active');
    trail.classList.remove('active');

    crashOverlay.classList.add('show');
    crashAt.textContent = '@ ' + crashPoint.toFixed(2) + 'x';

    if (!hasCashedOut) {
      statusEl.textContent = '✗ TARUHAN HANGUS';
      if (navigator.vibrate) navigator.vibrate([100, 50, 100]);
    } else {
      statusEl.textContent = 'ROUND SELESAI';
    }

    addHistory(crashPoint);
    updateActionBtn();

    setTimeout(() => {
      crashOverlay.classList.remove('show');
      multiplierEl.textContent = '1.00x';
      multiplierEl.className = 'multiplier';
      statusEl.textContent = 'PASANG TARUHAN UNTUK MULAI';
      updateActionBtn();
    }, 2500);
  }

  // ===== EVENT LISTENERS =====
  actionBtn.addEventListener('click', () => {
    if (isPlaying && !hasCashedOut) doCashout();
    else if (!isPlaying) startRound();
  });

  document.querySelectorAll('[data-qb]').forEach(btn => {
    btn.addEventListener('click', () => {
      const val = btn.getAttribute('data-qb');
      if (val === 'max') betInput.value = Math.floor(balance);
      else if (val === 'min') betInput.value = 100;
      else if (val === '1k') betInput.value = 1000;
      else if (val === '5k') betInput.value = 5000;
      else if (val === '10k') betInput.value = 10000;
    });
  });

  document.querySelectorAll('[data-op]').forEach(btn => {
    btn.addEventListener('click', () => {
      const op = btn.getAttribute('data-op');
      let val = parseInt(betInput.value) || 100;
      if (op === 'inc') val += 100;
      else val = Math.max(100, val - 100);
      betInput.value = val;
    });
  });

  betInput.addEventListener('input', () => {
    if (!isPlaying) updateActionBtn();
  });

  // Init
  updateBalanceUI();
  updateActionBtn();
})();