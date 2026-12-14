import {
  ACESFilmicToneMapping, AdditiveBlending, BackSide, BufferAttribute, CanvasTexture, CapsuleGeometry, Color, CylinderGeometry, DirectionalLight,
  DoubleSide, FogExp2, Group, HalfFloatType, InstancedBufferAttribute, InstancedMesh, LatheGeometry, MathUtils, Mesh, MeshBasicMaterial,
  MeshPhysicalMaterial, Object3D, PerspectiveCamera, PMREMGenerator, PointLight, Scene, SphereGeometry, SRGBColorSpace, Timer,
  Vector2, Vector3, WebGLRenderer, WebGLRenderTarget, type BufferGeometry, type Material, PlaneGeometry,
} from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

/*
 * The opening: two halves of a glass capsule come together around a swirl of beads, the light goes off at the joint, and
 * the loose tablets behind it fall into the line of a heartbeat. Everything is drawn here; no picture or model is loaded.
 */

const tints = { pink: '#ffb8d2', mint: '#8fd8d2', white: '#ffffff', blue: '#0a3fb5' };
const night = '#030d30';
const radius = 0.95;
const half = 1.55; // the straight part of one half
const closedAt = 2.3;
const beat = 2.6; // seconds between two pulses of light

/** Seconds at which the still picture (no motion wanted) is taken: closed, with the light on the line. */
const still = closedAt + beat * 0.62 + 2;

const settings: WebGLContextAttributes = { alpha: false, antialias: false, depth: true, powerPreference: 'high-performance' };

const ease = (x: number) => 1 - (1 - MathUtils.clamp(x, 0, 1)) ** 4;
const bump = (x: number, at: number, width: number) => Math.exp(-(((x - at) / width) ** 2));

/** One heartbeat every 7 units: a small wave, the spike, a round wave. */
function trace(x: number) {
  const u = MathUtils.euclideanModulo(x + 6.4, 7);
  return 0.32 * bump(u, 1.2, 0.35) - 0.45 * bump(u, 2.2, 0.2) + 3.1 * bump(u, 2.95, 0.36) - 1 * bump(u, 3.75, 0.24) + 0.62 * bump(u, 5.2, 0.5);
}

/** Points along the trace at equal distances, so the spike has as many tablets as the flat part. */
function alongTrace(shape: (x: number) => number, from: number, to: number, step: number) {
  const points: Vector2[] = [];
  let last = new Vector2(from, shape(from));
  points.push(last);
  for (let x = from; x < to; x += 0.01) {
    const here = new Vector2(x, shape(x));
    if (here.distanceTo(last) >= step) {
      points.push(here);
      last = here;
    }
  }
  return points;
}

/** Light of its own for each instance, in the colour of that instance. */
function glowing(material: MeshPhysicalMaterial) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float glow;\nvarying float vGlow;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vGlow;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vGlow;');
  };
  return material;
}

/** Clear plastic without the costly transmission pass: see-through in front, brighter towards the edge, highlights kept. */
function clear(side: typeof BackSide | typeof DoubleSide | 0) {
  const material = new MeshPhysicalMaterial({ color: '#cfe0ff', roughness: 0.04, clearcoat: 1, transparent: true, depthWrite: false, side, envMapIntensity: 1.5 });
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `float edge = pow(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 2.6);
      vec3 shine = reflectedLight.directSpecular + reflectedLight.indirectSpecular;
      outgoingLight = shine * 1.4 + vec3(0.45, 0.66, 1.0) * edge * 0.75;
      diffuseColor.a = clamp(0.05 + edge * 0.6 + dot(shine, vec3(0.5)), 0.0, 1.0);
      #include <opaque_fragment>`,
    );
  };
  return material;
}

function tabletGeometry() {
  const profile = [[0, -0.16], [0.24, -0.14], [0.36, -0.1], [0.4, -0.06], [0.4, 0.06], [0.36, 0.1], [0.24, 0.14], [0, 0.16]];
  return new LatheGeometry(profile.map(([x, y]) => new Vector2(x, y)), 28).rotateX(Math.PI / 2);
}

/** White on one end and print blue on the other; the instance colour tints the white end. */
function capsuleGeometry() {
  const geometry = new CapsuleGeometry(0.2, 0.42, 8, 18);
  const at = geometry.getAttribute('position');
  const blue = new Color('#2f6bff');
  const colors = new Float32Array(at.count * 3);
  for (let i = 0; i < at.count; i++) {
    const c = at.getY(i) > 0 ? blue : new Color(1, 1, 1);
    c.toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new BufferAttribute(colors, 3));
  return geometry;
}

/** One half of the large capsule: a tube with a round end, open at the joint. */
function shell(r: number, length: number) {
  const points: Vector2[] = [];
  for (let i = 0; i <= 24; i++) {
    const a = (i / 24) * (Math.PI / 2);
    points.push(new Vector2(Math.sin(a) * r, length + Math.cos(a) * r));
  }
  for (let i = 1; i <= 6; i++) {
    points.push(new Vector2(r, length * (1 - i / 6)));
  }
  return new LatheGeometry(points.reverse(), 72);
}

/** The name printed on the capsule, as a maker prints it on a real one. */
function imprint() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 200;
  const pen = canvas.getContext('2d')!;
  pen.fillStyle = '#fff';
  pen.font = "800 118px 'Archivo Variable', sans-serif";
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.fillText('BATON', 256, 104);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  texture.center.set(0.5, 0.5);
  texture.rotation = Math.PI / 2;
  return texture;
}

/** A dark studio with three lamps: what the glass and the coating reflect. */
function studio(renderer: WebGLRenderer) {
  const room = new Scene();
  room.background = new Color('#04103c');
  const lamp = (color: string, strength: number, size: [number, number], at: [number, number, number]) => {
    const mesh = new Mesh(new PlaneGeometry(...size), new MeshBasicMaterial({ color: new Color(color).multiplyScalar(strength), side: DoubleSide }));
    mesh.position.set(...at);
    mesh.lookAt(0, 0, 0);
    room.add(mesh);
  };
  lamp('#ffffff', 11, [7, 2.2], [0, 7, 3]);
  lamp('#ffb8d2', 7, [1.6, 8], [-8, 0, 2]);
  lamp('#8fd8ff', 8, [1.6, 8], [8, 1, -1]);
  lamp('#3f74ff', 5, [9, 2], [0, -7, 2]);
  const maker = new PMREMGenerator(renderer);
  const target = maker.fromScene(room, 0.03);
  maker.dispose();
  release(room);
  return target;
}

function release(scene: Scene) {
  scene.traverse((o) => {
    const mesh = o as Mesh;
    (mesh.geometry as BufferGeometry | undefined)?.dispose();
    for (const m of ([] as Material[]).concat(mesh.material ?? [])) {
      (m as MeshBasicMaterial).map?.dispose();
      m.dispose();
    }
    if (o instanceof InstancedMesh) {
      o.dispose();
    }
  });
}

interface Piece {
  home: Vector3;
  /** Where a loose tablet was scattered, before it makes room for the words. */
  free: Vector3;
  hidden: boolean;
  from: Vector3;
  turn: Vector3;
  spin: number;
  size: number;
  delay: number;
  onLine: boolean;
}

export interface OpeningScene {
  /** Flies into the capsule; resolves when the page behind may show. */
  leave: () => Promise<void>;
  dispose: () => void;
}

/** Throws where the browser has no WebGL; the page then keeps its flat picture. */
export function startOpening(canvas: HTMLCanvasElement, wanted: boolean, onReady: () => void): OpeningScene {
  const small = Math.min(window.innerWidth, window.innerHeight) < 700;
  // A computer that draws 3D without a graphics card gets one still picture: the film would stand still anyway.
  const fast = canvas.getContext('webgl2', { ...settings, failIfMajorPerformanceCaveat: true });
  const context = fast ?? canvas.getContext('webgl2', settings);
  if (!context) {
    throw new Error('no WebGL');
  }
  let moving = wanted && fast !== null;
  const renderer = new WebGLRenderer({ canvas, context });
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  let ratio = fast ? Math.min(window.devicePixelRatio, small ? 1.5 : 1.75) : 1;

  const scene = new Scene();
  scene.background = new Color(night);
  scene.fog = new FogExp2(night, 0.028);
  const reflections = studio(renderer);
  scene.environment = reflections.texture;
  const camera = new PerspectiveCamera(32, 1, 0.1, 80);

  const key = new DirectionalLight('#ffffff', 1.6);
  key.position.set(-3, 6, 8);
  const joint = new PointLight('#cfe4ff', 0, 30, 1.6);
  scene.add(key, joint);

  // ---- the glow behind: a round field of print blue, so the capsule stands before light and not before black
  const halo = new Mesh(
    new PlaneGeometry(46, 46),
    new MeshBasicMaterial({ map: glowTexture(), transparent: true, depthWrite: false, blending: AdditiveBlending, fog: false }),
  );
  halo.position.z = -9;
  scene.add(halo);

  // ---- the large capsule
  const capsule = new Group();
  const blueHalf = new Group();
  const clearHalf = new Group();
  const coat = new MeshPhysicalMaterial({ color: '#1450dc', roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.06, side: DoubleSide, envMapIntensity: 1.1 });
  blueHalf.add(new Mesh(shell(radius * 1.025, half), coat));
  const name = new Mesh(
    new CylinderGeometry(radius * 1.029, radius * 1.029, 1.5, 40, 1, true, -0.36, 0.72),
    new MeshPhysicalMaterial({ map: imprint(), transparent: true, roughness: 0.4, clearcoat: 1, emissive: '#ffffff', emissiveIntensity: 0.06 }),
  );
  name.position.y = half * 0.62;
  blueHalf.add(name);
  const inner = new Mesh(shell(radius, half), clear(BackSide));
  const outer = new Mesh(shell(radius, half), clear(0));
  inner.renderOrder = 1;
  outer.renderOrder = 3;
  clearHalf.add(inner, outer);
  clearHalf.rotation.z = Math.PI;
  capsule.add(blueHalf, clearHalf);
  scene.add(capsule);

  // ---- the beads in it
  const random = seeded(7);
  const spread = (n: number) => (random() - 0.5) * 2 * n;
  const beadCount = small ? 110 : 190;
  const beads = new InstancedMesh(
    new SphereGeometry(0.135, 18, 14),
    glowing(new MeshPhysicalMaterial({ roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.1 })),
    beadCount,
  );
  const beadGlow = new InstancedBufferAttribute(new Float32Array(beadCount), 1);
  beads.geometry.setAttribute('glow', beadGlow);
  beads.frustumCulled = false;
  const beadHomes: { home: Vector3; from: number; height: number; far: number; delay: number }[] = [];
  const palette = [tints.pink, tints.mint, tints.white, tints.pink, tints.mint, '#5c8dff'].map((c) => new Color(c));
  while (beadHomes.length < beadCount) {
    const p = new Vector3(spread(radius), -random() * (half + radius), spread(radius));
    const limit = radius - 0.17;
    const down = Math.max(0, -p.y - half);
    if (Math.hypot(p.x, p.z, down) < limit) {
      beads.setColorAt(beadHomes.length, palette[beadHomes.length % palette.length]!);
      beadHomes.push({ home: p, from: random() * Math.PI * 2, height: spread(2.4), far: 4 + random() * 5, delay: random() * 0.55 });
    }
  }
  beads.renderOrder = 2;
  capsule.add(beads);

  // ---- the tablets behind it
  const loose = small ? 26 : 60;
  const pieces: Piece[] = [
    ...Array.from({ length: small ? 90 : 130 }, () => ({ home: new Vector3(0, 0, -3.2 + spread(0.12)), onLine: true, size: 0.46 })),
    ...Array.from({ length: loose }, () => ({ home: new Vector3(spread(17), spread(8.5), -5 - random() * 9), onLine: false, size: 0.7 + random() * 0.7 })),
  ].map((p) => ({
    ...p,
    free: p.home.clone(),
    hidden: false,
    from: new Vector3(p.home.x * 1.15 + spread(p.onLine ? 15 : 5), spread(9) + 3, p.home.z + spread(5) - 2),
    turn: new Vector3(spread(0.5), spread(0.5), random() * Math.PI * 2),
    spin: spread(0.5),
    delay: random() * 0.5,
  }));
  const kinds = [pieces.filter((_, i) => i % 3 !== 2), pieces.filter((_, i) => i % 3 === 2)];
  const meshes = [tabletGeometry(), capsuleGeometry()].map((geometry, kind) => {
    const list = kinds[kind]!;
    geometry.setAttribute('glow', new InstancedBufferAttribute(new Float32Array(list.length), 1));
    const mesh = new InstancedMesh(
      geometry,
      glowing(new MeshPhysicalMaterial({ roughness: 0.42, clearcoat: 0.7, clearcoatRoughness: 0.25, vertexColors: kind === 1, envMapIntensity: 0.55 })),
      list.length,
    );
    list.forEach((_, i) => mesh.setColorAt(i, palette[(i * 7 + kind) % 5]!));
    mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
  });

  // ---- light that spreads over what is bright
  const target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  const bloom = new UnrealBloomPass(new Vector2(1, 1), 0.5, 0.65, 0.82);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  /** The line runs flat under the words and beats around the capsule; loose tablets keep away from the words. */
  const arrange = (wide: boolean, low: boolean) => {
    const floor = wide ? -3.1 : centre.y - 2.5;
    const height = wide ? 1.45 : 1.1;
    const shape = (x: number) => floor + height * trace((x - centre.x) * (wide ? 1 : 1.55)) * (wide ? MathUtils.smoothstep(x, -2.6, -1.4) : 1);
    const points = alongTrace(shape, low ? -1.2 : wide ? -15 : -8, wide ? 17 : 8, small ? 0.5 : 0.44);
    let next = 0;
    for (const p of pieces) {
      if (p.onLine) {
        const at = points[next++];
        p.hidden = at === undefined;
        p.home.set(at?.x ?? 0, at?.y ?? 0, p.home.z);
        continue;
      }
      p.home.copy(p.free);
      const deep = distance - p.home.z;
      const up = p.home.y / (deep * Math.tan(MathUtils.degToRad(16)));
      const along = p.home.x / (deep * Math.tan(MathUtils.degToRad(16)) * camera.aspect);
      if (wide && along < 0.02 && Math.abs(up) < 0.72) {
        p.home.x = -p.home.x;
      } else if (!wide && up < 0.05) {
        p.home.y = -p.home.y + 1;
      }
    }
  };

  const place = new Vector3();
  const centre = new Vector3();
  let distance = 15;
  const fit = () => {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) {
      return;
    }
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    composer.setPixelRatio(ratio);
    composer.setSize(w, h);
    camera.aspect = w / h;
    const wide = camera.aspect > 1.05;
    const low = wide && h < 480; // a phone on its side: the words fill the height
    distance = wide ? 15 : MathUtils.clamp(11.5 / camera.aspect, 15, 24);
    // Wide: the words stand left, the capsule right. Tall: the capsule above the words.
    centre.set(wide ? Math.min(2.9, camera.aspect * 1.65) : 0, wide ? 0.15 : distance * 0.1, 0);
    camera.updateProjectionMatrix();
    arrange(wide, low);
  };
  fit();
  const watch = new ResizeObserver(() => {
    fit();
    if (!moving) {
      draw(still, 0);
    }
  });
  watch.observe(canvas);

  const pointer = new Vector2();
  const eye = new Vector2();
  const onPointer = (e: PointerEvent) => pointer.set((e.clientX / window.innerWidth) * 2 - 1, 1 - (e.clientY / window.innerHeight) * 2);
  if (moving) {
    window.addEventListener('pointermove', onPointer, { passive: true });
  }

  const dummy = new Object3D();
  let leavingAt: number | null = null;

  function draw(t: number, dt: number) {
    const close = ease((t - 0.35) / (closedAt - 0.35));
    const since = t - closedAt;
    const flash = since < 0 ? 0 : Math.exp(-since * 2.4);
    const pulse = since < 0 ? 0 : Math.exp(-MathUtils.euclideanModulo(since, beat) * 3);
    const out = leavingAt === null ? 0 : MathUtils.clamp((t - leavingAt) / 0.75, 0, 1) ** 2.2;

    eye.lerp(pointer, 1 - Math.exp(-dt * 3));
    camera.position.set(eye.x * 1.1, eye.y * 0.7, distance + (1 - ease(t / 3.2)) * 5);
    camera.position.lerp(place.copy(centre).setZ(1.2), out);
    camera.lookAt(centre.x * out + eye.x * 0.2, centre.y * out, 0);

    // ---- the large capsule: it lies like the mark of Baton, lower left to upper right
    const apart = (1 - close) * 3.4;
    blueHalf.position.y = apart;
    clearHalf.position.y = -apart;
    capsule.position.copy(centre);
    capsule.position.y += Math.sin(t * 0.8) * 0.1;
    capsule.rotation.set(0.12 + Math.sin(t * 0.5) * 0.06 - eye.y * 0.15, (1 - close) * 3.2 + Math.sin(t * 0.42) * 0.34 + eye.x * 0.3, -0.82 + Math.sin(t * 0.33) * 0.05, 'ZXY');
    joint.position.copy(capsule.position).setZ(1.6);
    joint.intensity = 40 * flash + 9 * pulse + 4 * close;

    beadHomes.forEach((b, i) => {
      const k = ease((t - 0.2 - b.delay) / (closedAt - b.delay - 0.25));
      const a = b.from + (1 - k) * 5 + t * 0.12;
      const away = (1 - k) * b.far;
      const breathe = Math.sin(t * 1.3 + i) * 0.012;
      const cos = Math.cos(t * 0.12);
      const sin = Math.sin(t * 0.12);
      dummy.position.set(b.home.x * cos - b.home.z * sin + Math.cos(a) * away, b.home.y + breathe + (1 - k) * b.height, b.home.x * sin + b.home.z * cos + Math.sin(a) * away);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(0.6 + 0.4 * k);
      dummy.updateMatrix();
      beads.setMatrixAt(i, dummy.matrix);
      beadGlow.setX(i, 0.12 + 0.5 * (1 - k) + flash * 0.7 + pulse * 0.3 * (0.6 + 0.4 * Math.sin(i * 2.1)));
    });
    beads.instanceMatrix.needsUpdate = true;
    beadGlow.needsUpdate = true;

    // ---- the line: a light runs along it from left to right, once for each beat
    const head = -19 + MathUtils.euclideanModulo(since - 0.35, beat) * (40 / beat);
    const ring = since * 13;
    meshes.forEach((mesh, kind) => {
      const glow = mesh.geometry.getAttribute('glow') as InstancedBufferAttribute;
      kinds[kind]!.forEach((p, i) => {
        const k = p.onLine ? ease((since + 0.25 - p.delay * 0.7) / 1.5) : ease((t - p.delay) / 4);
        dummy.position.lerpVectors(p.from, p.home, k);
        dummy.position.y += Math.sin(t * 0.7 + p.home.x * 1.7) * (p.onLine ? 0.035 : 0.25) + (1 - k) * Math.sin(t + p.delay * 9) * 0.4;
        const behind = head - dummy.position.x;
        const lit = !p.onLine || since < 0.35 ? 0 : behind < 0 ? Math.exp(-(behind * behind) * 5) : Math.exp(-behind * 0.42);
        const wave = since < 0 ? 0 : bump(Math.hypot(dummy.position.x - centre.x, dummy.position.y - centre.y), ring, 1.5) * Math.exp(-since * 1.4);
        dummy.rotation.set(p.turn.x + (1 - k) * 5, p.turn.y + (p.onLine ? 0 : t * p.spin) + (1 - k) * 4, p.turn.z + t * p.spin * 0.4);
        dummy.scale.setScalar(p.hidden ? 0 : p.size * (1 + lit * 0.35));
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        glow.setX(i, lit * 1.5 + wave * 1.6 + (p.onLine ? 0.05 * k : 0));
      });
      mesh.instanceMatrix.needsUpdate = true;
      glow.needsUpdate = true;
    });

    halo.position.x = centre.x;
    halo.position.y = centre.y;
    (halo.material as MeshBasicMaterial).opacity = 0.22 + 0.3 * close + 0.35 * flash + 0.1 * pulse;
    bloom.strength = 0.4 + flash * 0.3 + out * 1.6;
    renderer.toneMappingExposure = 1.05 + out * 2.5;
    composer.render();
  }

  const timer = new Timer();
  let gone = false;
  let time = 0;
  let seconds = 0;
  let skip = 3;
  const times: number[] = [];
  const tick = (now: number) => {
    timer.update(now);
    const took = timer.getDelta();
    const dt = Math.min(took, 0.05); // a stutter slows the film, it does not skip a part
    time += dt;
    draw(time, dt);
    // A weak tablet: fewer pixels first, then no spread of light, then a still picture. Most frames have to be slow;
    // one long one is only the start or another program.
    if (skip > 0) {
      skip -= 1;
      return;
    }
    times.push(took);
    seconds += took;
    if (seconds > 0.9 && times.length > 2) {
      const usual = times.sort((a, b) => a - b)[times.length >> 1]!;
      if (usual > 0.14 || (usual > 0.036 && !bloom.enabled)) {
        moving = false;
        renderer.setAnimationLoop(null);
        ratio = 1;
        fit();
        draw(Math.max(time, still), 0);
      } else if (usual > 0.036 && ratio > 1) {
        ratio = 1;
        fit();
      } else if (usual > 0.036) {
        bloom.enabled = false;
      }
      times.length = 0;
      seconds = 0;
    }
  };

  // Made ready behind the plain page: the first picture is slow, and the film would start with a jump.
  renderer.setRenderTarget(target);
  const made = renderer.compileAsync(scene, camera);
  renderer.setRenderTarget(null);
  void made.then(() => {
    if (gone) {
      return;
    }
    draw(0, 0);
    if (moving) {
      timer.connect(document); // the film waits while the tab is hidden
      renderer.setAnimationLoop(tick);
    } else {
      draw(still, 0);
    }
    onReady();
  });

  return {
    leave: () => {
      if (!moving) {
        return Promise.resolve();
      }
      leavingAt = time;
      return new Promise((done) => setTimeout(done, 620));
    },
    dispose: () => {
      gone = true;
      renderer.setAnimationLoop(null);
      watch.disconnect();
      window.removeEventListener('pointermove', onPointer);
      timer.dispose();
      release(scene);
      reflections.dispose();
      bloom.dispose();
      composer.dispose();
      target.dispose();
      renderer.dispose();
    },
  };
}

function glowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const pen = canvas.getContext('2d')!;
  const light = pen.createRadialGradient(128, 128, 0, 128, 128, 128);
  light.addColorStop(0, 'rgb(38 104 255)');
  light.addColorStop(0.35, 'rgb(14 62 186 / 0.6)');
  light.addColorStop(1, 'rgb(3 13 48 / 0)');
  pen.fillStyle = light;
  pen.fillRect(0, 0, 256, 256);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** The same scatter at every visit. */
function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}
