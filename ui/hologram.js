"use strict";
/**
 * The hologram: a translucent head held up by a beam of light. It opens its mouth with the loudness of the voice,
 * blinks, breathes, and looks toward the mouse. Drawn with WebGL; makeHologram gives null where that isn't available.
 */
function makeHologram(canvas) {
  const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: true, powerPreference: "low-power" });
  if (!gl) return null;
  const still = matchMedia("(prefers-reduced-motion: reduce)");

  // ---------- the head ----------

  const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer;
  const n = HEAD.count;
  const rest = Float32Array.from(new Int16Array(bytes(HEAD.points)), (v) => v / 16000);
  const faces = new Uint16Array(bytes(HEAD.faces));
  const eye = new Uint8Array(bytes(HEAD.eye));
  const moves = Object.fromEntries(Object.entries(HEAD.moves).map(([k, m]) => [k, { at: new Uint16Array(bytes(m.at)), by: Float32Array.from(new Int16Array(bytes(m.by)), (v) => v / 16000) }]));
  const points = new Float32Array(n * 3);
  const normals = new Float32Array(n * 3);
  function pose(face) {
    points.set(rest);
    for (const [k, m] of Object.entries(moves)) {
      const w = face[k];
      if (w > 0.002) for (let i = 0; i < m.at.length; i++) for (let c = 0; c < 3; c++) points[m.at[i] * 3 + c] += m.by[i * 3 + c] * w;
    }
    normals.fill(0);
    for (let i = 0; i < faces.length; i += 3) {
      const [a, b, c] = [faces[i] * 3, faces[i + 1] * 3, faces[i + 2] * 3];
      const [ux, uy, uz] = [points[b] - points[a], points[b + 1] - points[a + 1], points[b + 2] - points[a + 2]];
      const [vx, vy, vz] = [points[c] - points[a], points[c + 1] - points[a + 1], points[c + 2] - points[a + 2]];
      const [x, y, z] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
      for (const p of [a, b, c]) {
        normals[p] += x;
        normals[p + 1] += y;
        normals[p + 2] += z;
      }
    }
  }

  // ---------- drawing ----------

  const PLACE = `
  uniform vec4 turn; uniform float shape; // yaw, pitch, roll, size; width over height
  const vec3 AT = vec3(0., .42, 0.);
  vec3 spin(vec3 p) {
    float a = turn.x, b = turn.y, c = turn.z;
    p = vec3(p.x * cos(c) - p.y * sin(c), p.x * sin(c) + p.y * cos(c), p.z);
    p = vec3(p.x, p.y * cos(b) - p.z * sin(b), p.y * sin(b) + p.z * cos(b));
    return vec3(p.x * cos(a) + p.z * sin(a), p.y, p.z * cos(a) - p.x * sin(a));
  }
  vec4 see(vec3 p) { float z = 6. - p.z; return vec4(p.x * 3.9 / shape, p.y * 3.9, (z - 6.) * .9, z); }`;
  const HEAD_VERT = `#version 300 es
  in vec3 p, n; in float eye; out vec3 N, P, V; out float E; ${PLACE}
  void main() { P = p; E = eye; vec3 w = spin(p) * turn.w; N = spin(n); w += AT; V = vec3(0., 0., 6.) - w; gl_Position = see(w); }`;
  const HEAD_FRAG = `#version 300 es
  precision highp float;
  in vec3 N, P, V; in float E; out vec4 color;
  uniform float time, form, talk, back, life; uniform vec3 tint, hot;
  float rnd(vec2 v) { v = fract(v * vec2(123.34, 456.21)); v += dot(v, v + 45.32); return fract(v.x * v.y); }
  float smoothRnd(vec2 v) { vec2 i = floor(v), f = fract(v); f = f * f * (3. - 2. * f);
    return mix(mix(rnd(i), rnd(i + vec2(1, 0)), f.x), mix(rnd(i + vec2(0, 1)), rnd(i + vec2(1, 1)), f.x), f.y); }
  void main() {
    vec3 n = normalize(N), v = normalize(V); if (!gl_FrontFacing) n = -n;
    float edge = 1. - abs(dot(n, v));
    float rim = pow(edge, 2.6);
    // Soft light from above and a little from the front, as if the light were inside the glass.
    float top = pow(max(0., dot(n, normalize(vec3(.1, 1., .35)))), 2.5);
    vec3 h = normalize(v + normalize(vec3(-.25, .55, 1.)));
    float shine = pow(max(0., dot(n, h)), 46.);
    float under = pow(max(0., dot(n, normalize(vec3(0., -1., .55)))), 2.);
    // Fine bright threads that crawl over the crown and the sides.
    vec2 q = vec2(atan(P.x, P.z) * 5., P.y * 7.);
    float vein = smoothRnd(q * 1.7 + time * .09) * .6 + smoothRnd(q * 4.1 - time * .13) * .4;
    float threads = smoothstep(.07, 0., abs(vein - .5)) * smoothstep(.15, .75, edge) * smoothstep(-.35, .5, P.y);
    float body = .17 + .16 * smoothstep(-.5, .9, P.y);
    float glow = body + rim * .95 + top * .34 + shine * .85 + under * .12 * (1. + talk) + threads * .55;
    if (E > .02) { // eyes, and the inside of the mouth and nose
      if (back > .5) discard;
      glow = E > 1.02 ? .025 : mix(glow, .2 + shine * 1.4 + rim * .35, min(E, 1.));
    }
    // Below the jaw the head dissolves into the beam.
    float depth = P.y + .1 * smoothRnd(vec2(P.x * 9., time * .8));
    float keep = smoothstep(-.62, -.34, depth + P.z * .5);
    // It forms from the bottom up, with a bright line where it is being drawn.
    float line = form * 2.5 - 1.2;
    keep *= smoothstep(line, line - .12, P.y);
    float drawing = smoothstep(.09, 0., abs(P.y - line)) * step(form, .99);
    float scan = .93 + .07 * sin(gl_FragCoord.y * 1.35 - time * 5.);
    float sweep = smoothstep(.13, 0., abs(P.y - (1.5 - mod(time * .42, 3.4)))) * .16;
    glow = (glow * scan + sweep) * keep * life * mix(1., .28, back) + drawing * .8 * mix(1., .4, back);
    vec3 c = mix(tint * .62, tint, clamp(glow * 1.6, 0., 1.));
    c = mix(c, vec3(1.), clamp(glow * .95 - .35 + shine * .6, 0., .92));
    c = mix(c, hot, under * .3 * talk);
    color = vec4(c * glow, glow * .62);
  }`;
  const BEAM_VERT = `#version 300 es
  in vec2 q; out vec2 Q; out float lit; ${PLACE}
  uniform float time, form;
  void main() {
    // Threads of light run from one point up to the jaw line and wrap around it.
    float a = q.x * 6.2832, up = q.y; Q = q;
    vec3 jaw = vec3(sin(a) * .62, -.2 - .16 * cos(a), cos(a) * .55 + .1);
    vec3 end = spin(jaw) * turn.w + AT; vec3 start = vec3(0., -1.44, 0.);
    float swell = pow(up, 1.12);
    vec3 p = mix(start, end, vec3(swell, up, swell));
    p.x += sin(up * 5. + q.x * 40. + time * 1.7) * .012 * up;
    lit = smoothstep(0., .25, form) * smoothstep(form * 4., form * 4. - .4, up);
    gl_Position = see(p);
  }`;
  const BEAM_FRAG = `#version 300 es
  precision highp float;
  in vec2 Q; in float lit; out vec4 color;
  uniform float time, talk, life; uniform vec3 tint;
  float rnd(float v) { return fract(sin(v * 91.7) * 43758.5); }
  float strand(float x, float n, float s) { float i = floor(x * n), f = fract(x * n) - .5; float r = rnd(i + s);
    return smoothstep(.5 * r + .08, 0., abs(f)) * r * (.55 + .45 * sin(time * (1. + 3. * r) + i * 2.4)); }
  void main() {
    float s = strand(Q.x, 46., 1.) + strand(Q.x, 19., 7.) * .8;
    float run = .75 + .25 * sin(Q.y * 22. - time * 7. + Q.x * 50.);
    float fade = mix(1.3, .34, pow(Q.y, .7)) * smoothstep(1., .72, Q.y);
    float g = (.1 + s * .62 * run * (1. + talk * .9)) * fade * lit * life;
    color = vec4(mix(tint, vec3(1.), clamp(g * 1.1, 0., .8)) * g, g * .5);
  }`;
  const DOT_VERT = `#version 300 es
  in vec4 r; out float on; ${PLACE}
  uniform float time, form, px;
  void main() {
    float t = fract(r.w + time * (.05 + .09 * r.x)); float a = r.y * 6.2832 + t * 1.5;
    float wide = mix(.04, .95, pow(t, .8)) * (.6 + .6 * r.z);
    gl_Position = see(vec3(sin(a) * wide, mix(-1.44, 1.5, t), cos(a) * wide));
    on = smoothstep(0., .1, t) * smoothstep(1., .6, t) * form * (.3 + .7 * r.z); gl_PointSize = px * (1. + 1.6 * r.x);
  }`;
  const DOT_FRAG = `#version 300 es
  precision highp float; in float on; out vec4 color; uniform vec3 tint; uniform float life;
  void main() { float g = smoothstep(.5, 0., length(gl_PointCoord - .5)) * on * .8 * life; color = vec4(tint * g, g * .5); }`;

  function program(vert, frag) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || "The hologram could not be prepared.");
    const at = {};
    return { p, u: (name) => (at[name] ??= gl.getUniformLocation(p, name)) };
  }
  let head, beam, dots;
  try {
    [head, beam, dots] = [program(HEAD_VERT, HEAD_FRAG), program(BEAM_VERT, BEAM_FRAG), program(DOT_VERT, DOT_FRAG)];
  } catch (err) {
    console.warn("Hologram is off:", err);
    return null;
  }
  const buffer = (data, use = gl.STATIC_DRAW) => {
    const b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, data, use);
    return b;
  };
  /** One set of points with its attributes: [name, buffer, numbers each]. */
  function mesh(prog, parts) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    for (const [name, b, size] of parts) {
      const at = gl.getAttribLocation(prog.p, name);
      if (at < 0) continue;
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, size, gl.FLOAT, false, 0, 0);
    }
    return vao;
  }
  const bPoints = buffer(points.byteLength, gl.DYNAMIC_DRAW);
  const bNormals = buffer(normals.byteLength, gl.DYNAMIC_DRAW);
  const headMesh = mesh(head, [["p", bPoints, 3], ["n", bNormals, 3], ["eye", buffer(Float32Array.from(eye)), 1]]);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, faces, gl.STATIC_DRAW);
  const [ROUND, TALL] = [96, 18];
  const strip = [];
  for (let i = 0; i < ROUND; i++) for (let j = 0; j < TALL; j++) for (const [x, y] of [[0, 0], [1, 0], [0, 1], [0, 1], [1, 0], [1, 1]]) strip.push((i + x) / ROUND, (j + y) / TALL);
  const beamMesh = mesh(beam, [["q", buffer(new Float32Array(strip)), 2]]);
  const DOTS = 90;
  const dotMesh = mesh(dots, [["r", buffer(Float32Array.from({ length: DOTS * 4 }, Math.random)), 4]]);
  gl.bindVertexArray(null);

  // ---------- being alive ----------

  let state = "off";
  let loud = 0; // latest loudness heard
  let mouth = 0;
  let wide = 0;
  let form = still.matches ? 1 : 0; // 0 not there, 1 complete
  let life = 0.8;
  let look = { x: 0, y: 0 };
  let gaze = { x: 0, y: 0 };
  let blinkAt = 3;
  let colors = { tint: [0.56, 0.86, 0.97], hot: [1, 0.75, 0.41] };
  let clock = 0;
  let last = 0;
  let timer = null;
  const ease = (from, to, rate, dt) => from + (to - from) * (1 - Math.exp(-rate * dt));

  function draw(now = performance.now()) {
    const w = canvas.clientWidth;
    const hgt = canvas.clientHeight;
    if (!w || !hgt || document.hidden) return;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (!still.matches) clock += dt;
    const t = clock;
    const talking = state === "speaking";
    form = Math.min(1, form + dt / 1.7);
    loud = ease(loud, 0, 6, dt);
    // Mouths open quickly and close a little slower.
    const want = talking ? Math.min(1, loud * 1.25) : 0;
    mouth = ease(mouth, want, want > mouth ? 26 : 13, dt);
    wide = ease(wide, talking ? 0.5 + 0.5 * Math.sin(t * 7.3 + Math.sin(t * 3.1) * 2) : 0, 9, dt);
    gaze.x = ease(gaze.x, look.x, 3, dt);
    gaze.y = ease(gaze.y, look.y, 3, dt);
    life = ease(life, { off: 0.72, waiting: 0.88 }[state] ?? 1.08, 4, dt);
    if (t > blinkAt + 0.2) blinkAt = t + 2.2 + Math.random() * 4;
    const blink = Math.max(0, 1 - Math.abs(t - blinkAt - 0.1) / 0.1);
    pose({ open: mouth * 0.8, wide: mouth * wide * 0.5, round: mouth * (1 - wide) * 0.45, blink, brow: state === "listening" || state === "hearing" ? 0.6 : mouth * 0.35 });

    const attentive = state === "listening" || state === "hearing";
    const thinking = state === "thinking";
    const turn = [
      Math.sin(t * 0.37) * 0.13 + gaze.x * 0.3 + (thinking ? Math.sin(t * 1.1) * 0.22 : 0) + mouth * Math.sin(t * 2.3) * 0.05,
      0.03 + Math.sin(t * 0.53) * 0.03 + gaze.y * 0.14 + mouth * 0.05 - (thinking ? 0.1 : 0),
      Math.sin(t * 0.29) * 0.025 + (attentive ? 0.075 : 0),
      0.86 + Math.sin(t * 0.9) * 0.004,
    ];

    const scale = Math.min(devicePixelRatio, 2);
    const [cw, ch] = [Math.round(w * scale), Math.round(hgt * scale)];
    if (canvas.width !== cw || canvas.height !== ch) Object.assign(canvas, { width: cw, height: ch });
    gl.viewport(0, 0, cw, ch);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const use = (prog, vao) => {
      gl.useProgram(prog.p);
      gl.bindVertexArray(vao);
      gl.uniform4fv(prog.u("turn"), turn);
      gl.uniform1f(prog.u("shape"), cw / ch);
      for (const [k, v] of [["time", t], ["form", form], ["talk", mouth], ["life", life], ["px", 2.4 * scale]]) gl.uniform1f(prog.u(k), v);
      gl.uniform3fv(prog.u("tint"), colors.tint);
      gl.uniform3fv(prog.u("hot"), colors.hot);
    };

    gl.disable(gl.DEPTH_TEST);
    use(beam, beamMesh);
    gl.drawArrays(gl.TRIANGLES, 0, strip.length / 2);

    use(head, headMesh);
    gl.bindBuffer(gl.ARRAY_BUFFER, bPoints);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, points);
    gl.bindBuffer(gl.ARRAY_BUFFER, bNormals);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, normals);
    gl.enable(gl.CULL_FACE);
    // The far side shows faintly through the near side, which is what makes it look like light and not plastic.
    gl.cullFace(gl.FRONT);
    gl.uniform1f(head.u("back"), 1);
    gl.drawElements(gl.TRIANGLES, faces.length, gl.UNSIGNED_SHORT, 0);
    gl.cullFace(gl.BACK);
    gl.uniform1f(head.u("back"), 0);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.colorMask(false, false, false, false);
    gl.drawElements(gl.TRIANGLES, faces.length, gl.UNSIGNED_SHORT, 0);
    gl.colorMask(true, true, true, true);
    gl.drawElements(gl.TRIANGLES, faces.length, gl.UNSIGNED_SHORT, 0);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.DEPTH_TEST);

    use(dots, dotMesh);
    gl.drawArrays(gl.POINTS, 0, DOTS);
    gl.bindVertexArray(null);
  }

  // 30 pictures a second in use, 12 while another app has the focus and nothing is being said, none while hidden.
  let rate = 0;
  function run() {
    const busy = document.hasFocus() || state === "speaking" || form < 1;
    const next = document.hidden || !canvas.isConnected || still.matches ? 0 : busy ? 33 : 83;
    if (next === rate && timer) return;
    clearInterval(timer);
    timer = next ? setInterval(() => (canvas.isConnected ? draw() : run()), next) : null;
    rate = next;
    if (canvas.isConnected) draw();
  }
  const over = (e) => { look = { x: (e.clientX / innerWidth - 0.35) * 1.2, y: (e.clientY / innerHeight - 0.35) * 1.2 }; };
  addEventListener("pointermove", over);
  document.addEventListener("pointerleave", () => { look = { x: 0, y: 0 }; });
  for (const e of ["focus", "blur"]) addEventListener(e, run);
  document.addEventListener("visibilitychange", run);
  const parts = (c) => c.match(/\w\w/g).slice(0, 3).map((x) => parseInt(x, 16) / 255);

  return {
    set(s) {
      state = s;
      run();
      if (still.matches) draw();
    },
    level(v) { loud = Math.max(loud, Math.min(1, v)); },
    /** Builds itself up again from the beam. */
    appear() {
      form = still.matches ? 1 : 0;
      last = performance.now();
      run();
    },
    dress() {
      const css = getComputedStyle(document.documentElement);
      const [a, b] = ["--accent", "--glow"].map((k) => parts(css.getPropertyValue(k).trim()));
      // A deeper blue than the text, since light that is already pale looks like plaster.
      colors = { tint: a.map((v, i) => Math.min(1, v * 0.5 + b[i] * 0.62)), hot: parts(css.getPropertyValue("--second").trim()) };
      draw();
    },
    run,
    draw,
  };
}
