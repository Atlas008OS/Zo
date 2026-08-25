// La Oficina en isométrico.
//
// Un edificio de una planta visto en diamante: ocho salas alrededor de un atrio
// central con EL NÚCLEO. Cada sala es un rol de la cadena. Verde trabaja, gris
// libre — y los handoffs cruzan el edificio pasando siempre por el núcleo.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { roomPlaque, nameTag, plainLabel, screenTexture, handoffTexture, glowTexture } from './labels.js';

const CELDA = 12;          // lado de cada sala
const PASO = 13.6;         // distancia entre centros de sala (deja pasillo)
const MURO = 2.6;          // alto de los muros
const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const suave = (t) => t * t * (3 - 2 * t);

// Materiales cálidos, al estilo de la referencia.
const PALETA = {
  base: '#2e2119',
  sueloSala: '#9c8262',
  sueloAtrio: '#7d6a52',
  muro: '#c7b590',
  muroInterior: '#efe4c9',
  remate: '#b9a683',
  madera: '#6d4f34',
  maderaOscura: '#4a3524',
  metal: '#2a2a30',
  piel: '#e8c9a4',
  pelo: '#3a2a20',
  planta: '#4f7a4a',
  nucleo: '#4dd8e8',
  nucleoOscuro: '#17434e',
};

// Rejilla 3×3. Las ocho casillas del perímetro son salas; el centro, el atrio.
// El orden del anillo es el de la cadena, en el sentido de las agujas del reloj.
const CASILLAS = {
  TL: [-PASO, -PASO], TC: [0, -PASO], TR: [PASO, -PASO],
  ML: [-PASO, 0], MR: [PASO, 0],
  BL: [-PASO, PASO], BC: [0, PASO], BR: [PASO, PASO],
};

export class Office {
  constructor(canvas, { roles, chain, gates }) {
    this.roles = roles;
    this.chain = chain;
    this.gateKeys = Object.keys(gates);
    this.gateLabels = gates;
    this.salas = new Map();
    this.flights = [];
    this.salidas = [];
    this.reloj = { anterior: performance.now(), total: 0 };
    this.pulsoNucleo = 0;
    this.modo = 'iso';
    this.seleccion = null;
    this.alClicar = null;

    // Rol → casilla. El anillo empieza arriba a la izquierda y gira en el
    // sentido del reloj, así que la cadena se lee sola.
    this.mapa = {
      specifier: 'TL', coder: 'TC', cleaner: 'TR',
      architect: 'MR', hardener: 'BR', qa: 'BC',
    };
    this.extras = { BL: 'recepcion', ML: 'constitucion' };

    this.#renderer(canvas);
    this.#escena();
    this.#edificio();
    this.#nucleo();
    this.#salas();
    this.#recepcion();
    this.#salaConstitucion();
    this.#postproceso();
    this.#raton(canvas);

    this.onResize = this.#resize.bind(this);
    window.addEventListener('resize', this.onResize);
    this.#resize();
    this.renderer.setAnimationLoop(this.#frame.bind(this));
  }

  // ── infraestructura ──────────────────────────────────────────────────────
  #renderer(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
  }

  #escena() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#080604');

    // Cámara ortográfica: es lo que da el look isométrico de la referencia.
    this.zoomIso = 22.5;
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 400);
    this.camera.position.set(60, 58, 60);
    this.camera.lookAt(0, 0, 0);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.maxPolarAngle = Math.PI * 0.46;
    this.controls.minZoom = 0.45;
    this.controls.maxZoom = 4;
    this.controls.target.set(0, 0, 0);

    this.scene.add(new THREE.AmbientLight('#5a4b3c', 0.75));
    this.scene.add(new THREE.HemisphereLight('#8f7a5e', '#15100c', 0.7));

    const sol = new THREE.DirectionalLight('#ffe0b4', 1.9);
    sol.position.set(46, 62, 34);
    sol.castShadow = true;
    sol.shadow.mapSize.set(2048, 2048);
    sol.shadow.camera.near = 1;
    sol.shadow.camera.far = 180;
    const d = 34;
    Object.assign(sol.shadow.camera, { left: -d, right: d, top: d, bottom: -d });
    sol.shadow.bias = -0.0016;
    sol.shadow.normalBias = 0.03;
    this.scene.add(sol);

    const frio = new THREE.DirectionalLight('#7fb6d8', 0.55);
    frio.position.set(-38, 30, -30);
    this.scene.add(frio);
  }

  #postproceso() {
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.34, 0.6, 0.78);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
  }

  // ── el edificio ──────────────────────────────────────────────────────────
  #edificio() {
    const g = new THREE.Group();

    const ancho = PASO * 2 + CELDA + 2.2;
    const losa = new THREE.Mesh(
      new THREE.BoxGeometry(ancho, 0.9, ancho),
      new THREE.MeshStandardMaterial({ color: PALETA.base, roughness: 0.92 }),
    );
    losa.position.y = -0.45;
    losa.receiveShadow = true;
    g.add(losa);

    // Pasillos: el hueco entre salas, un tono más oscuro.
    const pasillo = new THREE.Mesh(
      new THREE.BoxGeometry(ancho - 1.4, 0.12, ancho - 1.4),
      new THREE.MeshStandardMaterial({ color: '#6a5945', roughness: 0.95 }),
    );
    pasillo.position.y = 0.02;
    pasillo.receiveShadow = true;
    g.add(pasillo);

    // Alfombra roja de la entrada, desde la puerta hasta el atrio.
    const alfombra = new THREE.Mesh(
      new THREE.BoxGeometry(2.4, 0.05, PASO + CELDA / 2),
      new THREE.MeshStandardMaterial({ color: '#7d3b34', roughness: 0.95 }),
    );
    alfombra.position.set(-PASO, 0.1, PASO * 0.45);
    alfombra.receiveShadow = true;
    g.add(alfombra);

    const entrada = plainLabel('E N T R A D A', { color: 'rgba(242,239,232,.42)', ancho: 6, font: '600 20px ui-sans-serif, sans-serif' });
    entrada.position.set(-PASO, 0.6, ancho / 2 + 1.4);
    g.add(entrada);

    this.scene.add(g);
    this.edificio = g;
  }

  // ── el núcleo (el cerebro compartido) ────────────────────────────────────
  #nucleo() {
    const g = new THREE.Group();

    const suelo = new THREE.Mesh(
      new THREE.BoxGeometry(CELDA, 0.16, CELDA),
      new THREE.MeshStandardMaterial({ color: PALETA.sueloAtrio, roughness: 0.9 }),
    );
    suelo.position.y = 0.1;
    suelo.receiveShadow = true;
    g.add(suelo);

    // Plataforma hexagonal turquesa.
    const plataforma = new THREE.Mesh(
      new THREE.CylinderGeometry(3.1, 3.5, 0.42, 6),
      new THREE.MeshStandardMaterial({
        color: PALETA.nucleoOscuro, roughness: 0.35, metalness: 0.55,
        emissive: PALETA.nucleo, emissiveIntensity: 0.28,
      }),
    );
    plataforma.position.y = 0.36;
    plataforma.castShadow = true;
    plataforma.receiveShadow = true;
    g.add(plataforma);
    this.plataforma = plataforma;

    const anillo = new THREE.Mesh(
      new THREE.TorusGeometry(3.2, 0.055, 8, 6),
      new THREE.MeshBasicMaterial({ color: PALETA.nucleo }),
    );
    anillo.rotation.x = -Math.PI / 2;
    anillo.position.y = 0.6;
    g.add(anillo);

    // El orbe.
    const orbe = new THREE.Mesh(
      new THREE.SphereGeometry(1.15, 28, 20),
      new THREE.MeshStandardMaterial({
        color: '#6fdcec', emissive: PALETA.nucleo, emissiveIntensity: 0.95, roughness: 0.15,
      }),
    );
    orbe.position.y = 3.5;
    g.add(orbe);
    this.orbe = orbe;

    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTexture(), color: PALETA.nucleo, transparent: true,
      opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    halo.scale.set(6.5, 6.5, 1);
    halo.position.y = 3.5;
    g.add(halo);
    this.haloNucleo = halo;

    for (const [r, inc] of [[1.9, 0.42], [2.35, -0.62]]) {
      const orbita = new THREE.Mesh(
        new THREE.TorusGeometry(r, 0.028, 8, 72),
        new THREE.MeshBasicMaterial({ color: PALETA.nucleo, transparent: true, opacity: 0.55 }),
      );
      orbita.position.y = 3.5;
      orbita.rotation.set(Math.PI / 2 + inc, 0, inc);
      g.add(orbita);
    }

    const luz = new THREE.PointLight(PALETA.nucleo, 34, 26, 2);
    luz.position.set(0, 3.8, 0);
    g.add(luz);
    this.luzNucleo = luz;

    const rotulo = plainLabel('EL NÚCLEO', {
      color: '#dff6fa', ancho: 10, sub: 'constitución · memoria · orquestador',
    });
    rotulo.position.set(0, 8.2, 0);
    g.add(rotulo);

    this.scene.add(g);
    this.nucleo = g;
  }

  // ── salas de los seis roles ──────────────────────────────────────────────
  #salas() {
    this.chain.forEach((rol, i) => {
      const info = this.roles[rol];
      const casilla = this.mapa[rol];
      const [x, z] = CASILLAS[casilla];
      const sala = this.#construirSala({
        clave: rol, nombre: info.label, color: info.color, x, z, orden: i + 1, info,
      });
      this.salas.set(rol, sala);
    });
  }

  #construirSala({ clave, nombre, color, x, z, orden, info }) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);

    const sala = {
      clave, nombre, info, color: new THREE.Color(color), grupo: g,
      centro: new THREE.Vector3(x, 0, z), estado: 'idle', energia: 0,
      parpadeo: 0, transicion: 1, papeles: [],
      cola: { new: 0, in_process: 0, completed: 0 },
    };

    // Suelo de la sala.
    const suelo = new THREE.Mesh(
      new THREE.BoxGeometry(CELDA, 0.2, CELDA),
      new THREE.MeshStandardMaterial({ color: PALETA.sueloSala, roughness: 0.9 }),
    );
    suelo.position.y = 0.1;
    suelo.receiveShadow = true;
    g.add(suelo);
    sala.suelo = suelo;

    // Alfombra del color del rol: es la señal de «esta sala está encendida».
    const alfombra = new THREE.Mesh(
      new THREE.BoxGeometry(CELDA * 0.62, 0.06, CELDA * 0.52),
      new THREE.MeshStandardMaterial({
        color, roughness: 0.95, emissive: color, emissiveIntensity: 0,
      }),
    );
    alfombra.position.set(0, 0.22, 1.2);
    alfombra.receiveShadow = true;
    g.add(alfombra);
    sala.alfombra = alfombra;

    // Dos muros: los del fondo respecto a la cámara isométrica (−X y −Z).
    const matMuro = new THREE.MeshStandardMaterial({ color: PALETA.muro, roughness: 0.95 });
    const matRemate = new THREE.MeshStandardMaterial({ color: PALETA.remate, roughness: 0.9 });

    for (const eje of ['x', 'z']) {
      const muro = new THREE.Mesh(
        eje === 'x'
          ? new THREE.BoxGeometry(0.32, MURO, CELDA)
          : new THREE.BoxGeometry(CELDA, MURO, 0.32),
        matMuro,
      );
      muro.position.set(eje === 'x' ? -CELDA / 2 : 0, MURO / 2 + 0.2, eje === 'z' ? -CELDA / 2 : 0);
      muro.castShadow = true;
      muro.receiveShadow = true;
      g.add(muro);

      const remate = new THREE.Mesh(
        eje === 'x'
          ? new THREE.BoxGeometry(0.46, 0.16, CELDA)
          : new THREE.BoxGeometry(CELDA, 0.16, 0.46),
        matRemate,
      );
      remate.position.set(eje === 'x' ? -CELDA / 2 : 0, MURO + 0.28, eje === 'z' ? -CELDA / 2 : 0);
      g.add(remate);

      // Ventana: un hueco luminoso en el muro.
      const ventana = new THREE.Mesh(
        eje === 'x'
          ? new THREE.PlaneGeometry(3.4, 1.5)
          : new THREE.PlaneGeometry(3.4, 1.5),
        new THREE.MeshStandardMaterial({
          color: '#bfe0f0', emissive: '#8ec6e4', emissiveIntensity: 0.8, roughness: 0.4,
        }),
      );
      if (eje === 'x') { ventana.position.set(-CELDA / 2 + 0.18, 1.85, 1.2); ventana.rotation.y = Math.PI / 2; }
      else { ventana.position.set(1.2, 1.85, -CELDA / 2 + 0.18); }
      g.add(ventana);
    }

    this.#escritorio(g, sala, color);
    this.#agente(g, sala, color);
    this.#bandejas(g, sala);
    this.#atrezo(g);

    const placa = roomPlaque(nombre, { color, contador: 0, ancho: 9 });
    placa.position.set(0, MURO + 3.5, 0);
    g.add(placa);
    sala.placa = placa;
    sala.placaNombre = nombre;

    const orden_ = plainLabel(`${orden}/6 · ${info.mode}`, {
      color: 'rgba(242,239,232,.35)', ancho: 3.6, font: '600 17px ui-monospace, monospace',
    });
    orden_.position.set(0, MURO + 2.55, 0);
    g.add(orden_);

    // Foco cenital de la sala.
    const foco = new THREE.PointLight(color, 0, 15, 2);
    foco.position.set(0, 5.2, 1);
    g.add(foco);
    sala.foco = foco;

    this.scene.add(g);
    return sala;
  }

  #escritorio(g, sala, color) {
    const madera = new THREE.MeshStandardMaterial({ color: PALETA.madera, roughness: 0.85 });

    const tablero = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.22, 1.9), madera);
    tablero.position.set(0, 1.15, -1.5);
    tablero.castShadow = true;
    tablero.receiveShadow = true;
    g.add(tablero);

    for (const dx of [-1.85, 1.85]) {
      const pata = new THREE.Mesh(
        new THREE.BoxGeometry(0.26, 1.05, 1.7),
        new THREE.MeshStandardMaterial({ color: PALETA.maderaOscura, roughness: 0.9 }),
      );
      pata.position.set(dx, 0.62, -1.5);
      pata.castShadow = true;
      g.add(pata);
    }

    // Monitor mirando hacia la cámara (el agente está detrás del escritorio).
    const marco = new THREE.Mesh(
      new THREE.BoxGeometry(2.0, 1.25, 0.14),
      new THREE.MeshStandardMaterial({ color: PALETA.metal, roughness: 0.5, metalness: 0.5 }),
    );
    marco.position.set(-0.5, 1.95, -1.9);
    marco.castShadow = true;
    g.add(marco);

    const pie = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 0.35, 0.34),
      new THREE.MeshStandardMaterial({ color: PALETA.metal, roughness: 0.5, metalness: 0.5 }),
    );
    pie.position.set(-0.5, 1.4, -1.9);
    g.add(pie);

    const tex = screenTexture(color, sala.centro.x * 31 + sala.centro.z * 7 + 13);
    const pantalla = new THREE.Mesh(
      new THREE.PlaneGeometry(1.82, 1.07),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.3 }),
    );
    pantalla.position.set(-0.5, 1.95, -1.815);
    g.add(pantalla);
    sala.pantalla = pantalla;

    const luzPantalla = new THREE.PointLight(color, 0, 6, 2);
    luzPantalla.position.set(-0.5, 2.0, -1.2);
    g.add(luzPantalla);
    sala.luzPantalla = luzPantalla;

    // Teclado y papeles sueltos.
    const teclado = new THREE.Mesh(
      new THREE.BoxGeometry(1.5, 0.08, 0.55),
      new THREE.MeshStandardMaterial({ color: '#3a3a42', roughness: 0.8 }),
    );
    teclado.position.set(-0.5, 1.3, -1.0);
    teclado.castShadow = true;
    g.add(teclado);
  }

  #agente(g, sala, color) {
    const a = new THREE.Group();
    a.position.set(0, 0, -3.15);
    sala.reposo = new THREE.Vector3(0, 0, -3.15);

    // Silla.
    const silla = new THREE.Mesh(
      new THREE.BoxGeometry(1.05, 0.18, 1.0),
      new THREE.MeshStandardMaterial({ color: PALETA.maderaOscura, roughness: 0.85 }),
    );
    silla.position.set(0, 0.95, -3.35);
    silla.castShadow = true;
    g.add(silla);
    const respaldo = new THREE.Mesh(
      new THREE.BoxGeometry(1.05, 1.05, 0.16),
      new THREE.MeshStandardMaterial({ color: PALETA.maderaOscura, roughness: 0.85 }),
    );
    respaldo.position.set(0, 1.5, -3.82);
    respaldo.castShadow = true;
    g.add(respaldo);

    // Figura sencilla de cajas: encaja con el estilo de la referencia mucho
    // mejor que una cápsula.
    const cuerpo = new THREE.Mesh(
      new THREE.BoxGeometry(0.86, 0.98, 0.6),
      new THREE.MeshStandardMaterial({ color, roughness: 0.7, emissive: color, emissiveIntensity: 0.1 }),
    );
    cuerpo.position.y = 1.62;
    cuerpo.castShadow = true;
    a.add(cuerpo);
    sala.cuerpo = cuerpo;

    const cabeza = new THREE.Mesh(
      new THREE.BoxGeometry(0.62, 0.6, 0.58),
      new THREE.MeshStandardMaterial({ color: PALETA.piel, roughness: 0.8 }),
    );
    cabeza.position.y = 2.42;
    cabeza.castShadow = true;
    a.add(cabeza);
    sala.cabeza = cabeza;

    const pelo = new THREE.Mesh(
      new THREE.BoxGeometry(0.68, 0.2, 0.64),
      new THREE.MeshStandardMaterial({ color: PALETA.pelo, roughness: 0.9 }),
    );
    pelo.position.y = 2.78;
    a.add(pelo);

    for (const dx of [-0.56, 0.56]) {
      const brazo = new THREE.Mesh(
        new THREE.BoxGeometry(0.22, 0.8, 0.24),
        new THREE.MeshStandardMaterial({ color, roughness: 0.7 }),
      );
      brazo.position.set(dx, 1.62, 0.05);
      brazo.castShadow = true;
      a.add(brazo);
      if (dx > 0) sala.brazo = brazo;
    }

    const etiqueta = nameTag(sala.nombre, { color });
    etiqueta.position.set(0, 3.5, 0);
    a.add(etiqueta);
    sala.etiqueta = etiqueta;

    // Anillo de selección bajo los pies.
    const anillo = new THREE.Mesh(
      new THREE.TorusGeometry(1.05, 0.05, 8, 40),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0 }),
    );
    anillo.rotation.x = -Math.PI / 2;
    anillo.position.y = 0.26;
    a.add(anillo);
    sala.anilloSel = anillo;

    g.add(a);
    sala.agente = a;
  }

  #bandejas(g, sala) {
    sala.bandejas = {};
    const colores = { new: '#e0a458', in_process: '#5ea9e6', completed: '#61c9a8' };
    ['new', 'in_process', 'completed'].forEach((nombre, i) => {
      const b = new THREE.Group();
      b.position.set(1.75, 1.28, -1.5 + (i - 1) * 0.62);

      const base = new THREE.Mesh(
        new THREE.BoxGeometry(0.86, 0.06, 0.52),
        new THREE.MeshStandardMaterial({ color: '#3d3d45', roughness: 0.7, metalness: 0.3 }),
      );
      base.castShadow = true;
      b.add(base);

      const borde = new THREE.Mesh(
        new THREE.BoxGeometry(0.86, 0.03, 0.04),
        new THREE.MeshBasicMaterial({ color: colores[nombre], transparent: true, opacity: 0.7 }),
      );
      borde.position.set(0, 0.05, -0.26);
      b.add(borde);

      g.add(b);
      sala.bandejas[nombre] = { grupo: b, color: colores[nombre], papeles: [] };
    });
  }

  #atrezo(g) {
    // Planta.
    const maceta = new THREE.Mesh(
      new THREE.CylinderGeometry(0.34, 0.28, 0.5, 8),
      new THREE.MeshStandardMaterial({ color: '#8d5a3c', roughness: 0.9 }),
    );
    maceta.position.set(-4.4, 0.45, 3.6);
    maceta.castShadow = true;
    g.add(maceta);
    const hojas = new THREE.Mesh(
      new THREE.ConeGeometry(0.62, 1.5, 7),
      new THREE.MeshStandardMaterial({ color: PALETA.planta, roughness: 0.9 }),
    );
    hojas.position.set(-4.4, 1.42, 3.6);
    hojas.castShadow = true;
    g.add(hojas);

    // Archivador contra el muro.
    const archivador = new THREE.Mesh(
      new THREE.BoxGeometry(1.1, 1.5, 0.7),
      new THREE.MeshStandardMaterial({ color: '#6b6b74', roughness: 0.7, metalness: 0.25 }),
    );
    archivador.position.set(-4.6, 0.95, -3.4);
    archivador.castShadow = true;
    g.add(archivador);

    // Lámpara colgante.
    const cable = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.03, 1.6, 6),
      new THREE.MeshBasicMaterial({ color: '#2a2018' }),
    );
    cable.position.set(3.6, 4.4, 1.6);
    g.add(cable);
    const pantalla = new THREE.Mesh(
      new THREE.ConeGeometry(0.55, 0.5, 10, 1, true),
      new THREE.MeshStandardMaterial({
        color: '#e8c98a', emissive: '#ffd79a', emissiveIntensity: 0.7,
        roughness: 0.6, side: THREE.DoubleSide,
      }),
    );
    pantalla.position.set(3.6, 3.4, 1.6);
    g.add(pantalla);
    const bombilla = new THREE.PointLight('#ffd39a', 9, 9, 2);
    bombilla.position.set(3.6, 3.1, 1.6);
    g.add(bombilla);
  }

  // ── recepción: por donde entra el PRD y donde espera el humano ───────────
  #recepcion() {
    const [x, z] = CASILLAS.BL;
    const g = new THREE.Group();
    g.position.set(x, 0, z);

    const suelo = new THREE.Mesh(
      new THREE.BoxGeometry(CELDA, 0.2, CELDA),
      new THREE.MeshStandardMaterial({ color: '#a89070', roughness: 0.9 }),
    );
    suelo.position.y = 0.1;
    suelo.receiveShadow = true;
    g.add(suelo);

    const matMuro = new THREE.MeshStandardMaterial({ color: PALETA.muro, roughness: 0.95 });
    for (const eje of ['x', 'z']) {
      const muro = new THREE.Mesh(
        eje === 'x' ? new THREE.BoxGeometry(0.32, MURO, CELDA) : new THREE.BoxGeometry(CELDA, MURO, 0.32),
        matMuro,
      );
      muro.position.set(eje === 'x' ? -CELDA / 2 : 0, MURO / 2 + 0.2, eje === 'z' ? -CELDA / 2 : 0);
      muro.castShadow = true; muro.receiveShadow = true;
      g.add(muro);
    }

    // Mostrador.
    const mostrador = new THREE.Mesh(
      new THREE.BoxGeometry(4.6, 1.25, 1.3),
      new THREE.MeshStandardMaterial({ color: PALETA.madera, roughness: 0.85 }),
    );
    mostrador.position.set(0, 0.72, -1.4);
    mostrador.castShadow = true; mostrador.receiveShadow = true;
    g.add(mostrador);

    // El humano: es quien aprueba, y el único que puede parar la cadena.
    const h = new THREE.Group();
    h.position.set(0.4, 0, 2.4);
    const cuerpo = new THREE.Mesh(
      new THREE.BoxGeometry(0.9, 1.0, 0.62),
      new THREE.MeshStandardMaterial({ color: '#f2efe8', roughness: 0.7 }),
    );
    cuerpo.position.y = 1.62; cuerpo.castShadow = true; h.add(cuerpo);
    const cabeza = new THREE.Mesh(
      new THREE.BoxGeometry(0.64, 0.62, 0.6),
      new THREE.MeshStandardMaterial({ color: PALETA.piel, roughness: 0.8 }),
    );
    cabeza.position.y = 2.43; cabeza.castShadow = true; h.add(cabeza);
    const pelo = new THREE.Mesh(
      new THREE.BoxGeometry(0.7, 0.2, 0.66),
      new THREE.MeshStandardMaterial({ color: '#4a3020', roughness: 0.9 }),
    );
    pelo.position.y = 2.79; h.add(pelo);
    const brazo = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.82, 0.24),
      new THREE.MeshStandardMaterial({ color: '#f2efe8', roughness: 0.7 }),
    );
    brazo.position.set(0.58, 1.62, 0.05); brazo.castShadow = true; h.add(brazo);
    this.brazoHumano = brazo;

    const et = nameTag('TÚ · apruebas', { color: '#e0a458' });
    et.position.set(0, 3.5, 0);
    h.add(et);

    const anillo = new THREE.Mesh(
      new THREE.TorusGeometry(1.5, 0.06, 8, 44),
      new THREE.MeshBasicMaterial({ color: '#e0a458', transparent: true, opacity: 0.12 }),
    );
    anillo.rotation.x = -Math.PI / 2;
    anillo.position.y = 0.24;
    h.add(anillo);
    this.anilloHumano = anillo;

    const luz = new THREE.PointLight('#e0a458', 0, 14, 2);
    luz.position.set(0, 3, 0);
    h.add(luz);
    this.luzHumano = luz;

    g.add(h);
    this.humano = h;

    const placa = roomPlaque('Recepción', { color: '#e0a458', ancho: 9 });
    placa.position.set(0, MURO + 3.5, 0);
    g.add(placa);

    this.scene.add(g);
    this.recepcion = g;
  }

  // ── sala de la constitución: el muro de las puertas de calidad ───────────
  #salaConstitucion() {
    const [x, z] = CASILLAS.ML;
    const g = new THREE.Group();
    g.position.set(x, 0, z);

    const suelo = new THREE.Mesh(
      new THREE.BoxGeometry(CELDA, 0.2, CELDA),
      new THREE.MeshStandardMaterial({ color: '#8f7a5c', roughness: 0.9 }),
    );
    suelo.position.y = 0.1;
    suelo.receiveShadow = true;
    g.add(suelo);

    const matMuro = new THREE.MeshStandardMaterial({ color: PALETA.muro, roughness: 0.95 });
    for (const eje of ['x', 'z']) {
      const muro = new THREE.Mesh(
        eje === 'x' ? new THREE.BoxGeometry(0.32, MURO, CELDA) : new THREE.BoxGeometry(CELDA, MURO, 0.32),
        matMuro,
      );
      muro.position.set(eje === 'x' ? -CELDA / 2 : 0, MURO / 2 + 0.2, eje === 'z' ? -CELDA / 2 : 0);
      muro.castShadow = true; muro.receiveShadow = true;
      g.add(muro);
    }

    // Mesa de reuniones.
    const mesa = new THREE.Mesh(
      new THREE.BoxGeometry(3.6, 0.2, 2.2),
      new THREE.MeshStandardMaterial({ color: PALETA.madera, roughness: 0.85 }),
    );
    mesa.position.set(0.6, 1.15, 2.2);
    mesa.castShadow = true; mesa.receiveShadow = true;
    g.add(mesa);

    // Panel de las diez puertas de calidad, colgado del muro del fondo.
    this.lamparas = new Map();
    const n = this.gateKeys.length;
    const filas = 2;
    const porFila = Math.ceil(n / filas);
    this.gateKeys.forEach((clave, i) => {
      const fila = Math.floor(i / porFila);
      const col = i % porFila;
      const px = -CELDA / 2 + 1.6 + col * 1.85;
      const py = 2.35 - fila * 0.85;

      const luz = new THREE.Mesh(
        new THREE.BoxGeometry(1.5, 0.55, 0.1),
        new THREE.MeshStandardMaterial({ color: '#33333c', roughness: 0.6, emissive: '#000000' }),
      );
      luz.position.set(px, py, -CELDA / 2 + 0.24);
      g.add(luz);

      const et = plainLabel(this.gateLabels[clave].split('·')[0].split('(')[0].trim(), {
        color: 'rgba(242,239,232,.75)', ancho: 1.75, font: '600 20px ui-sans-serif, sans-serif',
      });
      et.position.set(px, py, -CELDA / 2 + 0.36);
      g.add(et);

      this.lamparas.set(clave, { luz, estado: null, sacudida: 0 });
    });

    const placa = roomPlaque('Muro de calidad', { color: '#61c9a8', ancho: 9 });
    placa.position.set(0, MURO + 3.5, 0);
    g.add(placa);

    this.scene.add(g);
    this.salaCalidad = g;
  }

  // ── ratón: seleccionar una sala ──────────────────────────────────────────
  #raton(canvas) {
    const ray = new THREE.Raycaster();
    const punto = new THREE.Vector2();
    canvas.addEventListener('pointerdown', (e) => { this.arrastre = false; this.origen = [e.clientX, e.clientY]; });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.origen) return;
      if (Math.hypot(e.clientX - this.origen[0], e.clientY - this.origen[1]) > 5) this.arrastre = true;
    });
    canvas.addEventListener('pointerup', (e) => {
      this.origen = null;
      if (this.arrastre) return;
      punto.x = (e.clientX / innerWidth) * 2 - 1;
      punto.y = -(e.clientY / innerHeight) * 2 + 1;
      ray.setFromCamera(punto, this.camera);
      let mejor = null;
      let dist = Infinity;
      for (const sala of this.salas.values()) {
        const hits = ray.intersectObject(sala.grupo, true);
        if (hits.length && hits[0].distance < dist) { dist = hits[0].distance; mejor = sala.clave; }
      }
      this.seleccionar(mejor);
    });
  }

  seleccionar(rol) {
    this.seleccion = this.seleccion === rol ? null : rol;
    if (this.alClicar) this.alClicar(this.seleccion);
  }

  // ── eventos de la cadena ─────────────────────────────────────────────────
  aplicar(evento) {
    const sala = evento.role ? this.salas.get(evento.role) : null;

    switch (evento.type) {
      case 'role.start':
      case 'role.accept':
        if (sala) this.#estado(sala, 'active');
        break;
      case 'role.stop':
      case 'role.done':
        if (sala) this.#estado(sala, 'done');
        break;
      case 'handoff':
        this.#volar(evento);
        break;
      case 'note':
        this.#volar({ ...evento, nota: true });
        break;
      case 'tool':
      case 'file.write':
        if (sala) { sala.parpadeo = 1.2; this.#estado(sala, 'active'); }
        break;
      case 'gate':
        this.#puerta(evento.gate, evento.status);
        break;
      case 'output':
        this.#salida(evento.name);
        break;
      case 'approval.wait':
        this.esperando = evento.role || 'specifier';
        if (sala) this.#estado(sala, 'waiting');
        break;
      case 'approval.granted':
        this.esperando = null;
        if (sala) this.#estado(sala, 'active');
        break;
      case 'prd':
        this.pulsoNucleo = 1;
        break;
      case 'reset':
        this.reiniciar();
        break;
      case 'session.end':
        for (const s of this.salas.values()) this.#estado(s, 'idle');
        this.esperando = null;
        break;
      default:
        break;
    }
  }

  sincronizar(estado) {
    for (const [rol, sala] of this.salas) {
      const r = estado.roles?.[rol];
      if (!r) continue;
      this.#estado(sala, r.status);
      for (const n of ['new', 'in_process', 'completed']) this.#papeles(sala, n, r.queue[n] || 0);
    }
    for (const [clave, valor] of Object.entries(estado.gates || {})) {
      if (valor) this.#puerta(clave, valor.status);
    }
    this.esperando = estado.approval?.role || null;
    for (const s of (estado.outputs || []).slice(-8)) this.#salida(s.name, true);
  }

  reiniciar() {
    for (const sala of this.salas.values()) {
      this.#estado(sala, 'idle');
      for (const n of ['new', 'in_process', 'completed']) this.#papeles(sala, n, 0);
    }
    for (const l of this.lamparas.values()) {
      l.estado = null;
      l.luz.material.color.set('#33333c');
      l.luz.material.emissive.set('#000000');
    }
    for (const s of this.salidas) { this.salaCalidad.remove(s); s.geometry.dispose(); }
    this.salidas = [];
    for (const v of this.flights) {
      this.scene.remove(v.grupo);
      this.scene.remove(v.estela);
      v.estela.geometry.dispose();
      for (const t of v.texturas) t.dispose();
    }
    this.flights = [];
    this.esperando = null;
  }

  #estado(sala, estado) {
    if (sala.estado === estado) return;
    sala.estado = estado;
    sala.transicion = 0;
  }

  // ── el handoff cruza el edificio pasando por el núcleo ───────────────────
  #volar(evento) {
    const origen = this.salas.get(evento.from);
    const destinos = [].concat(evento.to || []).map((r) => this.salas.get(r)).filter(Boolean);
    if (!destinos.length) return;

    const desde = origen ? origen.centro.clone() : this.recepcion.position.clone();
    desde.y = 2.6;

    for (const destino of destinos) {
      const hasta = destino.centro.clone().setY(2.4);

      // Tres tramos: sale de la sala, sube al núcleo, baja al destino. Que todo
      // pase por el centro no es decorativo — es lo que hace el orquestador.
      const curva = new THREE.CatmullRomCurve3([
        desde,
        new THREE.Vector3(desde.x * 0.45, 5.0, desde.z * 0.45),
        new THREE.Vector3(0, 6.4, 0),
        new THREE.Vector3(hasta.x * 0.45, 5.0, hasta.z * 0.45),
        hasta,
      ], false, 'catmullrom', 0.4);

      const grupo = new THREE.Group();
      const tex = handoffTexture({
        task: evento.task || 'tarea',
        commit: evento.nota ? 'note' : evento.commit,
        priority: evento.priority ?? 50,
      });
      const papel = new THREE.Mesh(
        new THREE.PlaneGeometry(1.05, 1.35),
        new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide }),
      );
      grupo.add(papel);

      const aura = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowTexture(),
        color: evento.nota ? '#e0715e' : (origen?.info.color || PALETA.nucleo),
        transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      aura.scale.set(4.2, 4.2, 1);
      grupo.add(aura);

      const puntos = curva.getPoints(80);
      const geo = new THREE.BufferGeometry().setFromPoints(puntos);
      geo.setDrawRange(0, 1);
      const estela = new THREE.Line(geo, new THREE.LineBasicMaterial({
        color: origen?.info.color || PALETA.nucleo, transparent: true, opacity: 0.6,
      }));

      this.scene.add(grupo);
      this.scene.add(estela);

      this.flights.push({
        curva, grupo, papel, aura, estela, t: 0,
        duracion: evento.nota ? 1.7 : 2.4,
        destino, nota: Boolean(evento.nota), texturas: [tex], pulsado: false,
      });
    }
  }

  #papeles(sala, nombre, cantidad) {
    const bandeja = sala.bandejas[nombre];
    const objetivo = Math.min(7, Math.max(0, cantidad));
    while (bandeja.papeles.length > objetivo) {
      const p = bandeja.papeles.pop();
      bandeja.grupo.remove(p);
      p.geometry.dispose();
      p.material.dispose();
    }
    while (bandeja.papeles.length < objetivo) {
      const p = new THREE.Mesh(
        new THREE.BoxGeometry(0.72, 0.035, 0.42),
        new THREE.MeshStandardMaterial({
          color: '#f0ece0', roughness: 0.9,
          emissive: bandeja.color, emissiveIntensity: 0.15,
        }),
      );
      p.position.set((Math.random() - 0.5) * 0.05, 0.07 + bandeja.papeles.length * 0.042, (Math.random() - 0.5) * 0.04);
      p.rotation.y = (Math.random() - 0.5) * 0.1;
      p.castShadow = true;
      bandeja.grupo.add(p);
      bandeja.papeles.push(p);
    }
    sala.cola[nombre] = objetivo;
    this.#actualizarPlaca(sala);
  }

  #actualizarPlaca(sala) {
    const total = sala.cola.new + sala.cola.in_process;
    if (sala.placaContador === total) return;
    sala.placaContador = total;
    const nueva = roomPlaque(sala.placaNombre, { color: `#${sala.color.getHexString()}`, contador: total, ancho: 9 });
    nueva.position.copy(sala.placa.position);
    sala.grupo.remove(sala.placa);
    sala.placa.material.map?.dispose();
    sala.placa.material.dispose();
    sala.grupo.add(nueva);
    sala.placa = nueva;
  }

  #puerta(clave, estado) {
    const l = this.lamparas.get(clave);
    if (!l) return;
    l.estado = estado;
    const color = estado === 'pass' ? '#61c9a8' : estado === 'fail' ? '#e0715e' : '#e0a458';
    l.luz.material.color.set(color);
    l.luz.material.emissive.set(color);
    l.luz.material.emissiveIntensity = estado === 'fail' ? 2.2 : 1.2;
    if (estado === 'fail') l.sacudida = 1;
  }

  #salida(nombre, silencioso = false) {
    if (this.salidas.length >= 10) {
      const viejo = this.salidas.shift();
      this.salaCalidad.remove(viejo);
    }
    const i = this.salidas.length;
    const carpeta = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.58, 0.16),
      new THREE.MeshStandardMaterial({
        color: '#d5dd5e', roughness: 0.7,
        emissive: '#d5dd5e', emissiveIntensity: silencioso ? 0.2 : 1.4,
      }),
    );
    carpeta.position.set(-0.9 + (i % 5) * 0.62, 1.55, 2.2 - Math.floor(i / 5) * 0.7);
    carpeta.rotation.z = (Math.random() - 0.5) * 0.1;
    carpeta.castShadow = true;
    carpeta.userData.nombre = nombre;
    this.salaCalidad.add(carpeta);
    this.salidas.push(carpeta);
  }

  // ── cámara ───────────────────────────────────────────────────────────────
  setCamara(modo) {
    this.modo = modo;
    if (modo === 'iso') {
      this.camera.position.set(60, 58, 60);
      this.controls.target.set(0, 0, 0);
      this.camera.zoom = 1;
    } else if (modo === 'cenital') {
      this.camera.position.set(0.01, 90, 0.01);
      this.controls.target.set(0, 0, 0);
      this.camera.zoom = 1.05;
    }
    this.camera.updateProjectionMatrix();
  }

  enfocar(rol) {
    const sala = this.salas.get(rol);
    if (!sala) return;
    this.destinoCamara = sala.centro.clone();
    this.zoomObjetivo = 2.1;
  }

  desenfocar() {
    this.destinoCamara = new THREE.Vector3(0, 0, 0);
    this.zoomObjetivo = 1;
  }

  // ── bucle ────────────────────────────────────────────────────────────────
  #frame() {
    const ahora = performance.now();
    const dt = Math.min(0.05, (ahora - this.reloj.anterior) / 1000);
    this.reloj.anterior = ahora;
    this.reloj.total += dt;
    const t = this.reloj.total;

    this.#animarNucleo(dt, t);
    this.#animarSalas(dt, t);
    this.#animarVuelos(dt);
    this.#animarPuertas(dt, t);
    this.#animarHumano(dt, t);
    this.#animarCamara(dt);

    for (const s of this.salidas) {
      s.material.emissiveIntensity = lerp(s.material.emissiveIntensity, 0.25, dt * 1.6);
    }

    this.controls.update();
    this.composer.render();
  }

  #animarNucleo(dt, t) {
    this.pulsoNucleo = Math.max(0, this.pulsoNucleo - dt * 1.15);
    const p = this.pulsoNucleo;
    const base = 1 + Math.sin(t * 1.6) * 0.05;
    this.orbe.scale.setScalar(base + p * 0.45);
    this.orbe.material.emissiveIntensity = 0.9 + p * 2.8;
    this.orbe.position.y = 3.5 + Math.sin(t * 1.1) * 0.12;
    this.haloNucleo.position.y = this.orbe.position.y;
    this.haloNucleo.scale.setScalar(6.5 + p * 4 + Math.sin(t * 1.6) * 0.3);
    this.haloNucleo.material.opacity = 0.4 + p * 0.35;
    this.luzNucleo.intensity = 30 + p * 62 + Math.sin(t * 2.2) * 3;
    this.plataforma.material.emissiveIntensity = 0.25 + p * 0.9;
    this.nucleo.rotation.y = t * 0.06;
  }

  #animarSalas(dt, t) {
    for (const sala of this.salas.values()) {
      sala.transicion = Math.min(1, sala.transicion + dt * 3);
      sala.parpadeo = Math.max(0, sala.parpadeo - dt * 2);

      const activo = sala.estado === 'active';
      const esperando = sala.estado === 'waiting';
      const hecho = sala.estado === 'done';
      // «Verde trabaja, gris libre»: la energía manda sobre todo lo demás.
      const objetivo = activo || esperando ? 1 : hecho ? 0.35 : 0;
      sala.energia = lerp(sala.energia, objetivo, dt * 3.4);
      const e = sala.energia;

      // El agente se levanta y se balancea al trabajar.
      const alto = activo ? 0.22 + Math.sin(t * 2.7 + sala.centro.x) * 0.05 : 0;
      sala.agente.position.y = lerp(sala.agente.position.y, alto, dt * 5);
      sala.cuerpo.rotation.z = Math.sin(t * 1.9 + sala.centro.z) * 0.035 * e;
      sala.cabeza.position.y = 2.42 + (activo ? Math.sin(t * 7) * 0.02 : 0);

      // Brazo en alto si espera aprobación humana.
      sala.brazo.rotation.z = lerp(sala.brazo.rotation.z, esperando ? -2.3 : 0, dt * 6);

      // Gris cuando libre, color cuando trabaja.
      sala.cuerpo.material.color.lerpColors(new THREE.Color('#6b6b72'), sala.color, Math.max(e, 0.12));
      sala.cuerpo.material.emissiveIntensity = 0.06 + e * 0.4;

      sala.pantalla.material.opacity = 0.16 + e * 0.8;
      if (activo && Math.random() < dt * 3.2) sala.pantalla.material.opacity = 0.6 + Math.random() * 0.4;
      sala.luzPantalla.intensity = e * 5 + sala.parpadeo * 5;

      // La alfombra pierde el color cuando la sala está libre.
      sala.alfombra.material.color.lerpColors(new THREE.Color('#8a7f72'), sala.color, 0.2 + e * 0.8);
      sala.alfombra.material.emissiveIntensity = e * 0.5 + (esperando ? Math.abs(Math.sin(t * 3.4)) * 0.4 : 0);
      sala.foco.intensity = e * 22;
      sala.foco.color.set(esperando ? '#e0a458' : `#${sala.color.getHexString()}`);

      sala.etiqueta.material.opacity = 0.42 + e * 0.58;
      sala.placa.material.opacity = 0.55 + e * 0.45;

      const sel = this.seleccion === sala.clave;
      sala.anilloSel.material.opacity = lerp(sala.anilloSel.material.opacity, sel ? 0.85 : 0, dt * 6);
      sala.anilloSel.scale.setScalar(sel ? 1 + Math.sin(t * 4) * 0.06 : 1);
    }
  }

  #animarVuelos(dt) {
    for (let i = this.flights.length - 1; i >= 0; i--) {
      const v = this.flights[i];
      v.t += dt / v.duracion;
      const t = clamp01(v.t);
      const s = suave(t);

      v.curva.getPoint(s, v.grupo.position);
      v.papel.rotation.y += dt * 3.2;
      v.papel.rotation.z = Math.sin(v.t * 5.5) * 0.2;
      v.aura.material.opacity = 0.6 * Math.sin(Math.PI * t);
      v.estela.geometry.setDrawRange(0, Math.max(2, Math.floor(s * 80)));
      v.estela.material.opacity = 0.6 * (1 - t * 0.7);

      // Al pasar por el núcleo, el cerebro registra el traspaso.
      if (!v.pulsado && s >= 0.5) { v.pulsado = true; this.pulsoNucleo = 1; }

      if (t >= 1) {
        this.#papeles(v.destino, 'new', (v.destino.cola.new || 0) + 1);
        v.destino.parpadeo = 1.5;
        this.scene.remove(v.grupo);
        this.scene.remove(v.estela);
        v.estela.geometry.dispose();
        v.papel.geometry.dispose();
        for (const tex of v.texturas) tex.dispose();
        this.flights.splice(i, 1);
      }
    }
  }

  #animarPuertas(dt, t) {
    for (const l of this.lamparas.values()) {
      if (l.sacudida > 0) {
        l.sacudida = Math.max(0, l.sacudida - dt * 2);
        l.luz.material.emissiveIntensity = 1.4 + Math.abs(Math.sin(t * 14)) * 1.6 * l.sacudida;
      } else if (l.estado === 'pass') {
        l.luz.material.emissiveIntensity = 1.0 + Math.sin(t * 1.5) * 0.2;
      }
    }
  }

  #animarHumano(dt, t) {
    const activo = Boolean(this.esperando);
    this.brazoHumano.rotation.z = lerp(this.brazoHumano.rotation.z, activo ? -2.3 : 0, dt * 5);
    this.luzHumano.intensity = lerp(this.luzHumano.intensity, activo ? 22 : 0, dt * 3);
    this.anilloHumano.material.opacity = 0.1 + (activo ? 0.4 + Math.sin(t * 3.4) * 0.25 : 0);
    this.anilloHumano.scale.setScalar(activo ? 1 + Math.sin(t * 3.4) * 0.08 : 1);
  }

  #animarCamara(dt) {
    if (this.destinoCamara) {
      this.controls.target.lerp(this.destinoCamara, dt * 2.2);
      if (this.zoomObjetivo) {
        this.camera.zoom = lerp(this.camera.zoom, this.zoomObjetivo, dt * 2.2);
        this.camera.updateProjectionMatrix();
      }
    }
  }

  #resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const aspecto = w / h;
    const d = this.zoomIso;
    this.camera.left = -d * aspecto;
    this.camera.right = d * aspecto;
    this.camera.top = d;
    this.camera.bottom = -d;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.bloom.setSize(w, h);
  }

  dispose() {
    this.renderer.setAnimationLoop(null);
    window.removeEventListener('resize', this.onResize);
    this.controls.dispose();
    this.renderer.dispose();
  }
}
