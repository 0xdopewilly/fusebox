"use client";
import { useEffect, useRef } from "react";
import { reduced } from "@/lib/gsap";

/**
 * The daily cap as a living meter (after @sucodeee's "Progress bars with living textures" on Kites Motion, the
 * "Blue" formula recoloured to Fusebox lime). The edge sways on two sines, a noise tongue licks ahead of it, and a
 * hot white-lime rim sits right at the front. The value follows a spring (stiffness 90, damping 20). WebGL with a
 * plain CSS fallback; it stops drawing when offscreen or hidden, and with reduced motion it draws one still frame.
 * At or over the cap it runs red: the Daily Cap would stop the next payment.
 */
const VS = "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}";
const FS = `precision mediump float;
uniform vec2 R;uniform float T;uniform float P;uniform float S;uniform vec3 D;uniform vec3 M;uniform vec3 H;uniform vec3 E;
float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
void main(){
  float x=gl_FragCoord.x/S,y=gl_FragCoord.y/S,t=T;
  float e=P*R.x/S+11.*sin(y*.105+t*1.7)+6.*sin(y*.19-t*2.3+1.);
  float d=e-x;
  float tg=.35+1.1*n(vec2(y/22.,t*.6));
  vec3 c=mix(D,M,min(exp(-max(d,0.)/(75.*tg))*1.15,1.));
  c=mix(c,H,exp(-max(d,0.)/(13.*tg))*.75);
  gl_FragColor=vec4(mix(E,c,smoothstep(-.8,.8,d)),1.);
}`;

type Tone = { D: number[]; M: number[]; H: number[]; E: number[] };
const LIME: Tone = { D: [0.05, 0.085, 0.0], M: [0.43, 0.66, 0.06], H: [0.93, 1.0, 0.74], E: [0.11, 0.11, 0.105] };
const RED: Tone = { D: [0.12, 0.02, 0.0], M: [0.78, 0.2, 0.1], H: [1.0, 0.8, 0.7], E: [0.11, 0.11, 0.105] };

export default function CapMeter({ value, label, over, children }: { value: number; label: string; over?: boolean; children?: React.ReactNode }) {
  const wrap = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const v = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  // an empty day still shows a live ember at the start, so the meter reads as running, not broken
  const target = useRef(v);
  target.current = Math.max(0.015, v);
  const tone = useRef<Tone>(over ? RED : LIME);
  tone.current = over ? RED : LIME;
  const redraw = useRef<() => void>(() => {});

  useEffect(() => {
    const c = cv.current, w = wrap.current; if (!c || !w) return;
    const gl = c.getContext("webgl", { antialias: false });
    if (!gl) { w.classList.add("cm-css"); return; }
    const sh = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const pr = gl.createProgram()!;
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { w.classList.add("cm-css"); return; }
    const b = gl.createBuffer();
    const U = (k: string) => gl.getUniformLocation(pr, k);
    const uR = U("R"), uT = U("T"), uP = U("P"), uS = U("S"), uD = U("D"), uM = U("M"), uH = U("H"), uE = U("E");
    const loc = gl.getAttribLocation(pr, "p");
    const still = reduced();
    let p = still ? target.current : 0, vel = 0, raf = 0, last = performance.now(), on = false, t = 0, dpr = 1;
    const size = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      c.width = Math.max(1, Math.round(c.clientWidth * dpr)); c.height = Math.max(1, Math.round(c.clientHeight * dpr));
    };
    const draw = () => {
      const k = tone.current;
      gl.viewport(0, 0, c.width, c.height);
      gl.useProgram(pr);
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      gl.uniform2f(uR, c.width, c.height); gl.uniform1f(uT, t); gl.uniform1f(uP, p); gl.uniform1f(uS, dpr);
      gl.uniform3fv(uD, k.D); gl.uniform3fv(uM, k.M); gl.uniform3fv(uH, k.H); gl.uniform3fv(uE, k.E);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt;
      const a = 90 * (target.current - p) - 20 * vel; vel += a * dt; p += vel * dt; // spring: stiffness 90, damping 20
      draw();
      if (on) raf = requestAnimationFrame(tick);
    };
    size();
    if (still) { draw(); redraw.current = () => { p = target.current; draw(); }; }
    const ro = new ResizeObserver(() => { size(); if (still) draw(); });
    ro.observe(c);
    const start = () => { if (on || still) return; on = true; last = performance.now(); raf = requestAnimationFrame(tick); };
    const stop = () => { on = false; cancelAnimationFrame(raf); };
    let seen = false;
    const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen && !document.hidden) start(); else stop(); });
    io.observe(c);
    const vis = () => (document.hidden || !seen ? stop() : start());
    document.addEventListener("visibilitychange", vis);
    return () => { stop(); io.disconnect(); ro.disconnect(); document.removeEventListener("visibilitychange", vis); redraw.current = () => {}; };
  }, []);

  useEffect(() => { redraw.current(); }, [v, over]);

  return (
    <div className={`cm${over ? " over" : ""}`} ref={wrap} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v * 100)}>
      <canvas ref={cv} aria-hidden="true" />
      <i className="cm-fill" style={{ transform: `scaleX(${target.current})` }} aria-hidden="true" />
      {children && <div className="cm-in">{children}</div>}
    </div>
  );
}
