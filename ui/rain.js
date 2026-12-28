"use strict";
/** Draws the city behind the panes, seen through wet glass. Each pane is its own piece of glass: it bends the view near its edge. */
const Rain = (() => {
  const VERT = `#version 300 es
  in vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }`;
  const FRAG = `#version 300 es
  precision highp float;
  uniform vec2 size; uniform float scale, time; uniform sampler2D soft, sharp;
  uniform vec4 pane[3]; uniform vec2 shape[3]; // left, top, width, height; corner radius and how far it is turned
  uniform int panes; uniform vec3 tint;
  out vec4 color;
  float rnd(vec2 v) { v = fract(v * vec2(123.34, 456.21)); v += dot(v, v + 45.32); return fract(v.x * v.y); }
  float box(vec2 q, vec2 half_, float r) { vec2 d = abs(q) - half_ + r; return length(max(d, 0.)) + min(max(d.x, d.y), 0.) - r; }
  vec2 cover(vec2 px) { // fills the window with the picture without stretching it
    float want = 16. / 9., have = size.x / size.y; vec2 uv = px / size - .5;
    return (have > want ? vec2(uv.x, uv.y * want / have) : vec2(uv.x * have / want, uv.y)) + .5;
  }
  // Water: x is thickness, y is where a drop has just wiped the mist away.
  vec2 beads(vec2 px, float cell, float amount, float seed) {
    vec2 id = floor(px / cell); vec2 f = px - (id + .5) * cell;
    float a = rnd(id + seed), b = rnd(id + seed + 7.7), c = rnd(id + seed + 3.1);
    float life = fract(time * (.012 + .02 * b) + c), r = cell * (.1 + .19 * b) * smoothstep(0., .25, life) * smoothstep(1., .85, life);
    vec2 at = (vec2(b, c) - .5) * cell * .42; float d = length((f - at) * vec2(1., .86));
    return vec2(step(a, amount) * smoothstep(r, r * .15, d) * r * .11, 0.);
  }
  vec2 runs(vec2 px, float wide, float tall, float seed) {
    float col = floor(px.x / wide), h = rnd(vec2(col, seed)); float t = time * (.035 + .045 * h) + h * 9.;
    float y = px.y / tall - t - .16 * sin(t * 9. + h * 20.) * .5; float row = floor(y), n = rnd(vec2(col * 1.7 + seed, row));
    if (n > .42) return vec2(0.);
    float wob = sin(px.y / 31. + h * 40.) * 3.; vec2 q = vec2(px.x - (col + .5) * wide - (n * 2. - .42) * wide * .4 - wob, (fract(y) - .84) * tall);
    float r = 4. + 8. * n; float head = smoothstep(r, r * .2, length(q * vec2(1., .74 + .1 * sign(q.y))));
    float up = -q.y, fade = smoothstep(tall * .8, 0., up) * step(0., up), wide_ = r * .62 * fade;
    float trail = smoothstep(wide_, wide_ * .5, abs(q.x)) * fade;
    vec2 g = vec2(q.x, mod(up, 17.) - 8.5); float left = smoothstep(r * .3 * fade, 0., length(g)) * step(r, up) * fade;
    return vec2((head + left * .4) * r * .1, trail);
  }
  vec2 water(vec2 px) {
    vec2 w = beads(px, 15., .3, 1.) + beads(px + 7., 34., .26, 5.) + runs(px, 74., 430., 2.) + runs(px + 31., 118., 610., 8.);
    return vec2(min(w.x, 1.4), min(w.y, 1.));
  }
  void main() {
    vec2 px = vec2(gl_FragCoord.x, size.y * scale - gl_FragCoord.y) / scale; // CSS pixels from the top left
    float d = 1e4; vec2 out_ = vec2(0.);
    for (int i = 0; i < panes; i++) {
      vec2 q = px - pane[i].xy - vec2(0., pane[i].w * .5); float s = sin(shape[i].y), c = cos(shape[i].y);
      float x = q.x * 1100. / (c * 1100. + q.x * s); q = vec2(x - pane[i].z * .5, q.y * (1100. - x * s) / 1100.);
      vec2 h = pane[i].zw * .5; float r = shape[i].x, e = box(q, h, r);
      if (e < d) { d = e; out_ = vec2(box(q + vec2(1., 0.), h, r) - e, box(q + vec2(0., 1.), h, r) - e); }
    }
    float inside = smoothstep(.6, -.6, d);
    if (inside <= 0.) { color = vec4(0.); return; }
    float rim = pow(smoothstep(20., 0., -d), 2.);
    vec2 at[3]; // one loop, so the graphics driver compiles the water once instead of three times
    for (int i = 0; i < 3; i++) at[i] = water(px + vec2(i == 1, i == 2));
    vec2 w = at[0]; vec2 n = vec2(at[1].x, at[2].x) - w.x;
    vec2 bend = px - out_ * rim * 46.;
    float wet = smoothstep(.02, .3, w.x);
    vec3 mist = textureLod(soft, cover(bend), 0.).rgb;
    vec3 clear = textureLod(sharp, cover(bend + n * 190.), .5).rgb;
    vec3 c = mix(mist * .92 + tint * .05, clear, clamp(wet + w.y * .5, 0., 1.));
    c += wet * (max(0., dot(n, vec2(.55, .8))) * 1.1 - max(0., -dot(n, vec2(.55, .8))) * .35) * vec3(.8, .95, 1.); // light catches the drops
    c += rim * (.05 + .16 * max(0., dot(out_, normalize(vec2(-.5, -.8))))) * vec3(.85, .96, 1.);
    color = vec4(c, 1.) * inside;
  }`;

  let gl, canvas, u, ready = false, timer = null, sharpest = 1.5, layout = () => [];
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const began = performance.now();

  function compile(type, source) {
    const s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    return s;
  }
  async function picture(unit, src) {
    const img = new Image();
    img.src = src;
    await img.decode();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.MIRRORED_REPEAT);
  }

  function draw() {
    if (!ready || canvas.hidden || document.hidden) return;
    const scale = Math.min(devicePixelRatio, sharpest);
    const [w, h] = [Math.round(innerWidth * scale), Math.round(innerHeight * scale)];
    if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
    gl.viewport(0, 0, w, h);
    const list = layout().slice(0, 3);
    const boxes = new Float32Array(12);
    const shapes = new Float32Array(6);
    list.forEach((p, i) => {
      boxes.set([p.x, p.y, p.w, p.h], i * 4);
      shapes.set([p.r, p.turn ?? 0], i * 2);
    });
    gl.uniform2f(u.size, innerWidth, innerHeight);
    gl.uniform1f(u.scale, scale);
    gl.uniform1f(u.time, still.matches ? 40 : 40 + (performance.now() - began) / 1000);
    gl.uniform4fv(u.pane, boxes);
    gl.uniform2fv(u.shape, shapes);
    gl.uniform1i(u.panes, list.length);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Resolves to false when this computer can't draw it, so the caller can use plain glass. */
  async function start(el, panes, scene, { scale = 1.5, wait = 33 } = {}) {
    canvas = el;
    sharpest = scale;
    layout = panes;
    try {
      gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: "low-power" });
      if (!gl) return false;
      const prog = gl.createProgram();
      gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
      gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
      gl.linkProgram(prog);
      // Some graphics drivers take seconds here. Waiting this way keeps the app usable meanwhile.
      const later = gl.getExtension("KHR_parallel_shader_compile");
      while (later && !gl.getProgramParameter(prog, later.COMPLETION_STATUS_KHR)) await new Promise((r) => setTimeout(r, 50));
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || "The rain could not be prepared.");
      gl.useProgram(prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const p = gl.getAttribLocation(prog, "p");
      gl.enableVertexAttribArray(p);
      gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
      u = Object.fromEntries(["size", "scale", "time", "pane", "shape", "panes", "tint", "soft", "sharp"].map((n) => [n, gl.getUniformLocation(prog, n)]));
      await picture(0, scene.soft);
      await picture(1, scene.sharp);
      gl.uniform1i(u.soft, 0);
      gl.uniform1i(u.sharp, 1);
      gl.uniform3f(u.tint, 0.5, 0.72, 0.85);
    } catch (err) {
      console.warn("Rain is off:", err);
      return false;
    }
    ready = true;
    canvas.addEventListener("webglcontextlost", () => {
      ready = false;
      canvas.dispatchEvent(new Event("rainlost"));
    });
    addEventListener("resize", draw);
    // 30 pictures a second while in use, 8 while another app has the focus, none while hidden.
    const run = () => {
      clearInterval(timer);
      if (!document.hidden && !still.matches) timer = setInterval(draw, document.hasFocus() ? wait : 125);
      draw();
    };
    for (const e of ["focus", "blur"]) addEventListener(e, run);
    document.addEventListener("visibilitychange", run);
    still.addEventListener("change", run);
    run();
    return true;
  }
  return { start, draw };
})();
