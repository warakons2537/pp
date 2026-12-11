// เอฟเฟกต์เคลื่อนไหวเล็กๆ (แนว Magic UI) เขียนด้วย JS ธรรมดา
// - [data-tick="n"]   ตัวเลขนับขึ้นจาก 0 (Number Ticker)
// - .fx-ring[data-p]  วงกลมร้อยละ ค่อยๆ วิ่งถึงค่า (Circular Progress)
// - ripple            วงคลื่นตอนแตะ .btn / .apps a / .todo a
// ปิดเองเมื่อผู้ใช้ตั้งค่า "ลดการเคลื่อนไหว" ในเครื่อง
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function tick(root) {
  root.querySelectorAll('[data-tick]').forEach((el) => {
    const v = +el.dataset.tick;
    if (still() || !v) { el.textContent = v; return; }
    const t0 = performance.now(), dur = 900;
    const step = (t) => {
      const p = Math.min(1, (t - t0) / dur);
      el.textContent = Math.round(v * (1 - (1 - p) ** 3));
      if (p < 1) requestAnimationFrame(step);
    };
    el.textContent = 0;
    requestAnimationFrame(step);
  });
}

export function rings(root) {
  // เริ่มที่ 0 แล้วเปลี่ยนเป็นค่าจริงในเฟรมถัดไป ให้ transition ใน CSS ทำงาน
  requestAnimationFrame(() => requestAnimationFrame(() =>
    root.querySelectorAll('.fx-ring[data-p]').forEach((r) => r.style.setProperty('--p', r.dataset.p))));
}

// คืนฟังก์ชันถอดตัวฟัง (ใช้เป็น cleanup ของหน้า เพราะ #view ใช้ซ้ำทุกหน้า)
export function ripple(root, sel = '.btn, .apps a, .todo a') {
  const on = (e) => {
    const host = e.target.closest(sel);
    if (!host || !root.contains(host) || still()) return;
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    const b = host.getBoundingClientRect(), s = Math.max(b.width, b.height) * 2;
    const wrap = document.createElement('span');   // กรอบตัดขอบคลื่น (ไม่ตัดป้ายตัวเลขที่ยื่นออกนอกปุ่ม)
    wrap.className = 'fx-rip';
    wrap.innerHTML = `<i style="width:${s}px;height:${s}px;left:${e.clientX - b.left - s / 2}px;top:${e.clientY - b.top - s / 2}px"></i>`;
    host.appendChild(wrap);
    wrap.firstChild.addEventListener('animationend', () => wrap.remove());
  };
  root.addEventListener('pointerdown', on);
  return () => root.removeEventListener('pointerdown', on);
}

// แถบตัวกรองแบบแถวเดียว (.g-chips) มีไฮไลต์เลื่อนไปหาปุ่มที่เลือก
// ติดตั้งครั้งเดียวที่ #view: เฝ้าดูการวาดหน้าใหม่และการเปลี่ยน aria-pressed แล้วเลื่อนไฮไลต์ตาม
// จำตำแหน่งเดิมต่อแถบ (หน้าที่วาดใหม่ทั้งหน้าก็ยังเห็นไฮไลต์เลื่อนจากที่เดิม)
const segPos = new Map();
const segDone = new WeakSet();
function place(ind, p, anim) {
  ind.style.transition = anim ? '' : 'none';
  ind.style.opacity = 1; ind.style.width = `${p.w}px`; ind.style.transform = `translateX(${p.x}px)`;
  if (!anim) void ind.offsetWidth;   // ให้ตำแหน่งเริ่มต้นมีผลก่อน แล้วครั้งต่อไปจึงเลื่อน
}
function segUpdate(view) {
  view.querySelectorAll('.g-chips').forEach((g, n) => {
    g.classList.add('g-seg');
    const key = `${location.hash.split('?')[0]}|${g.getAttribute('aria-label') || n}`;
    let ind = g.querySelector(':scope > .g-seg-ind');
    if (!ind) {
      ind = document.createElement('span'); ind.className = 'g-seg-ind'; ind.setAttribute('aria-hidden', 'true');
      g.prepend(ind);
      const prev = segPos.get(key); if (prev) place(ind, prev, false);
    }
    const on = g.querySelector('.g-chip[aria-pressed="true"]');
    if (!on) { ind.style.opacity = 0; return; }
    const p = { x: on.offsetLeft, w: on.offsetWidth };
    place(ind, p, !still()); segPos.set(key, p);
    if (on.offsetLeft < g.scrollLeft || on.offsetLeft + on.offsetWidth > g.scrollLeft + g.clientWidth)
      g.scrollTo({ left: Math.max(0, on.offsetLeft - 8), behavior: still() ? 'auto' : 'smooth' });
  });
}
export function segInit(view) {
  if (!view || segDone.has(view)) return;
  segDone.add(view);
  let raf = 0;
  const run = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => segUpdate(view)); };
  new MutationObserver(run).observe(view, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-pressed'] });
  addEventListener('resize', run);
  document.fonts?.ready.then(run);
  run();
}
