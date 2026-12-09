(() => {
  const MAX_HOURS = 99;
  const MAX_TOTAL_SECONDS = MAX_HOURS * 3600 + 59 * 60 + 59;
  const RING_RADIUS = 126;
  const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
  const BASE_TITLE = "倒數計時器";

  // DOM 參照
  const body = document.body;
  const timeDisplay = document.getElementById("timeDisplay");
  const statusBadge = document.getElementById("statusBadge");
  const targetEndTimeEl = document.getElementById("targetEndTime");
  const subCaption = document.getElementById("subCaption");
  const alarmBanner = document.getElementById("alarmBanner");
  const alarmActions = document.getElementById("alarmActions");
  const mainControls = document.getElementById("mainControls");
  const progressCircle = document.getElementById("progressCircle");

  const startPauseBtn = document.getElementById("startPauseBtn");
  const startPauseIcon = document.getElementById("startPauseIcon");
  const startPauseText = document.getElementById("startPauseText");
  const resetBtn = document.getElementById("resetBtn");
  const stopAlarmBtn = document.getElementById("stopAlarmBtn");
  const clearTimeBtn = document.getElementById("clearTimeBtn");
  const fullscreenBtn = document.getElementById("fullscreenBtn");

  const adjustPanel = document.getElementById("adjustPanel");
  const hoursInput = document.getElementById("hoursInput");
  const minutesInput = document.getElementById("minutesInput");
  const secondsInput = document.getElementById("secondsInput");
  const stepButtons = Array.from(document.querySelectorAll(".step-btn"));
  const presetButtons = Array.from(document.querySelectorAll(".chip-btn"));
  const quickAddButtons = Array.from(document.querySelectorAll("[data-add]"));

  const soundSelect = document.getElementById("soundSelect");
  const testSoundBtn = document.getElementById("testSoundBtn");
  const volumeSlider = document.getElementById("volumeSlider");
  const volumeValue = document.getElementById("volumeValue");
  const flashToggle = document.getElementById("flashToggle");

  // 初始化進度圓環
  progressCircle.style.strokeDasharray = `${RING_CIRCUMFERENCE}`;
  progressCircle.style.strokeDashoffset = "0";

  // 計時器狀態
  let configuredSeconds = 300; // 預設 5 分鐘
  let totalDurationMs = configuredSeconds * 1000;
  let remainingMs = totalDurationMs;
  let state = "idle"; // 'idle' | 'running' | 'paused' | 'alarming'
  let endTimestamp = null;
  let rafId = null;
  let bgIntervalId = null;
  let titleBlinkId = null;
  let titleBlinkState = false;

  // Web Audio 狀態
  let audioCtx = null;
  let alarmLoopId = null;

  function pad2(num) {
    return String(Math.max(0, Math.floor(num))).padStart(2, "0");
  }

  function splitSeconds(totalSec) {
    const clamped = Math.max(0, Math.min(MAX_TOTAL_SECONDS, Math.floor(totalSec)));
    const h = Math.floor(clamped / 3600);
    const m = Math.floor((clamped % 3600) / 60);
    const s = clamped % 60;
    return { h, m, s };
  }

  function formatMs(ms) {
    const displaySec = Math.ceil(Math.max(0, ms) / 1000);
    const { h, m, s } = splitSeconds(displaySec);
    return `${pad2(h)}:${pad2(m)}:${pad2(s)}`;
  }

  function formatClockTime(date) {
    return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
  }

  // ---- Web Audio 合成提示音 ----
  function ensureAudioContext() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!audioCtx) {
      audioCtx = new AudioCtx();
    }
    if (audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function getVolume() {
    return Number(volumeSlider.value) / 100;
  }

  function playTonePattern(type) {
    const ctx = ensureAudioContext();
    const vol = getVolume();
    if (!ctx || vol <= 0) return;

    const now = ctx.currentTime;

    if (type === "beep") {
      // 經典電子鬧鐘：四連短促高頻嗶聲
      const offsets = [0, 0.14, 0.28, 0.42];
      offsets.forEach((offset) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "square";
        osc.frequency.setValueAtTime(1046.5, now + offset); // C6

        // 稍微柔化尖銳高頻
        const filter = ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(2800, now + offset);

        gain.gain.setValueAtTime(0.0001, now + offset);
        gain.gain.exponentialRampToValueAtTime(0.24 * vol, now + offset + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.095);

        osc.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);

        osc.start(now + offset);
        osc.stop(now + offset + 0.11);
      });
    } else if (type === "chime") {
      // 清脆鐘鈴：雙音共鳴泛音
      const notes = [
        { freq: 880, offset: 0 },
        { freq: 1318.51, offset: 0.24 },
      ];
      notes.forEach(({ freq, offset }) => {
        [1, 2.01].forEach((harmonic, idx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = "sine";
          osc.frequency.setValueAtTime(freq * harmonic, now + offset);

          const peak = (idx === 0 ? 0.34 : 0.12) * vol;
          gain.gain.setValueAtTime(0.0001, now + offset);
          gain.gain.exponentialRampToValueAtTime(peak, now + offset + 0.015);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.72);

          osc.connect(gain);
          gain.connect(ctx.destination);

          osc.start(now + offset);
          osc.stop(now + offset + 0.76);
        });
      });
    } else {
      // 柔和和弦：溫暖琶音提示
      const freqs = [523.25, 659.25, 783.99, 1046.5];
      freqs.forEach((freq, i) => {
        const offset = i * 0.11;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(freq, now + offset);

        gain.gain.setValueAtTime(0.0001, now + offset);
        gain.gain.exponentialRampToValueAtTime(0.28 * vol, now + offset + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.55);

        osc.connect(gain);
        gain.connect(ctx.destination);

        osc.start(now + offset);
        osc.stop(now + offset + 0.6);
      });
    }
  }

  function startAlarmSoundLoop() {
    stopAlarmSoundLoop();
    playTonePattern(soundSelect.value);
    alarmLoopId = window.setInterval(() => {
      playTonePattern(soundSelect.value);
    }, 1150);
  }

  function stopAlarmSoundLoop() {
    if (alarmLoopId !== null) {
      clearInterval(alarmLoopId);
      alarmLoopId = null;
    }
  }

  // ---- 畫面與控制項同步 ----
  function syncInputsFromSeconds(totalSec) {
    const { h, m, s } = splitSeconds(totalSec);
    hoursInput.value = pad2(h);
    minutesInput.value = pad2(m);
    secondsInput.value = pad2(s);
    highlightMatchingPreset(totalSec);
  }

  function highlightMatchingPreset(totalSec) {
    presetButtons.forEach((btn) => {
      const presetVal = Number(btn.dataset.preset);
      btn.classList.toggle("is-active", presetVal === totalSec && state !== "running");
    });
  }

  function setAdjustDisabled(disabled) {
    adjustPanel.classList.toggle("is-locked", disabled);
    hoursInput.disabled = disabled;
    minutesInput.disabled = disabled;
    secondsInput.disabled = disabled;
    clearTimeBtn.disabled = disabled;
    stepButtons.forEach((btn) => {
      btn.disabled = disabled;
    });
    presetButtons.forEach((btn) => {
      btn.disabled = disabled;
    });
    quickAddButtons.forEach((btn) => {
      btn.disabled = disabled;
    });
  }

  function updateProgressRing() {
    const ratio = totalDurationMs > 0 ? Math.max(0, Math.min(1, remainingMs / totalDurationMs)) : 0;
    const offset = RING_CIRCUMFERENCE * (1 - ratio);
    progressCircle.style.strokeDashoffset = `${offset}`;
  }

  function updateUI() {
    const formatted = formatMs(remainingMs);
    timeDisplay.textContent = formatted;
    updateProgressRing();

    const isWarning = state === "running" && remainingMs > 0 && remainingMs <= 10000;
    body.classList.toggle("is-warning", isWarning);
    body.classList.toggle("is-alarming", state === "alarming");
    body.classList.toggle("flash-enabled", flashToggle.checked);

    alarmBanner.hidden = state !== "alarming";
    alarmActions.hidden = state !== "alarming";
    mainControls.hidden = state === "alarming";
    subCaption.hidden = state === "alarming";

    if (state === "idle") {
      statusBadge.textContent = "待命";
      statusBadge.className = "status-badge is-idle";
      subCaption.textContent = remainingMs > 0 ? "調整時間後點擊「開始」" : "請先設定倒數時間";
      targetEndTimeEl.textContent = "";
      startPauseText.textContent = "開始";
      startPauseBtn.classList.remove("is-running");
      startPauseIcon.innerHTML = '<polygon points="7,5 20,12 7,19" />';
      startPauseBtn.disabled = remainingMs <= 0;
      setAdjustDisabled(false);
      document.title = BASE_TITLE;
    } else if (state === "running") {
      statusBadge.textContent = isWarning ? "即將結束" : "倒數中";
      statusBadge.className = "status-badge is-running";
      subCaption.textContent = isWarning ? "最後倒數！" : "計時進行中...";
      if (endTimestamp !== null) {
        const endDate = new Date(Date.now() + remainingMs);
        targetEndTimeEl.textContent = `預計結束 ${formatClockTime(endDate)}`;
      }
      startPauseText.textContent = "暫停";
      startPauseBtn.classList.add("is-running");
      startPauseIcon.innerHTML = '<rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" />';
      startPauseBtn.disabled = false;
      setAdjustDisabled(true);
      document.title = `${formatted} - ${BASE_TITLE}`;
    } else if (state === "paused") {
      statusBadge.textContent = "已暫停";
      statusBadge.className = "status-badge is-paused";
      subCaption.textContent = "點擊「繼續」或調整剩餘時間";
      targetEndTimeEl.textContent = "";
      startPauseText.textContent = "繼續";
      startPauseBtn.classList.remove("is-running");
      startPauseIcon.innerHTML = '<polygon points="7,5 20,12 7,19" />';
      startPauseBtn.disabled = remainingMs <= 0;
      setAdjustDisabled(false);
      document.title = `[暫停] ${formatted} - ${BASE_TITLE}`;
    } else if (state === "alarming") {
      statusBadge.textContent = "時間到";
      statusBadge.className = "status-badge is-alarm";
      targetEndTimeEl.textContent = "倒數結束";
      setAdjustDisabled(true);
    }
  }

  // ---- 計時引擎（防背景分頁漂移） ----
  function stopTimers() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (bgIntervalId !== null) {
      clearInterval(bgIntervalId);
      bgIntervalId = null;
    }
  }

  function startTitleBlink() {
    stopTitleBlink();
    titleBlinkState = true;
    document.title = "⏰ 時間到！";
    titleBlinkId = window.setInterval(() => {
      titleBlinkState = !titleBlinkState;
      document.title = titleBlinkState ? "⏰ 時間到！" : "🔴 倒數結束！";
    }, 700);
  }

  function stopTitleBlink() {
    if (titleBlinkId !== null) {
      clearInterval(titleBlinkId);
      titleBlinkId = null;
    }
  }

  function triggerAlarm() {
    stopTimers();
    remainingMs = 0;
    endTimestamp = null;
    state = "alarming";
    updateUI();
    startTitleBlink();
    startAlarmSoundLoop();
  }

  function tick() {
    if (state !== "running" || endTimestamp === null) return;
    const now = performance.now();
    remainingMs = Math.max(0, endTimestamp - now);

    if (remainingMs <= 0) {
      triggerAlarm();
      return;
    }

    updateUI();
    rafId = requestAnimationFrame(tick);
  }

  function startTimer() {
    if (remainingMs <= 0) return;
    ensureAudioContext();
    state = "running";
    endTimestamp = performance.now() + remainingMs;
    updateUI();

    stopTimers();
    rafId = requestAnimationFrame(tick);
    // 背景分頁時 rAF 會暫停，以 interval 確保準時響鈴
    bgIntervalId = window.setInterval(() => {
      if (state !== "running" || endTimestamp === null) return;
      remainingMs = Math.max(0, endTimestamp - performance.now());
      if (remainingMs <= 0) {
        triggerAlarm();
      } else if (document.hidden) {
        document.title = `${formatMs(remainingMs)} - ${BASE_TITLE}`;
      }
    }, 200);
  }

  function pauseTimer() {
    if (state !== "running") return;
    remainingMs = Math.max(0, endTimestamp - performance.now());
    endTimestamp = null;
    stopTimers();
    state = "paused";
    syncInputsFromSeconds(Math.ceil(remainingMs / 1000));
    updateUI();
  }

  function stopAlarmAndReset() {
    stopAlarmSoundLoop();
    stopTitleBlink();
    stopTimers();
    endTimestamp = null;
    state = "idle";
    totalDurationMs = configuredSeconds * 1000;
    remainingMs = totalDurationMs;
    syncInputsFromSeconds(configuredSeconds);
    updateUI();
  }

  // ---- 手動調整時間處理 ----
  function applyEditedSeconds(newTotalSec, updateConfigured = true) {
    const clamped = Math.max(0, Math.min(MAX_TOTAL_SECONDS, Math.floor(newTotalSec)));
    if (state === "idle" || updateConfigured) {
      configuredSeconds = clamped;
      totalDurationMs = clamped * 1000;
    } else if (state === "paused") {
      totalDurationMs = Math.max(totalDurationMs, clamped * 1000);
    }
    remainingMs = clamped * 1000;
    syncInputsFromSeconds(clamped);
    updateUI();
  }

  function readSecondsFromInputs() {
    const h = Math.max(0, Math.min(MAX_HOURS, parseInt(hoursInput.value, 10) || 0));
    const m = Math.max(0, Math.min(59, parseInt(minutesInput.value, 10) || 0));
    const s = Math.max(0, Math.min(59, parseInt(secondsInput.value, 10) || 0));
    return h * 3600 + m * 60 + s;
  }

  function sanitizeNumericInput(inputEl, maxVal) {
    const digitsOnly = inputEl.value.replace(/\D/g, "").slice(0, 2);
    if (digitsOnly === "") {
      inputEl.value = "";
      return;
    }
    let val = parseInt(digitsOnly, 10);
    if (val > maxVal) val = maxVal;
    inputEl.value = String(val);
  }

  function handleUnitInput(inputEl, maxVal) {
    if (state === "running" || state === "alarming") return;
    sanitizeNumericInput(inputEl, maxVal);
    const total = readSecondsFromInputs();
    if (state === "idle") {
      configuredSeconds = total;
      totalDurationMs = total * 1000;
    } else {
      totalDurationMs = Math.max(totalDurationMs, total * 1000);
    }
    remainingMs = total * 1000;
    highlightMatchingPreset(total);
    updateUI();
  }

  function handleUnitBlur(inputEl, maxVal) {
    const val = Math.max(0, Math.min(maxVal, parseInt(inputEl.value, 10) || 0));
    inputEl.value = pad2(val);
    const total = readSecondsFromInputs();
    applyEditedSeconds(total, state === "idle");
  }

  function stepUnit(unit, delta) {
    if (state === "running" || state === "alarming") return;
    ensureAudioContext();
    let { h, m, s } = splitSeconds(Math.ceil(remainingMs / 1000));
    if (unit === "hours") {
      h = (h + delta + (MAX_HOURS + 1)) % (MAX_HOURS + 1);
    } else if (unit === "minutes") {
      m = (m + delta + 60) % 60;
    } else if (unit === "seconds") {
      s = (s + delta + 60) % 60;
    }
    const total = h * 3600 + m * 60 + s;
    applyEditedSeconds(total, state === "idle");
  }

  // ---- 事件綁定 ----
  startPauseBtn.addEventListener("click", () => {
    if (state === "running") {
      pauseTimer();
    } else if (state === "idle" || state === "paused") {
      startTimer();
    }
  });

  resetBtn.addEventListener("click", () => {
    stopAlarmAndReset();
  });

  stopAlarmBtn.addEventListener("click", () => {
    stopAlarmAndReset();
  });

  clearTimeBtn.addEventListener("click", () => {
    if (state === "running" || state === "alarming") return;
    state = "idle";
    applyEditedSeconds(0, true);
  });

  hoursInput.addEventListener("input", () => handleUnitInput(hoursInput, MAX_HOURS));
  minutesInput.addEventListener("input", () => handleUnitInput(minutesInput, 59));
  secondsInput.addEventListener("input", () => handleUnitInput(secondsInput, 59));

  hoursInput.addEventListener("blur", () => handleUnitBlur(hoursInput, MAX_HOURS));
  minutesInput.addEventListener("blur", () => handleUnitBlur(minutesInput, 59));
  secondsInput.addEventListener("blur", () => handleUnitBlur(secondsInput, 59));

  [hoursInput, minutesInput, secondsInput].forEach((input) => {
    input.addEventListener("focus", () => input.select());
    input.addEventListener("keydown", (e) => {
      const unit =
        input === hoursInput ? "hours" : input === minutesInput ? "minutes" : "seconds";
      if (e.key === "ArrowUp") {
        e.preventDefault();
        stepUnit(unit, 1);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        stepUnit(unit, -1);
      } else if (e.key === "Enter") {
        input.blur();
        if (remainingMs > 0) startTimer();
      }
    });
  });

  stepButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      stepUnit(btn.dataset.unit, Number(btn.dataset.delta));
    });
  });

  presetButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      if (state === "running" || state === "alarming") return;
      ensureAudioContext();
      state = "idle";
      applyEditedSeconds(Number(btn.dataset.preset), true);
    });
  });

  quickAddButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      if (state === "running" || state === "alarming") return;
      ensureAudioContext();
      const currentSec = Math.ceil(remainingMs / 1000);
      const nextSec = Math.max(0, Math.min(MAX_TOTAL_SECONDS, currentSec + Number(btn.dataset.add)));
      applyEditedSeconds(nextSec, state === "idle");
    });
  });

  volumeSlider.addEventListener("input", () => {
    volumeValue.textContent = `${volumeSlider.value}%`;
  });

  flashToggle.addEventListener("change", () => {
    body.classList.toggle("flash-enabled", flashToggle.checked);
  });

  testSoundBtn.addEventListener("click", () => {
    ensureAudioContext();
    playTonePattern(soundSelect.value);
  });

  fullscreenBtn.addEventListener("click", () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  });

  // 全域快捷鍵
  window.addEventListener("keydown", (e) => {
    const targetTag = e.target?.tagName;
    const isEditingField =
      targetTag === "INPUT" || targetTag === "SELECT" || targetTag === "TEXTAREA";

    if (state === "alarming" && (e.key === "Escape" || e.key === " " || e.key === "Enter")) {
      e.preventDefault();
      stopAlarmAndReset();
      return;
    }

    if (isEditingField) return;

    if (e.code === "Space") {
      e.preventDefault();
      if (state === "running") {
        pauseTimer();
      } else if (remainingMs > 0) {
        startTimer();
      }
    } else if (e.key === "r" || e.key === "R") {
      e.preventDefault();
      stopAlarmAndReset();
    } else if (e.key === "Escape" && state === "alarming") {
      e.preventDefault();
      stopAlarmAndReset();
    }
  });

  // 初始渲染
  syncInputsFromSeconds(configuredSeconds);
  updateUI();
})();
