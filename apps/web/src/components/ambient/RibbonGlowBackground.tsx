// Ribbon Glow — adapted from Originkit's "Ribbon Glow" component.

/**
 * RibbonGlow: layered glowing ribbons that fold and breathe slowly; the pointer swirls the plane
 * around it and drags it as it moves.
 *
 * Changes from the source, to sit behind the app's light theme:
 * - colours: the app's own canvas (#DDE2EB, so the frosted sidebar and header stand out as on every
 *   other page) with grey ribbons drawn from the app's greys, instead of cyan/violet light on
 *   near-black. The source's light-ground "paper" mode washes grey ribbons out
 *   to white, so the finish pass lays the ribbons on as grey shade instead: the field pass carries
 *   the ribbon strength in red and the shade mix in green/blue, and the finish blends the white
 *   canvas toward the two greys by that strength, capped by INK_OPACITY so text stays readable;
 * - it fills its parent (the fixed layer in AmbientBackground) with no 1200×800 minimum;
 * - drawing is capped at 30 fps, pauses while the tab is hidden, and holds a still frame when the
 *   user asks for reduced motion (no pointer swirl then either);
 * - without WebGL2 it draws nothing and the plain canvas shows.
 * The ribbon field itself (shape, fold, breathing, swirl, drag) is the source's, unchanged.
 */

import { useEffect, useRef } from 'react';

const MAX_DPR = 2;
const MAX_FPS = 30;
const NAME = 'RibbonGlow';

/** Ground: the app canvas (--ui-canvas, #DDE2EB). */
export const RIBBON_GROUND = '#DDE2EB';
/** The two ribbon greys: the app's muted text grey and a slightly lighter step of it. */
export const RIBBON_INK_1 = '#586170';
export const RIBBON_INK_2 = '#7A8394';
/**
 * Strongest a ribbon ever gets over the canvas (0–1). At the darkest spot the page's black text keeps
 * well over 4.5:1 (about 6.5:1) and the grey secondary text about 2.1:1 (most of it sits on cards, not the
 * ground). Raised from 0.42 so the ribbons read clearly (ribbon vs ground about 2.3:1, was 1.8:1).
 */
export const INK_OPACITY = 0.6;

// Field shape, frozen: the "Glacier" composition from the source.
const LAYERS = 84;
const TWIST = 1.25; // radians of swirl at full Hover under the pointer
const DRAG = 0.18; // how far pointer motion drags the plane

const VERT_SRC = `#version 300 es
const vec2 P[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
void main() { gl_Position = vec4(P[gl_VertexID], 0.0, 1.0); }
`;

// The source's field shader. Fed uC1 = (1,1,0) and uC2 = (1,0,1), its output carries the ribbon
// strength in red and how far along the colour cycle each ribbon is in green (start) / blue (end).
const FIELD_SRC = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform vec3 uC1;
uniform vec3 uC2;
uniform float uSize;
uniform float uAngle;
uniform vec2 uMouse;
uniform float uOn;
uniform float uReach;
uniform vec2 uVel;
out vec4 o;

const float TAU = 6.28318530718;
const float LAYERS = ${LAYERS.toFixed(1)};
const float TWIST = ${TWIST.toFixed(3)};
const float DRAG = ${DRAG.toFixed(3)};
const float GAIN = 0.62;
const vec2 CENTRE = vec2(-0.62, 0.24);
const float TILT = 0.6;
const float ZOOM = 1.05;
const float THETA = 2.13;
const float SHEAR = 0.963;
const float SHRINK = 0.953;
const vec2 WARP_FREQ = vec2(0.42, 2.4);
const vec2 WARP_AMP = vec2(0.13, 0.027);
const vec2 ASPECT = vec2(2.1, 0.17);
const float OFFSET = 0.36;
const float GLOW = 0.0021;
const float SOFT = 0.0019;
const float FALLOFF = 0.37;
const float PHASE = 12.0;
const float CYCLE = 0.16;
const float HUE_TRAVEL = 2.0;

mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }

void main() {
  vec2 R = uRes;
  vec2 pos = (gl_FragCoord.xy - 0.5 * R) / R.y;

  vec2 d = pos - uMouse;
  float w = uOn * exp(-dot(d, d) / (uReach * uReach));
  if (w > 1e-4) pos = uMouse + rot(w * TWIST) * d * (1.0 - 0.3 * min(w, 1.0)) - uVel * min(w, 1.0) * DRAG;

  pos = rot(uAngle) * pos / uSize;
  float t = uTime * 0.49 + PHASE;
  float breath = (-sin(uTime * 0.735) + sin(uTime * 0.49 + 1.0)) * 0.25 + 0.5;
  vec2 u = rot(TILT) * ((pos - CENTRE) * (ZOOM - breath * 0.085));
  mat2 fold = mat2(cos(THETA), sin(THETA), -SHEAR, cos(THETA));

  vec3 col = vec3(0.0);
  for (float i = 1.0; i <= LAYERS; i += 1.0) {
    u.x -= sin(u.y * WARP_FREQ.x + t + i * 0.007) * WARP_AMP.x;
    u.y -= sin(u.x * WARP_FREQ.y - t + i * 0.02) * WARP_AMP.y;
    u = fold * u * SHRINK;
    vec2 q = (u - vec2(OFFSET + breath * 0.1, 0.0)) * ASPECT;
    float g = GLOW / (dot(q, q) + SOFT) * (0.25 + breath * 0.4);
    float r = length(u);
    float k = sin(i * CYCLE + t * 1.2 + r * HUE_TRAVEL) * 0.5 + 0.5;
    col += g * mix(uC1, uC2, k) * (0.62 + 0.5 * k) * exp2(-r * FALLOFF);
  }
  vec3 x = max(col * GAIN, 0.0);
  col = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
  col = pow(clamp(col, 0.0, 1.0), vec3(0.85, 0.92, 0.98));
  col *= 1.0 - smoothstep(0.5, 1.6, length(pos)) * 0.07;
  o = vec4(col, 1.0);
}
`;

// Light-theme finish: the ribbons as grey shade on the canvas.
const FINISH_SRC = `#version 300 es
precision highp float;
uniform sampler2D uField;
uniform vec2 uRes;
uniform float uTime;
uniform vec3 uBg;
uniform vec3 uInk1;
uniform vec3 uInk2;
uniform float uOpacity;
out vec4 o;

float ign(vec2 p, float f) { p += 5.588238 * mod(f, 64.0); return fract(52.9829189 * fract(0.06711056 * p.x + 0.00583715 * p.y)); }

void main() {
  vec2 frag = gl_FragCoord.xy;
  vec3 L = max(texture(uField, frag / uRes).rgb, 0.0);
  float strength = clamp(L.r, 0.0, 1.0);
  float shade = L.b / (L.g + L.b + 1e-4);
  vec3 ink = mix(uInk1, uInk2, shade);
  vec3 col = mix(uBg, ink, strength * uOpacity);
  col += (ign(frag, floor(uTime * 24.0)) - 0.5) / 255.0;
  o = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

type RGB = [number, number, number];

/** #RGB / #RRGGBB to 0–1 sRGB. */
export function hexToRgb(hex: string): RGB {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
}

const clampN = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

function link(gl: WebGL2RenderingContext, frag: string, label: string): WebGLProgram | null {
  const shader = (type: number, src: string) => {
    const sh = gl.createShader(type);
    if (!sh) return null;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.error(`${NAME} ${label} shader:`, gl.getShaderInfoLog(sh));
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  };
  const vs = shader(gl.VERTEX_SHADER, VERT_SRC);
  const fs = shader(gl.FRAGMENT_SHADER, frag);
  if (!vs || !fs) return null;
  const prog = gl.createProgram();
  if (!prog) return null;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    console.error(`${NAME} ${label} link:`, gl.getProgramInfoLog(prog));
    gl.deleteProgram(prog);
    return null;
  }
  return prog;
}

function locations(gl: WebGL2RenderingContext, prog: WebGLProgram, names: string[]) {
  const out: Record<string, WebGLUniformLocation | null> = {};
  for (const n of names) out[n] = gl.getUniformLocation(prog, n);
  return out;
}

// The half-resolution field target: half float where the GPU can render to it, 8-bit otherwise.
function fieldTarget(gl: WebGL2RenderingContext) {
  const fbo = gl.createFramebuffer();
  let tex: WebGLTexture | null = null;
  let w = 0;
  let h = 0;
  let half = !!gl.getExtension('EXT_color_buffer_float');
  return {
    fbo,
    texture: () => tex,
    width: () => w,
    height: () => h,
    resize(nw: number, nh: number) {
      if (nw === w && nh === h && tex) return;
      for (let attempt = 0; attempt < 2; attempt++) {
        if (tex) gl.deleteTexture(tex);
        tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texImage2D(gl.TEXTURE_2D, 0, half ? gl.RGBA16F : gl.RGBA8, nw, nh, 0, gl.RGBA, half ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
        const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        if (ok || !half) break;
        half = false;
      }
      w = nw;
      h = nh;
    },
    dispose() {
      if (tex) gl.deleteTexture(tex);
      gl.deleteFramebuffer(fbo);
    },
  };
}

// Pointer in CSS px relative to the root, read on the window so page content above never blocks it.
function trackPointer(root: HTMLElement) {
  const p = { tx: 0, ty: 0, inside: false };
  const read = (e: PointerEvent) => {
    const r = root.getBoundingClientRect();
    p.tx = e.clientX - r.left;
    p.ty = e.clientY - r.top;
    p.inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  };
  const out = (e: PointerEvent) => {
    if (!e.relatedTarget) p.inside = false;
  };
  window.addEventListener('pointermove', read, { passive: true });
  window.addEventListener('pointerdown', read, { passive: true });
  document.addEventListener('pointerout', out);
  return {
    p,
    dispose() {
      window.removeEventListener('pointermove', read);
      window.removeEventListener('pointerdown', read);
      document.removeEventListener('pointerout', out);
    },
  };
}

// Source settings: Speed 50, Size 100, Angle -180, Hover 100, Reach 240.
const SPEED = 1;
const SIZE = 1;
const ANGLE = -Math.PI;
const HOVER = 1;
const REACH = 240;

export default function RibbonGlowBackground() {
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const root = rootRef.current;
    if (!canvas || !root) return;
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false });
    if (!gl) return; // the plain canvas shows instead
    const field = link(gl, FIELD_SRC, 'field');
    const finish = link(gl, FINISH_SRC, 'finish');
    if (!field || !finish) return;
    const uf = locations(gl, field, ['uRes', 'uTime', 'uC1', 'uC2', 'uSize', 'uAngle', 'uMouse', 'uOn', 'uReach', 'uVel']);
    const un = locations(gl, finish, ['uField', 'uRes', 'uTime', 'uBg', 'uInk1', 'uInk2', 'uOpacity']);
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const target = fieldTarget(gl);
    const pointer = trackPointer(root);
    const ptr = pointer.p;
    const bg = hexToRgb(RIBBON_GROUND);
    const ink1 = hexToRgb(RIBBON_INK_1);
    const ink2 = hexToRgb(RIBBON_INK_2);

    const motionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    let reduced = !!motionQuery?.matches;

    // Eased pointer state, in CSS px (y down) and CSS px per second.
    let mx = 0;
    let my = 0;
    let vx = 0;
    let vy = 0;
    let on = 0;
    let raf = 0;
    let last = -1;
    let lastDraw = -Infinity;
    let clock = 0;

    const draw = (dt: number) => {
      clock = (clock + dt * SPEED) % 3600;

      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      const cw = canvas.clientWidth || 1;
      const ch = canvas.clientHeight || 1;
      const bw = Math.max(1, Math.round(cw * dpr));
      const bh = Math.max(1, Math.round(ch * dpr));
      if (canvas.width !== bw || canvas.height !== bh) {
        canvas.width = bw;
        canvas.height = bh;
      }
      target.resize(Math.max(1, Math.round(bw / 2)), Math.max(1, Math.round(bh / 2)));

      const present = ptr.inside && !reduced ? 1 : 0;
      if (present && on < 0.02) {
        mx = ptr.tx;
        my = ptr.ty;
      }
      on += (present - on) * (1 - Math.exp(-dt * 5));
      const k = 1 - Math.exp(-dt * 16);
      const nx = mx + (ptr.tx - mx) * k;
      const ny = my + (ptr.ty - my) * k;
      if (dt > 0) {
        const kv = 1 - Math.exp(-dt * 8);
        vx += ((nx - mx) / dt - vx) * kv;
        vy += ((ny - my) / dt - vy) * kv;
      }
      mx = nx;
      my = ny;
      const vLen = Math.hypot(vx, vy) / ch;
      const vCap = vLen > 3 ? 3 / vLen : 1;

      // Pass 1: the field, at half resolution.
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
      gl.viewport(0, 0, target.width(), target.height());
      gl.useProgram(field);
      gl.uniform2f(uf.uRes, target.width(), target.height());
      gl.uniform1f(uf.uTime, clock);
      gl.uniform3f(uf.uC1, 1, 1, 0);
      gl.uniform3f(uf.uC2, 1, 0, 1);
      gl.uniform1f(uf.uSize, SIZE);
      gl.uniform1f(uf.uAngle, ANGLE);
      gl.uniform2f(uf.uMouse, (mx - cw / 2) / ch, (ch / 2 - my) / ch);
      gl.uniform1f(uf.uOn, on * HOVER);
      gl.uniform1f(uf.uReach, REACH / ch);
      gl.uniform2f(uf.uVel, (vx / ch) * vCap, (-vy / ch) * vCap);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // Pass 2: upsample and shade onto the canvas.
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, bw, bh);
      gl.useProgram(finish);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, target.texture());
      gl.uniform1i(un.uField, 0);
      gl.uniform2f(un.uRes, bw, bh);
      gl.uniform1f(un.uTime, clock);
      gl.uniform3f(un.uBg, bg[0], bg[1], bg[2]);
      gl.uniform3f(un.uInk1, ink1[0], ink1[1], ink1[2]);
      gl.uniform3f(un.uInk2, ink2[0], ink2[1], ink2[2]);
      gl.uniform1f(un.uOpacity, INK_OPACITY);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    const render = (now: number) => {
      raf = 0;
      if (document.hidden) return;
      if (reduced) {
        draw(0); // one still frame
        return;
      }
      raf = requestAnimationFrame(render);
      if (now - lastDraw < 1000 / MAX_FPS - 1) return;
      lastDraw = now;
      const dt = last < 0 ? 0 : clampN((now - last) / 1000, 0, 0.05);
      last = now;
      draw(dt);
    };
    const start = () => {
      if (raf) return;
      last = -1;
      raf = requestAnimationFrame(render);
    };
    const stop = () => {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    };
    const onVisibility = () => (document.hidden ? stop() : start());
    const onMotionPref = () => {
      reduced = !!motionQuery?.matches;
      stop();
      start();
    };
    // Redraw the still frame when the window size changes under reduced motion.
    const onResize = () => {
      if (reduced) start();
    };

    document.addEventListener('visibilitychange', onVisibility);
    motionQuery?.addEventListener?.('change', onMotionPref);
    window.addEventListener('resize', onResize);
    start();

    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
      motionQuery?.removeEventListener?.('change', onMotionPref);
      window.removeEventListener('resize', onResize);
      pointer.dispose();
      target.dispose();
      gl.deleteVertexArray(vao);
      gl.deleteProgram(field);
      gl.deleteProgram(finish);
    };
  }, []);

  return (
    <div ref={rootRef} style={{ position: 'absolute', inset: 0, overflow: 'hidden', background: RIBBON_GROUND }}>
      <canvas ref={canvasRef} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' }} />
    </div>
  );
}
