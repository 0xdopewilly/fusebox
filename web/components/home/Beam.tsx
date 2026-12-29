"use client";
import { useEffect, useRef } from "react";
import { reducedMotion } from "./data";

/**
 * The hero's light (after @k_grajeda's "Light beam hero that fans open" on Kites Motion): one full-screen fragment
 * shader. A thin line of current grows from the left (the agent's payment), a second light comes in from the right
 * (the payee), and both fan open where they meet, at the fuse. The shapes are the original's formulas; the colour comes
 * only from shifting the three channels against each other: lime on the payment's edge, red where it meets the fuse.
 *
 * Rendered at half size (the light is soft), paused off screen and in a hidden tab, drawn once at t = 5 with reduced
 * motion. The element behind the canvas carries a CSS picture of the last frame, so the page reads without WebGL.
 */
const FRAG = `
precision highp float;
uniform vec2 uRes;
uniform float uT;
uniform float uY;   // centre line, 0 = top
uniform float uM;   // where the two lights meet, 0 = left
uniform float uL;   // how fat the payment's light grows

float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

float light(float x, float y, float t, float o, float c, float or, float cr) {
  float g  = pow(1.0 - exp(-t / 1.6), 1.6);
  float fx = 0.40 + (uM - 0.40) * (1.0 - exp(-t / 0.6));
  float rx = 1.02 - (1.02 - uM) * pow(clamp((t - 0.45) / 1.6, 0.0, 1.0), 0.6);
  float yc = uY + 0.01 * sin(x * 7.0 - t * 1.2) + 0.015 * smoothstep(0.7, 1.0, x) * sin(x * 9.0 - t * 0.9 + 1.3);
  float d  = abs(y - yc);
  float dl = max(0.0, (fx + o - x) / fx);
  float dr = max(0.0, (x - rx - or) / 0.3);
  float hl = (0.008 + uL * g) * pow(dl, 0.6) * c;
  float hr = 0.07 * g * pow(dr, 0.55) * cr;
  float I = 0.0;
  if (hl > 0.0) I += smoothstep(0.0, 0.12, dl) * (2.2 * exp(-pow(d / hl, 2.0)) + 0.45 * g * exp(-pow(d / (hl * 2.6), 1.3)));
  if (hr > 0.0) I += smoothstep(0.0, 0.12, dr) * (2.2 * exp(-pow(d / hr, 2.0)) + 0.45 * g * exp(-pow(d / (hr * 2.6), 1.3)));
  return 1.0 - exp(-1.9 * I);
}

void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float x = uv.x, y = 1.0 - uv.y;
  // payment side: green reaches furthest (a lime edge); payee side: red reaches furthest (the fuse)
  float r = light(x, y, uT, 0.012, 1.06, -0.02, 1.12);
  float g = light(x, y, uT, 0.02, 1.12, 0.0, 0.92);
  float b = light(x, y, uT, -0.02, 0.86, 0.02, 0.86);
  vec3 col = vec3(r, g, b) * vec3(0.97, 1.0, 0.9);
  col += (hash(gl_FragCoord.xy + uT) - 0.5) / 255.0;
  gl_FragColor = vec4(col, 1.0);
}`;

const VERT = `attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }`;

export type BeamOpts = { y: number; meet: number; fat: number };

export default function Beam({ opts, className = "" }: { opts: () => BeamOpts; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current!;
    const gl = cv.getContext("webgl", { antialias: false, alpha: false, premultipliedAlpha: false, powerPreference: "low-power" });
    if (!gl) { cv.style.display = "none"; cv.parentElement?.classList.add("no-gl", "lit"); return; }
    const sh = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const pr = gl.createProgram()!;
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { cv.style.display = "none"; cv.parentElement?.classList.add("no-gl", "lit"); return; }
    gl.useProgram(pr);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(pr, "p"); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const u = (n: string) => gl.getUniformLocation(pr, n);
    const uRes = u("uRes"), uT = u("uT"), uY = u("uY"), uM = u("uM"), uL = u("uL");

    const still = reducedMotion();
    let o = opts();
    const size = () => {
      // half the size on screen: the light is soft, nobody sees the difference
      const w = Math.max(2, Math.round(cv.clientWidth * 0.5)), h = Math.max(2, Math.round(cv.clientHeight * 0.5));
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      gl.viewport(0, 0, w, h); o = opts();
    };
    const draw = (t: number) => {
      gl.uniform2f(uRes, cv.width, cv.height); gl.uniform1f(uT, t); gl.uniform1f(uY, o.y); gl.uniform1f(uM, o.meet); gl.uniform1f(uL, o.fat);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (t >= 1.0) cv.parentElement?.classList.add("lit");
    };
    size();
    const ro = new ResizeObserver(() => { size(); if (still) draw(5); });
    ro.observe(cv);

    if (still) { draw(5); return () => ro.disconnect(); }

    // the clock only runs while the light can be seen, so the fan-open is never spent off screen
    let raf = 0, last = 0, t = 0, seen = true, shown = document.visibilityState === "visible";
    const loop = (now: number) => {
      raf = 0;
      if (!seen || !shown) return;
      t += Math.min(0.05, last ? (now - last) / 1000 : 0); last = now;
      draw(t);
      raf = requestAnimationFrame(loop);
    };
    const kick = () => { if (!raf && seen && shown) { last = 0; raf = requestAnimationFrame(loop); } };
    const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; kick(); });
    io.observe(cv);
    const vis = () => { shown = document.visibilityState === "visible"; kick(); };
    document.addEventListener("visibilitychange", vis);
    kick();
    return () => { cancelAnimationFrame(raf); io.disconnect(); ro.disconnect(); document.removeEventListener("visibilitychange", vis); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <canvas ref={ref} className={`h-beam ${className}`} aria-hidden="true" />;
}
