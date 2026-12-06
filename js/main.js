/**
 * DS Visualizer 3D — Shared UI & Utility Module
 * Handles navigation, light/dark theme toggle, scroll reveal, tabs,
 * code copying, status bar, pseudocode highlighting, operation log,
 * speed control, and cancellable async animation runner.
 */

export const NIGHT_LAKE_BG_URL = './assets/night-lake-bg.jpg';
export const LAKE_BOAT_URL = './assets/boat.png';

/**
 * Mounts the unified full-page starry night-lake background with the animated
 * wooden rowboat gliding smoothly across the water on every page.
 */
function mountNightLakeBackground() {
  if (document.querySelector('.night-lake-backdrop')) return;
  const backdrop = document.createElement('div');
  backdrop.className = 'night-lake-backdrop';
  backdrop.setAttribute('aria-hidden', 'true');
  backdrop.innerHTML = `
    <img class="night-lake-img" src="${NIGHT_LAKE_BG_URL}" alt="" loading="eager" decoding="async" />
    <div class="night-lake-twinkle"></div>
    <div class="night-lake-lantern"></div>
    <div class="lake-boat-track">
      <div class="lake-boat-mover">
        <div class="lake-boat-bob">
          <div class="lake-boat-wake"></div>
          <img class="lake-boat-reflection" src="${LAKE_BOAT_URL}" alt="" loading="eager" decoding="async" />
          <img class="lake-boat-hull" src="${LAKE_BOAT_URL}" alt="" loading="eager" decoding="async" />
        </div>
      </div>
    </div>
    <div class="night-lake-scrim"></div>
  `;
  document.body.prepend(backdrop);
}

const THEME_STORAGE_KEY = 'ds-visualizer-3d-theme';

/**
 * Returns true if the user's OS requests reduced motion.
 */
export function prefersReducedMotion() {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/**
 * Reads current active theme ('dark' or 'light').
 */
export function getCurrentTheme() {
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

/**
 * Applies theme to <html>, saves to localStorage, and notifies 3D scenes.
 */
export function applyTheme(theme) {
  const normalized = theme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = normalized;
  try {
    localStorage.setItem(THEME_STORAGE_KEY, normalized);
  } catch {
    // Ignore storage errors in restricted contexts
  }

  const toggleBtn = document.getElementById('theme-toggle');
  if (toggleBtn) {
    const isLight = normalized === 'light';
    toggleBtn.setAttribute('aria-label', isLight ? 'Switch to dark theme' : 'Switch to light theme');
    toggleBtn.setAttribute('title', isLight ? 'Switch to dark theme' : 'Switch to light theme');
    toggleBtn.innerHTML = isLight ? '🌙' : '☀️';
  }

  window.dispatchEvent(new CustomEvent('ds-theme-change', { detail: { theme: normalized } }));
}

/**
 * Initializes all shared UI behavior on every page.
 */
export function initCommonUI() {
  // 1. Restore saved theme (default: dark)
  let savedTheme = 'dark';
  try {
    savedTheme = localStorage.getItem(THEME_STORAGE_KEY) || 'dark';
  } catch {
    savedTheme = 'dark';
  }
  applyTheme(savedTheme);

  const themeBtn = document.getElementById('theme-toggle');
  themeBtn?.addEventListener('click', () => {
    applyTheme(getCurrentTheme() === 'dark' ? 'light' : 'dark');
  });

  // 2. Mobile hamburger menu
  const navToggle = document.getElementById('nav-toggle');
  const navLinks = document.getElementById('nav-links');
  if (navToggle && navLinks) {
    const closeMenu = () => {
      navLinks.classList.remove('open');
      navToggle.setAttribute('aria-expanded', 'false');
    };

    navToggle.addEventListener('click', () => {
      const isOpen = navLinks.classList.toggle('open');
      navToggle.setAttribute('aria-expanded', String(isOpen));
    });

    navLinks.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', closeMenu);
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && navLinks.classList.contains('open')) {
        closeMenu();
        navToggle.focus();
      }
    });

    document.addEventListener('click', (e) => {
      if (
        navLinks.classList.contains('open') &&
        !navLinks.contains(e.target) &&
        !navToggle.contains(e.target)
      ) {
        closeMenu();
      }
    });
  }

  // 3. Mount unified starry night-lake + animated moving boat background across all pages
  mountNightLakeBackground();

  // 4. Scroll-reveal animations
  const revealEls = document.querySelectorAll('.reveal');
  if (prefersReducedMotion() || !('IntersectionObserver' in window)) {
    revealEls.forEach((el) => el.classList.add('revealed'));
  } else {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('revealed');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08, rootMargin: '0px 0px -24px 0px' }
    );
    revealEls.forEach((el) => observer.observe(el));
  }

  // 5. Accessible Tab Groups ([data-tabs])
  document.querySelectorAll('[data-tabs]').forEach((group) => {
    const tabs = Array.from(group.querySelectorAll(':scope > .tabs-header [role="tab"], :scope > [role="tablist"] [role="tab"]'));
    const panels = tabs
      .map((t) => document.getElementById(t.getAttribute('aria-controls')))
      .filter(Boolean);

    const activate = (targetTab) => {
      tabs.forEach((tab) => {
        const selected = tab === targetTab;
        tab.setAttribute('aria-selected', String(selected));
        tab.tabIndex = selected ? 0 : -1;
      });
      panels.forEach((panel) => {
        panel.hidden = panel.id !== targetTab.getAttribute('aria-controls');
      });
    };

    tabs.forEach((tab, idx) => {
      tab.addEventListener('click', () => activate(tab));
      tab.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          const dir = e.key === 'ArrowRight' ? 1 : -1;
          const next = tabs[(idx + dir + tabs.length) % tabs.length];
          activate(next);
          next.focus();
        }
      });
    });
  });

  // 6. Code Copy Buttons ([data-copy-target])
  document.querySelectorAll('[data-copy-target]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const targetId = btn.getAttribute('data-copy-target');
      const codeEl = document.getElementById(targetId);
      if (!codeEl) return;
      const text = codeEl.textContent || '';
      const original = btn.innerHTML;
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
        } else {
          const ta = document.createElement('textarea');
          ta.value = text;
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          ta.remove();
        }
        btn.innerHTML = '✓ Copied';
        setTimeout(() => {
          btn.innerHTML = original;
        }, 1600);
      } catch {
        btn.innerHTML = 'Copy failed';
        setTimeout(() => {
          btn.innerHTML = original;
        }, 1600);
      }
    });
  });

  // 7. Canvas Expand / Fullscreen Button
  document.querySelectorAll('[data-expand-stage]').forEach((btn) => {
    const stageId = btn.getAttribute('data-expand-stage');
    const stage = document.getElementById(stageId);
    if (!stage) return;

    btn.addEventListener('click', () => {
      const expanded = stage.classList.toggle('is-expanded');
      btn.setAttribute('aria-pressed', String(expanded));
      btn.textContent = expanded ? '✕ Exit Focus' : '⛶ Focus';
      window.dispatchEvent(new Event('resize'));
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && stage.classList.contains('is-expanded')) {
        stage.classList.remove('is-expanded');
        btn.setAttribute('aria-pressed', 'false');
        btn.textContent = '⛶ Focus';
        window.dispatchEvent(new Event('resize'));
      }
    });
  });

  // 8. "My Profile" full-screen space showcase modal + falling stars onto Earth (Home page)
  const openProfileBtn = document.getElementById('btn-my-profile');
  const profileModal = document.getElementById('profile-modal');
  const closeProfileBtn = document.getElementById('btn-close-profile');
  const exploreFromProfileBtn = document.getElementById('btn-profile-explore');
  const profileVideo = document.getElementById('profile-bg-video');
  const starsCanvas = document.getElementById('profile-stars-canvas');

  // Animated falling / shooting stars descending toward Earth's glowing blue horizon
  function createFallingStarsController(canvas) {
    if (!canvas) return { start() {}, stop() {} };
    const ctx = canvas.getContext('2d');
    let rafId = null;
    let width = 0;
    let height = 0;
    let ambientStars = [];
    let meteors = [];
    let impacts = [];
    let lastTime = 0;

    // Approximates the curved Earth horizon arc along the bottom of profile-bg.mp4
    const earthHorizonY = (x) => {
      const nx = (x - width * 0.5) / (width * 0.52);
      return height * (0.61 + 0.34 * nx * nx);
    };

    const spawnMeteor = (prewarm = false) => {
      // Fall gently diagonally downward toward Earth's curved atmosphere
      const startX = Math.random() * width * 1.05 - width * 0.025;
      const startY = prewarm ? Math.random() * height * 0.45 : -20 - Math.random() * height * 0.12;
      const dir = startX > width * 0.5 ? -1 : 1;
      const angle = Math.PI / 2 + dir * (0.22 + Math.random() * 0.28);
      const speed = 260 + Math.random() * 280; // px per second
      const length = 70 + Math.random() * 115;
      return {
        x: startX,
        y: startY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        length,
        radius: 1.4 + Math.random() * 1.4,
        alpha: 0.72 + Math.random() * 0.28,
        hue: Math.random() > 0.35 ? '#e0f2fe' : '#bae6fd',
      };
    };

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      ambientStars = Array.from({ length: 78 }, () => {
        const sx = Math.random() * width;
        const maxY = Math.max(40, earthHorizonY(sx) - 18);
        return {
          x: sx,
          y: Math.random() * maxY,
          r: 0.6 + Math.random() * 1.35,
          phase: Math.random() * Math.PI * 2,
          speed: 1.1 + Math.random() * 2.2,
        };
      });
    };

    const tick = (now) => {
      rafId = requestAnimationFrame(tick);
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      ctx.clearRect(0, 0, width, height);

      // 1. Twinkling deep-space stars above Earth
      for (const s of ambientStars) {
        const a = 0.25 + 0.65 * (0.5 + 0.5 * Math.sin(now * 0.001 * s.speed + s.phase));
        ctx.fillStyle = `rgba(224, 242, 254, ${a.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }

      if (prefersReducedMotion()) return;

      // Keep 9-11 active falling stars gracefully streaking toward Earth
      while (meteors.length < 10) {
        meteors.push(spawnMeteor(false));
      }

      // 2. Update & draw falling stars
      for (let i = meteors.length - 1; i >= 0; i--) {
        const m = meteors[i];
        m.x += m.vx * dt;
        m.y += m.vy * dt;

        const speedMag = Math.hypot(m.vx, m.vy) || 1;
        const tailX = m.x - (m.vx / speedMag) * m.length;
        const tailY = m.y - (m.vy / speedMag) * m.length;

        const grad = ctx.createLinearGradient(m.x, m.y, tailX, tailY);
        grad.addColorStop(0, `rgba(255, 255, 255, ${m.alpha})`);
        grad.addColorStop(0.28, `rgba(125, 211, 252, ${(m.alpha * 0.72).toFixed(3)})`);
        grad.addColorStop(1, 'rgba(56, 189, 248, 0)');

        ctx.strokeStyle = grad;
        ctx.lineWidth = m.radius * 1.45;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(m.x, m.y);
        ctx.lineTo(tailX, tailY);
        ctx.stroke();

        // Bright glowing star head
        const headGlow = ctx.createRadialGradient(m.x, m.y, 0, m.x, m.y, m.radius * 5.2);
        headGlow.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
        headGlow.addColorStop(0.35, 'rgba(186, 230, 253, 0.65)');
        headGlow.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.fillStyle = headGlow;
        ctx.beginPath();
        ctx.arc(m.x, m.y, m.radius * 5.2, 0, Math.PI * 2);
        ctx.fill();

        // Atmospheric entry flash when reaching Earth's curved blue horizon
        const horizon = earthHorizonY(m.x);
        if (m.y >= horizon || m.x < -120 || m.x > width + 120 || m.y > height + 60) {
          if (m.y >= horizon && m.x > 0 && m.x < width && horizon < height) {
            impacts.push({ x: m.x, y: horizon, life: 1.0, maxR: 16 + Math.random() * 14 });
          }
          meteors.splice(i, 1);
        }
      }

      // 3. Soft atmospheric glow flashes on Earth's horizon where falling stars land
      for (let i = impacts.length - 1; i >= 0; i--) {
        const imp = impacts[i];
        imp.life -= dt * 1.9;
        if (imp.life <= 0) {
          impacts.splice(i, 1);
          continue;
        }
        const r = imp.maxR * (1.25 - imp.life * 0.75);
        const g = ctx.createRadialGradient(imp.x, imp.y, 0, imp.x, imp.y, r);
        g.addColorStop(0, `rgba(255, 255, 255, ${(imp.life * 0.85).toFixed(3)})`);
        g.addColorStop(0.45, `rgba(125, 211, 252, ${(imp.life * 0.55).toFixed(3)})`);
        g.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(imp.x, imp.y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    const start = () => {
      resize();
      window.addEventListener('resize', resize);
      meteors = Array.from({ length: 8 }, () => spawnMeteor(true));
      impacts = [];
      lastTime = performance.now();
      if (rafId === null) rafId = requestAnimationFrame(tick);
    };

    const stop = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      window.removeEventListener('resize', resize);
      ctx.clearRect(0, 0, width, height);
    };

    return { start, stop };
  }

  const starsCtrl = createFallingStarsController(starsCanvas);

  if (openProfileBtn && profileModal) {
    const openProfile = () => {
      profileModal.hidden = false;
      requestAnimationFrame(() => profileModal.classList.add('open'));
      openProfileBtn.setAttribute('aria-expanded', 'true');
      document.body.style.overflow = 'hidden';
      starsCtrl.start();
      if (profileVideo) {
        profileVideo.currentTime = 0;
        profileVideo.play().catch(() => {});
      }
      closeProfileBtn?.focus();
    };

    const closeProfile = (scrollToTopics = false) => {
      profileModal.classList.remove('open');
      openProfileBtn.setAttribute('aria-expanded', 'false');
      document.body.style.overflow = '';
      setTimeout(() => {
        if (!profileModal.classList.contains('open')) {
          profileModal.hidden = true;
          profileVideo?.pause?.();
          starsCtrl.stop();
        }
      }, 340);
      if (scrollToTopics) {
        document.getElementById('topics')?.scrollIntoView({ behavior: 'smooth' });
      } else {
        openProfileBtn.focus();
      }
    };

    openProfileBtn.addEventListener('click', openProfile);
    closeProfileBtn?.addEventListener('click', () => closeProfile(false));
    exploreFromProfileBtn?.addEventListener('click', () => closeProfile(true));

    profileModal.addEventListener('click', (e) => {
      if (e.target === profileModal) closeProfile(false);
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && profileModal.classList.contains('open')) {
        closeProfile(false);
      }
    });
  }
}

/**
 * Status & Narration bar helper.
 */
export function createStatusBar(el) {
  const textEl = el?.querySelector('.status-text') || el;
  return {
    set(message, type = 'info') {
      if (!el) return;
      el.dataset.type = type;
      if (textEl) textEl.textContent = message;
    },
  };
}

/**
 * Operation Log controller.
 */
export function createLogger(listEl, clearBtnEl) {
  const MAX_ITEMS = 80;

  const log = (message, type = 'info') => {
    if (!listEl) return;
    const empty = listEl.querySelector('.log-empty');
    if (empty) empty.remove();

    const li = document.createElement('li');
    li.className = 'op-log-item';
    li.dataset.type = type;

    const now = new Date();
    const ts = [now.getHours(), now.getMinutes(), now.getSeconds()]
      .map((n) => String(n).padStart(2, '0'))
      .join(':');

    const timeSpan = document.createElement('span');
    timeSpan.className = 'op-log-time';
    timeSpan.textContent = ts;

    const msgSpan = document.createElement('span');
    msgSpan.textContent = message;

    li.append(timeSpan, msgSpan);
    listEl.prepend(li);

    while (listEl.children.length > MAX_ITEMS) {
      listEl.lastElementChild.remove();
    }
  };

  const clear = () => {
    if (!listEl) return;
    listEl.innerHTML = '<li class="op-log-item log-empty">Operations will appear here.</li>';
  };

  clearBtnEl?.addEventListener('click', clear);

  return { log, clear };
}

/**
 * Pseudocode viewer with synchronized active-line highlighting.
 */
export function createPseudocode(containerEl, titleEl = null) {
  let lineEls = [];

  const setAlgorithm = (title, lines) => {
    if (titleEl && title) titleEl.textContent = title;
    if (!containerEl) return;
    containerEl.innerHTML = '';
    lineEls = lines.map((line, i) => {
      const row = document.createElement('div');
      row.className = 'pseudo-line';
      row.dataset.line = String(i + 1);

      const num = document.createElement('span');
      num.className = 'pseudo-line-num';
      num.textContent = String(i + 1);

      const code = document.createElement('span');
      code.textContent = line;

      row.append(num, code);
      containerEl.appendChild(row);
      return row;
    });
  };

  const highlight = (lineNumber) => {
    lineEls.forEach((row, idx) => {
      const active = lineNumber === idx + 1;
      row.classList.toggle('active-line', active);
      if (active) {
        row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    });
  };

  return { setAlgorithm, highlight };
}

/**
 * Animation speed controller linked to a range slider.
 */
export function createSpeedController(sliderEl, valueEl) {
  const updateLabel = () => {
    if (sliderEl && valueEl) {
      valueEl.textContent = `${Number(sliderEl.value).toFixed(2).replace(/\.00$/, '.0')}×`;
    }
  };
  sliderEl?.addEventListener('input', updateLabel);
  updateLabel();

  return {
    getMultiplier() {
      return sliderEl ? Math.max(0.25, Number(sliderEl.value) || 1) : 1;
    },
    duration(baseMs) {
      const scaled = Math.round(baseMs / this.getMultiplier());
      return Math.max(60, scaled);
    },
  };
}

/**
 * Sentinel error thrown when a running animation is intentionally cancelled.
 */
export class CancelledError extends Error {
  constructor() {
    super('Animation cancelled');
    this.name = 'CancelledError';
  }
}

export function isCancelledError(err) {
  return err instanceof CancelledError || err?.name === 'CancelledError';
}

/**
 * Token-based cancellable async runner so pressing Reset/Clear/another button
 * mid-animation cleanly stops the active sequence without corrupting state.
 */
export function createAsyncRunner() {
  let token = 0;
  let activeTimeouts = new Set();
  let runningDemo = false;

  const cancel = () => {
    token += 1;
    runningDemo = false;
    activeTimeouts.forEach((entry) => {
      clearTimeout(entry.id);
      entry.reject(new CancelledError());
    });
    activeTimeouts.clear();
    return token;
  };

  const begin = (isDemo = false) => {
    cancel();
    runningDemo = isDemo;
    return token;
  };

  const isStale = (t) => t !== token;

  const assertActive = (t) => {
    if (t !== token) throw new CancelledError();
  };

  const sleep = (ms, t) =>
    new Promise((resolve, reject) => {
      if (t !== token) {
        reject(new CancelledError());
        return;
      }
      const entry = { id: null, reject };
      entry.id = setTimeout(() => {
        activeTimeouts.delete(entry);
        if (t !== token) {
          reject(new CancelledError());
        } else {
          resolve();
        }
      }, ms);
      activeTimeouts.add(entry);
    });

  return {
    begin,
    cancel,
    isStale,
    assertActive,
    sleep,
    isDemoRunning: () => runningDemo,
    endDemo: (t) => {
      if (t === token) runningDemo = false;
    },
    currentToken: () => token,
  };
}

/**
 * Binds the Enter key on one or more inputs to trigger a callback.
 */
export function bindEnterKey(inputs, callback) {
  const list = Array.isArray(inputs) ? inputs : [inputs];
  list.filter(Boolean).forEach((el) => {
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        callback();
      }
    });
  });
}

/**
 * Parses an integer from an input field with optional bounds.
 */
export function parseIntInput(inputEl, { min = -999, max = 999, label = 'Value' } = {}) {
  const raw = inputEl?.value?.trim() ?? '';
  if (raw === '') return { ok: false, error: `Please enter a ${label.toLowerCase()}.` };
  const num = Number(raw);
  if (!Number.isInteger(num)) {
    return { ok: false, error: `${label} must be a whole number.` };
  }
  if (num < min || num > max) {
    return { ok: false, error: `${label} must be between ${min} and ${max}.` };
  }
  return { ok: true, value: num };
}

// Auto-initialize shared UI once DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initCommonUI);
} else {
  initCommonUI();
}
