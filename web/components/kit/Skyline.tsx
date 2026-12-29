"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type * as THREE_NS from "three";

/**
 * Contribution graph that rises into a skyline (after @desdivj on Kites Motion). Decisions per day sit as a flat
 * heatmap of round dots; switching to 3D tips the board to isometric (35° up, turned 45°) and every dot rises into a
 * round bar, week by week, fading from 40% to full as it grows. Back to Grid, the bars sink first, then the board lies
 * flat again. One InstancedMesh of cylinders, an orthographic camera, unlit colours that match the dots, and it only
 * renders while something moves. Lime is paid; the more of a day was stopped, the more it leans to red.
 * With reduced motion it opens in Grid and switches without the in-between.
 */
export interface Day { day: number; paid: number; stopped: number }

const BG = 0x0e0e0d, EMPTY = 0x262624, LIME = 0xbbfe2f, LIME_LOW = 0x3d5410, RED = 0xff5232, RED_LOW = 0x5a2216;
const DAY = 86400;
const ease = (x: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
const inOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

export default function Skyline({ days, zh }: { days: Day[]; zh: boolean }) {
  const t = (en: string, cn: string) => (zh ? cn : en);
  const host = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<"grid" | "3d">("grid");
  const api = useRef<{ go: (m: "grid" | "3d") => void } | null>(null);
  const modeRef = useRef(mode);
  const seen = useRef(false);
  modeRef.current = mode;

  // weeks × 7, Monday first, from the first week with a decision to this week (at least 20, so it reads as a year-style strip)
  const cells = useMemo(() => {
    const today = Math.floor(Date.now() / 1000 / DAY);
    const monday = (d: number) => d - ((d + 3) % 7); // day 0 (1970-01-01) was a Thursday
    const first = days.length ? Math.min(...days.map((d) => d.day)) : today;
    const end = monday(today) + 6;
    let start = monday(first);
    if ((end + 1 - start) / 7 < 20) start = end + 1 - 20 * 7;
    const weeks = Math.min(26, (end + 1 - start) / 7);
    start = end + 1 - weeks * 7;
    const by = new Map(days.map((d) => [d.day, d]));
    const out: { day: number; w: number; r: number; paid: number; stopped: number; future: boolean }[] = [];
    for (let w = 0; w < weeks; w++) for (let r = 0; r < 7; r++) {
      const day = start + w * 7 + r, d = by.get(day);
      out.push({ day, w, r, paid: d?.paid ?? 0, stopped: d?.stopped ?? 0, future: day > today });
    }
    return { weeks, out };
  }, [days]);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let dead = false;
    let cleanup = () => {};
    import("three").then((THREE: typeof THREE_NS) => {
      if (dead) return;
      const { weeks, out } = cells;
      const max = Math.max(1, ...out.map((c) => c.paid + c.stopped));
      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "low-power" });
      renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
      renderer.setClearColor(BG, 1);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      el.prepend(renderer.domElement);
      const scene = new THREE.Scene();
      const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, -100, 100);
      const geo = new THREE.CylinderGeometry(0.42, 0.42, 1, 28, 1);
      geo.translate(0, 0.5, 0);
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      const mesh = new THREE.InstancedMesh(geo, mat, out.length); // the paid part, on top
      const low = new THREE.InstancedMesh(geo, mat, out.length); // the stopped part, underneath
      scene.add(mesh, low);
      // tops a shade lighter than the sides, so the round bars read as solids without any lighting
      const capGeo = new THREE.CircleGeometry(0.42, 28);
      capGeo.rotateX(-Math.PI / 2);
      const caps = new THREE.InstancedMesh(capGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }), out.length);
      scene.add(caps);

      const hex = (c: number) => new THREE.Color(c);
      const bg = hex(BG);
      // one colour scale per outcome, 4 steps + empty = 5, like the dots; a bar is the day's stopped share in red under
      // its paid share in lime, and seen from above (the flat grid) a dot takes the colour of whichever outcome won the day
      const level = (n: number) => Math.ceil((Math.log(1 + n) / Math.log(1 + max)) * 4) / 4;
      const target = out.map((c) => {
        const n = c.paid + c.stopped;
        if (!n) return { top: hex(c.future ? 0x141413 : EMPTY), flat: hex(c.future ? 0x141413 : EMPTY), red: hex(RED), h: 0, share: 0 };
        const lv = level(n);
        const lime = hex(LIME_LOW).lerp(hex(LIME), lv), red = hex(RED_LOW).lerp(hex(RED), lv);
        return { top: c.paid ? lime : red, flat: c.paid >= c.stopped ? lime : red, red, h: 0.25 + 4.2 * Math.sqrt(n / max), share: c.stopped / n };
      });
      const ox = (weeks - 1) / 2, oz = 3;
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
      const tmp = new THREE.Color(), tmp2 = new THREE.Color();
      let view = 0, rise = 0;

      const place = () => {
        out.forEach((c, i) => {
          const g = target[i];
          const local = ease((rise * 1.5 - (c.w / Math.max(1, weeks)) * 0.5) * 2);
          const h = Math.max(0.02, g.h * local), hs = h * g.share;
          p.set(c.w - ox, 0, c.r - oz); s.set(1, Math.max(0.0001, hs), 1);
          low.setMatrixAt(i, m4.compose(p, q, s));
          p.y = hs; s.set(1, Math.max(0.0001, h - hs), 1);
          mesh.setMatrixAt(i, m4.compose(p, q, s));
          p.y = h + 0.001; s.set(1, 1, 1);
          caps.setMatrixAt(i, m4.compose(p, q, s));
          // bars fade from 40% to full as they grow; flat dots are full
          const a = g.h && view > 0.01 ? 0.4 + 0.6 * local : 1;
          tmp.copy(g.flat).lerp(g.top, Math.min(1, view * 2));
          caps.setColorAt(i, tmp.lerp(bg, 1 - a));
          mesh.setColorAt(i, tmp2.copy(g.top).lerp(bg, 1 - a).multiplyScalar(0.72));
          low.setColorAt(i, tmp2.copy(g.red).lerp(bg, 1 - a).multiplyScalar(0.72));
        });
        for (const m of [mesh, low, caps]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
      };

      const corners = (hgt: number) => {
        const pts: THREE_NS.Vector3[] = [];
        for (const x of [-ox - 0.5, ox + 0.5]) for (const z of [-oz - 0.5, oz + 0.5]) for (const y of [0, hgt]) pts.push(new THREE.Vector3(x, y, z));
        return pts;
      };
      const tallest = Math.max(...target.map((g) => g.h));
      const frame = () => {
        const w = el.clientWidth, h = el.clientHeight;
        const el35 = THREE.MathUtils.degToRad(89.9 - (89.9 - 35) * view), az = THREE.MathUtils.degToRad(45 * view);
        cam.position.set(Math.sin(az) * Math.cos(el35) * 40, Math.sin(el35) * 40, Math.cos(az) * Math.cos(el35) * 40);
        cam.up.set(0, 1, 0);
        cam.lookAt(0, 0, 0);
        cam.updateMatrixWorld();
        // fit the board (and, as it tips, the tallest bar) into the box
        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
        for (const c of corners(tallest * view)) { c.applyMatrix4(cam.matrixWorldInverse); x0 = Math.min(x0, c.x); x1 = Math.max(x1, c.x); y0 = Math.min(y0, c.y); y1 = Math.max(y1, c.y); }
        const pad = 1.08, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
        let hw = ((x1 - x0) / 2) * pad, hh = ((y1 - y0) / 2) * pad;
        if (hw / hh > w / h) hh = hw / (w / h); else hw = hh * (w / h);
        cam.left = cx - hw; cam.right = cx + hw; cam.top = cy + hh; cam.bottom = cy - hh;
        cam.updateProjectionMatrix();
        renderer.render(scene, cam);
      };
      const size = () => { renderer.setSize(el.clientWidth, el.clientHeight, false); frame(); };

      let raf = 0, tl: { from: [number, number]; to: [number, number]; t0: number; seq: "up" | "down" } | null = null;
      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const tick = (now: number) => {
        raf = 0;
        if (!tl) return;
        const k = (now - tl.t0) / 1000;
        // up: tip (0.7 s), then rise (1.1 s); down: sink (0.6 s), then lie flat (0.6 s)
        if (tl.seq === "up") { view = tl.from[0] + (1 - tl.from[0]) * inOut(Math.min(1, k / 0.7)); rise = k < 0.7 ? tl.from[1] : tl.from[1] + (1 - tl.from[1]) * Math.min(1, (k - 0.7) / 1.1); }
        else { rise = tl.from[1] * (1 - inOut(Math.min(1, k / 0.6))); view = k < 0.6 ? tl.from[0] : tl.from[0] * (1 - inOut(Math.min(1, (k - 0.6) / 0.6))); }
        place(); frame();
        if ((tl.seq === "up" && k < 1.8) || (tl.seq === "down" && k < 1.2)) raf = requestAnimationFrame(tick); else tl = null;
      };
      api.current = {
        go: (m) => {
          if (still) { view = rise = m === "3d" ? 1 : 0; place(); frame(); return; }
          tl = { from: [view, rise], to: [0, 0], t0: performance.now(), seq: m === "3d" ? "up" : "down" };
          if (!raf) raf = requestAnimationFrame(tick);
        },
      };
      // rebuilt (new data, new language) while already in 3D: open there, without replaying the rise
      if (modeRef.current === "3d") view = rise = 1;
      place(); size();
      const ro = new ResizeObserver(size);
      ro.observe(el);

      // hover: the day under the pointer, from the instance the ray hits
      const ray = new THREE.Raycaster(), v2 = new THREE.Vector2();
      const move = (e: PointerEvent) => {
        const r = renderer.domElement.getBoundingClientRect();
        v2.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
        ray.setFromCamera(v2, cam);
        const hit = ray.intersectObjects([caps, mesh, low], false)[0];
        const tp = tip.current;
        if (!tp) return;
        if (hit?.instanceId == null) { tp.style.opacity = "0"; return; }
        const c = out[hit.instanceId];
        const date = new Date(c.day * DAY * 1000).toLocaleDateString(zh ? "zh-CN" : "en-US", { month: "short", day: "numeric", timeZone: "UTC" });
        const n = c.paid + c.stopped;
        tp.textContent = c.future ? date : n ? (zh ? `${date}：${n} 次决策，放行 ${c.paid}，拦截 ${c.stopped}` : `${date}: ${n} decision${n > 1 ? "s" : ""}, ${c.paid} paid, ${c.stopped} stopped`) : (zh ? `${date}：没有决策` : `${date}: no decisions`);
        tp.style.transform = `translate(${e.clientX - r.left + 14}px, ${e.clientY - r.top + 14}px)`;
        tp.style.opacity = "1";
      };
      const leave = () => { if (tip.current) tip.current.style.opacity = "0"; };
      renderer.domElement.addEventListener("pointermove", move);
      renderer.domElement.addEventListener("pointerleave", leave);

      // the first time it is seen, the board tips and rises by itself (not with reduced motion: that opens in Grid)
      let io: IntersectionObserver | null = null;
      if (!still) {
        if (!seen.current) {
          io = new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting)) { io?.disconnect(); seen.current = true; setTimeout(() => { if (!dead) setMode("3d"); }, 500); } }, { threshold: 0.5 });
          io.observe(el);
        }
      }
      cleanup = () => {
        cancelAnimationFrame(raf); ro.disconnect(); io?.disconnect();
        renderer.domElement.removeEventListener("pointermove", move);
        renderer.domElement.removeEventListener("pointerleave", leave);
        renderer.dispose(); geo.dispose(); capGeo.dispose(); mat.dispose(); mesh.dispose(); low.dispose(); caps.dispose();
        renderer.domElement.remove(); api.current = null;
      };
    });
    return () => { dead = true; cleanup(); };
  }, [cells, zh]);

  useEffect(() => { api.current?.go(mode); }, [mode]);

  return (
    <div className="sky">
      <div className="sky-bar">
        <div className="sky-legend"><span><i className="lo" />{t("Few", "较少")}</span><span><i className="hi" />{t("Paid", "放行")}</span><span><i className="rd" />{t("Stopped", "拦截")}</span></div>
        <div className="sky-switch" role="radiogroup" aria-label={t("View", "视图")} data-on={mode}>
          <i aria-hidden="true" />
          <button role="radio" aria-checked={mode === "3d"} onClick={() => setMode("3d")}>3D</button>
          <button role="radio" aria-checked={mode === "grid"} onClick={() => setMode("grid")}>{t("Grid", "网格")}</button>
        </div>
      </div>
      <div className="sky-box" ref={host} role="img" aria-label={t(`Decisions per day for the last ${cells.weeks} weeks`, `最近 ${cells.weeks} 周每天的决策数`)}>
        <div className="sky-tip m" ref={tip} aria-hidden="true" />
      </div>
    </div>
  );
}
