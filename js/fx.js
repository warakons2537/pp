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
