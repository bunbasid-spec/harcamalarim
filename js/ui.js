import { APP_VERSION } from "./config.js";

let toastTimer = null;
export function showToast(msg, duration = 2400) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), duration);
}

export function openModal(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.add("open");
  document.body.classList.add("modal-open");
}

export function closeModal(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.remove("open");
  if (!document.querySelector(".modal.open")) {
    document.body.classList.remove("modal-open");
  }
}

export function openCenterModal(html) {
  const box = document.getElementById("centerModalBox");
  const modal = document.getElementById("centerModal");
  if (!box || !modal) return;
  box.innerHTML = html;
  modal.classList.add("open");
}

export function closeCenterModal() {
  const modal = document.getElementById("centerModal");
  if (modal) modal.classList.remove("open");
}

/* =========================================================
   EVENT DELEGATION TABANLI SWIPE MOTORU
   ========================================================= */
let openSwipeContainer = null;
let swipeDrag = null;

export function closeAllSwipes() {
  if (!openSwipeContainer) return;
  const card = openSwipeContainer.querySelector(".item-card, .swcard");
  if (card) {
    card.style.transition = "";
    card.style.transform = "translateX(0px)";
  }
  openSwipeContainer.classList.remove("swiped", "swiping");
  openSwipeContainer = null;
}

export function initGlobalSwipeEngine() {
  const root = document.getElementById("appContent");
  if (!root) return;

  root.addEventListener("pointerdown", (e) => {
    const swBtn = e.target.closest(".swipe-btn, .swb");
    if (swBtn) return;

    const card = e.target.closest(".item-card, .swcard");
    const container = card ? card.closest(".swipe-container, .swc") : null;

    if (openSwipeContainer && openSwipeContainer !== container) {
      closeAllSwipes();
    }

    if (!container || !card) {
      swipeDrag = null;
      return;
    }

    const actions = container.querySelector(".swipe-actions, .swa");
    const maxW = actions ? (actions.offsetWidth || 150) : 150;

    swipeDrag = {
      card,
      container,
      maxW,
      startX: e.clientX,
      startY: e.clientY,
      pointerId: e.pointerId,
      base: container === openSwipeContainer ? -maxW : 0,
      dx: 0,
      lock: null
    };
  });

  root.addEventListener("pointermove", (e) => {
    if (!swipeDrag || e.pointerId !== swipeDrag.pointerId) return;
    const dx = e.clientX - swipeDrag.startX;
    const dy = e.clientY - swipeDrag.startY;

    if (swipeDrag.lock === null) {
      if (Math.abs(dx) > 7 && Math.abs(dx) > Math.abs(dy)) {
        swipeDrag.lock = "h";
        try { swipeDrag.card.setPointerCapture(e.pointerId); } catch {}
        swipeDrag.card.style.transition = "none";
        swipeDrag.container.classList.add("swiping");
      } else if (Math.abs(dy) > 7) {
        swipeDrag = null;
        return;
      }
    }

    if (swipeDrag.lock === "h") {
      const clamped = Math.max(-(swipeDrag.maxW + 24), Math.min(0, swipeDrag.base + dx));
      swipeDrag.card.style.transform = `translateX(${clamped}px)`;
      swipeDrag.dx = dx;
    }
  });

  const finishSwipe = () => {
    if (!swipeDrag) return;
    const s = swipeDrag;
    swipeDrag = null;
    if (s.lock !== "h") return;

    s.card.style.transition = "";
    s.container.classList.remove("swiping");
    s.container.dataset.justSwiped = "1";
    setTimeout(() => { delete s.container.dataset.justSwiped; }, 80);

    const shouldOpen = s.base === 0 ? s.dx < -35 : s.dx < 35;
    if (shouldOpen) {
      s.card.style.transform = `translateX(-${s.maxW}px)`;
      s.container.classList.add("swiped");
      s.container.classList.remove("open");
      const acc = s.container.querySelector(".accordion-body, .acc");
      if (acc) acc.classList.remove("open");
      openSwipeContainer = s.container;
    } else {
      s.card.style.transform = "translateX(0px)";
      s.container.classList.remove("swiped");
      if (openSwipeContainer === s.container) openSwipeContainer = null;
    }
  };

  root.addEventListener("pointerup", finishSwipe);
  root.addEventListener("pointercancel", finishSwipe);

  root.addEventListener("click", (e) => {
    if (openSwipeContainer && !e.target.closest(".swipe-btn, .swb")) {
      const c = e.target.closest(".swipe-container, .swc");
      if (c === openSwipeContainer && !c.dataset.justSwiped) {
        closeAllSwipes();
        e.stopPropagation();
      }
    }
  }, true);
}

/* =========================================================
   POINTER EVENTS TABANLI FAB & LONG-PRESS MENÜSÜ
   ========================================================= */
export function initFabEngine({ onTap, onAction }) {
  const fab = document.getElementById("mainFab");
  const menu = document.getElementById("fabMenu");
  const backdrop = document.getElementById("fabBackdrop");
  const verEl = document.getElementById("fabMenuVersion");
  if (verEl) verEl.textContent = `Sürüm ${APP_VERSION}`;

  if (!fab || !menu || !backdrop) return;

  let timer = null;
  let ringTimer = null;
  let longPressed = false;
  let startX = 0;
  let startY = 0;

  const showMenu = () => {
    menu.classList.add("open");
    backdrop.classList.add("open");
    fab.classList.remove("pressing");
    if (navigator.vibrate) navigator.vibrate(35);
  };

  const hideMenu = () => {
    menu.classList.remove("open");
    backdrop.classList.remove("open");
  };

  fab.addEventListener("contextmenu", (e) => e.preventDefault());

  fab.addEventListener("pointerdown", (e) => {
    if (e.button && e.button !== 0) return;
    longPressed = false;
    startX = e.clientX;
    startY = e.clientY;
    clearTimeout(timer);
    clearTimeout(ringTimer);

    ringTimer = setTimeout(() => fab.classList.add("pressing"), 110);
    timer = setTimeout(() => {
      longPressed = true;
      showMenu();
    }, 420);
  });

  fab.addEventListener("pointermove", (e) => {
    if (!timer) return;
    if (Math.hypot(e.clientX - startX, e.clientY - startY) > 10) {
      clearTimeout(timer);
      clearTimeout(ringTimer);
      timer = null;
      fab.classList.remove("pressing");
    }
  });

  const endPress = () => {
    clearTimeout(timer);
    clearTimeout(ringTimer);
    timer = null;
    fab.classList.remove("pressing");
    if (!longPressed) {
      hideMenu();
      onTap();
    }
    longPressed = false;
  };

  fab.addEventListener("pointerup", endPress);
  fab.addEventListener("pointercancel", () => {
    clearTimeout(timer);
    clearTimeout(ringTimer);
    timer = null;
    fab.classList.remove("pressing");
    longPressed = false;
  });

  backdrop.addEventListener("click", hideMenu);
  menu.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-fab-act]");
    if (!btn) return;
    const act = btn.getAttribute("data-fab-act");
    hideMenu();
    onAction(act);
  });
}

/* =========================================================
   PULL TO REFRESH
   ========================================================= */
export function initPullToRefresh(onRefresh) {
  const indicator = document.getElementById("pullIndicator");
  const arc = document.getElementById("pullRingArc");
  const content = document.getElementById("appContent");
  if (!indicator || !content) return;

  const CIRC = 62.83;
  let startY = 0;
  let pulling = false;
  let thresholdHit = false;

  document.addEventListener("touchstart", (e) => {
    if (document.querySelector(".modal.open, .cmodal.open")) {
      pulling = false;
      return;
    }
    const tlView = document.getElementById("viewTimeline");
    const tlList = document.getElementById("timelineListContainer");
    const isTimeline = tlView && tlView.style.display !== "none";
    const scrollTop = isTimeline && tlList
      ? tlList.scrollTop
      : (window.pageYOffset || document.documentElement.scrollTop || 0);
    if (scrollTop <= 1 && e.touches[0]) {
      startY = e.touches[0].clientY;
      pulling = true;
      thresholdHit = false;
    } else {
      pulling = false;
      startY = 0;
    }
  }, { passive: true });

  document.addEventListener("touchmove", (e) => {
    if (!pulling || !e.touches[0] || startY === 0) return;
    const tlView = document.getElementById("viewTimeline");
    const tlList = document.getElementById("timelineListContainer");
    if (tlView && tlView.style.display !== "none" && tlList && tlList.scrollTop > 2) {
      resetPullIndicator();
      pulling = false;
      startY = 0;
      return;
    }
    const dist = e.touches[0].clientY - startY;
    if (dist > 25) {
      const progress = Math.min(1, (dist - 25) / 95);
      const offset = Math.min(68, (dist - 25) * 0.36);
      const pullY = Math.round(progress * 18);
      const scale = 0.75 + 0.25 * progress;

      content.style.transform = `translateY(${offset}px)`;
      indicator.style.opacity = String(progress);
      indicator.style.transform = `translateX(-50%) translateY(${pullY}px) scale(${scale})`;
      if (arc) arc.style.strokeDashoffset = (CIRC * (1 - progress)).toFixed(2);

      if (progress >= 1 && !thresholdHit) {
        thresholdHit = true;
        indicator.classList.add("ready");
        if (navigator.vibrate) navigator.vibrate(25);
      } else if (progress < 1 && thresholdHit) {
        thresholdHit = false;
        indicator.classList.remove("ready");
      }
    }
  }, { passive: true });

  document.addEventListener("touchend", async (e) => {
    if (!pulling || startY === 0) return;
    const endY = e.changedTouches[0] ? e.changedTouches[0].clientY : startY;
    const dist = endY - startY;
    pulling = false;
    startY = 0;
    thresholdHit = false;

    if (dist > 120) {
      content.style.transform = "translateY(52px)";
      indicator.style.opacity = "1";
      indicator.style.transform = "translateX(-50%) translateY(14px) scale(1)";
      indicator.classList.remove("ready");
      if (arc) arc.style.strokeDashoffset = "16";
      indicator.classList.add("rotating");
      try {
        await onRefresh();
      } finally {
        resetPullIndicator();
      }
    } else {
      resetPullIndicator();
    }
  }, { passive: true });
}

export function resetPullIndicator() {
  const indicator = document.getElementById("pullIndicator");
  const arc = document.getElementById("pullRingArc");
  const content = document.getElementById("appContent");
  if (content) content.style.transform = "translateY(0px)";
  if (indicator) {
    indicator.classList.remove("rotating", "ready");
    indicator.style.opacity = "0";
    indicator.style.transform = "translateX(-50%) translateY(-10px) scale(0.75)";
  }
  if (arc) arc.style.strokeDashoffset = "62.83";
}
