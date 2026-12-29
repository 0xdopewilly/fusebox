"use client";
import { useEffect, useRef, type ReactNode } from "react";
import type React from "react";

/**
 * A progress bar with a living texture (after @sucodeee's "Progress bars with living textures" on Kites Motion, the
 * electric style, in lime). The filled part is current: a sharp, wavy front edge is the brightest place and the light
 * behind it dies away in tongues. The material moves all the time, so the bar never seems to hang; the edge follows
 * the real value on a spring (stiffness 90, damping 20) and its waves grow for a moment when the value jumps. When the
 * run has a stop in it, the edge runs red. One WebGL canvas, paused offscreen; a CSS gradient stands in without WebGL;
 * with reduced motion the material is frozen and only the edge moves.
 */
const VERT = "attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}";
const FRAG = `precision mediump float;
uniform vec2 R;uniform float t,p,amp,dpr;uniform vec3 dark,mid,hot,empty;
float h(vec2 q){return fract(sin(dot(q,vec2(127.1,311.7)))*43758.5453);}
float n(vec2 q){vec2 i=floor(q),f=fract(q);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
void main(){
  vec2 c=gl_FragCoord.xy/dpr;float W=R.x/dpr;float x=c.x,y=c.y;
  float e=(p*(W+80.)-40.)+amp*(11.*sin(y*.105+t*1.7)+6.*sin(y*.19-t*2.3+1.));
  float d=e-x;
  float tongue=.35+1.1*n(vec2(y/22.,t*.6));
  vec3 col=mix(dark,mid,min(exp(-max(d,0.)/(75.*tongue))*1.15,1.));
  col=mix(col,hot,exp(-max(d,0.)/(13.*tongue))*.75);
  gl_FragColor=vec4(mix(empty,col,smoothstep(-.8,.8,d)),1.);
}`;
const hex = (s: string) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16) / 255);
export const TONES = {
  lime: { dark: "#060a00", mid: "#5d8f00", hot: "#e8ffb0", empty: "#121211" },
  red: { dark: "#0c0200", mid: "#c2300f", hot: "#ffc2ad", empty: "#121211" },
};

/** Runs the electric material on `ref`'s canvas; calls `flat()` when there is no WebGL. */
export function useEdgeShader(ref: React.RefObject<HTMLCanvasElement | null>, value: number, tone: keyof typeof TONES, flat: () => void) {
  const target = useRef(value);
  const toneRef = useRef(tone);
  target.current = Math.max(0, Math.min(1, value));
  toneRef.current = tone;
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const gl = cv.getContext("webgl", { antialias: false, premultipliedAlpha: false });
    if (!gl) { flat(); return; }
    const sh = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const pr = gl.createProgram()!;
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { flat(); return; }
    gl.useProgram(pr);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(pr, "a"); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const U = (k: string) => gl.getUniformLocation(pr, k);
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let dpr = 1, raf = 0, seen = true, p = 0, v = 0, last = performance.now(), boost = 0;
    const size = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      const r = cv.getBoundingClientRect();
      cv.width = Math.max(1, Math.round(r.width * dpr)); cv.height = Math.max(1, Math.round(r.height * dpr));
      gl.viewport(0, 0, cv.width, cv.height);
    };
    const ro = new ResizeObserver(size); ro.observe(cv); size();
    const frame = (now: number) => {
      raf = 0;
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      // spring toward the real value
      const a = 90 * (target.current - p) - 20 * v;
      v += a * dt; p += v * dt;
      boost = Math.max(boost * Math.exp(-dt / 0.35), Math.min(1, Math.abs(v) * 3));
      const tc = TONES[toneRef.current];
      gl.uniform2f(U("R"), cv.width, cv.height); gl.uniform1f(U("dpr"), dpr);
      gl.uniform1f(U("t"), still ? 0 : now / 1000); gl.uniform1f(U("p"), p); gl.uniform1f(U("amp"), 1 + boost);
      (["dark", "mid", "hot", "empty"] as const).forEach((k) => gl.uniform3fv(U(k), hex(tc[k])));
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      if (seen && !document.hidden) raf = requestAnimationFrame(frame);
    };
    const kick = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } };
    const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) kick(); });
    io.observe(cv);
    document.addEventListener("visibilitychange", kick);
    kick();
    return () => { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); document.removeEventListener("visibilitychange", kick); };
  }, []);
}

export default function EdgeBar({ value, tone = "lime", children, label }: { value: number; tone?: keyof typeof TONES; children?: ReactNode; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEdgeShader(ref, value, tone, () => ref.current?.parentElement?.classList.add("eb-flat"));
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return (
    <div className={`eb eb-${tone}`} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} style={{ ["--eb" as string]: `${pct}%` }}>
      <canvas ref={ref} aria-hidden="true" />
      <div className="eb-txt">{children}</div>
    </div>
  );
}
