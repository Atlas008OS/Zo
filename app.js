// Pegamento: conecta el flujo de eventos del servidor con el edificio y el HUD.
// El reductor de estado es el mismo módulo que usa el servidor.

import { Office } from './office.js';
import { Hud } from './hud.js';
import { ROLES, CHAIN, GATES } from '/src/roles.mjs';
import { createState, apply } from '/src/state.mjs';

const config = { roles: ROLES, chain: CHAIN, gates: GATES };
const office = new Office(document.getElementById('escena'), config);

const seleccionar = (rol) => {
  const nuevo = hud.seleccion === rol ? null : rol;
  hud.seleccionar(nuevo);
  office.seleccion = nuevo;
  if (nuevo) office.enfocar(nuevo); else office.desenfocar();
  pedirRepintado();
};

const hud = new Hud(config, { alSeleccionar: seleccionar });

// Clic sobre una sala del edificio: la escena avisa, el HUD responde.
office.alClicar = (rol) => {
  hud.seleccionar(rol);
  if (rol) office.enfocar(rol); else office.desenfocar();
  pedirRepintado();
};

let state = createState();
let repintar = false;
function pedirRepintado() {
  if (repintar) return;
  repintar = true;
  requestAnimationFrame(() => { repintar = false; hud.render(state); });
}

// ── flujo de eventos ───────────────────────────────────────────────────────
let fuente = null;
let espera = 0;

function conectar() {
  fuente = new EventSource('/stream');

  fuente.onopen = () => { espera = 0; hud.conexion(true); };

  fuente.onerror = () => {
    hud.conexion(false);
    fuente.close();
    espera = Math.min(8000, 800 * 2 ** Math.min(4, (espera / 800) + 1));
    setTimeout(conectar, espera);
  };

  fuente.onmessage = (msg) => {
    let dato;
    try { dato = JSON.parse(msg.data); } catch { return; }

    if (dato.type === 'snapshot') {
      state = dato.state;
      office.reiniciar();
      office.sincronizar(state);
      hud.limpiarLog();
      for (const linea of state.log.slice(-40)) hud.log(linea);
      if (dato.engine) pintarMotor(dato.engine);
      pedirRepintado();
      return;
    }

    if (dato.type === 'engine') { pintarMotor(dato.engine); return; }
    if (dato.type === 'run.start') { pintarMotor({ ...motor, ejecutando: true }); }
    if (dato.type === 'run.end' || dato.type === 'run.error') { pintarMotor({ ...motor, ejecutando: false }); }

    apply(state, dato);
    office.aplicar(dato);
    hud.log(dato);
    if (dato.type === 'handoff') {
      for (const destino of [].concat(dato.to || [])) hud.animarFlecha(dato.from, destino);
    }
    if (dato.type === 'reset') { hud.limpiarLog(); office.reiniciar(); }
    pedirRepintado();
  };
}

conectar();
hud.render(state);

// ── el encargo ─────────────────────────────────────────────────────────────
const $ = (id) => document.getElementById(id);
const post = (ruta, cuerpo) => fetch(ruta, {
  method: 'POST',
  headers: cuerpo ? { 'content-type': 'application/json' } : undefined,
  body: cuerpo ? JSON.stringify(cuerpo) : undefined,
}).then((r) => r.json().catch(() => ({}))).catch(() => ({}));

let motor = { claude: false, ejecutando: false, taller: '' };

function pintarMotor(nuevo) {
  motor = { ...motor, ...nuevo };
  const estado = $('encargo-estado');
  const enviar = $('btn-trabajar');
  const detener = $('btn-detener');
  const carpeta = String(motor.taller || '').split(/[\\/]/).filter(Boolean).pop() || 'taller';

  if (!motor.claude) {
    estado.textContent = 'Claude Code no está disponible en este equipo';
    estado.className = 'encargo-estado error';
    enviar.disabled = true;
    detener.hidden = true;
    return;
  }
  if (motor.ejecutando) {
    estado.textContent = `el equipo está trabajando en ${carpeta}/`;
    estado.className = 'encargo-estado trabajando';
    enviar.disabled = true;
    detener.hidden = false;
  } else {
    estado.textContent = `equipo listo · ${carpeta}/ · permisos ${motor.permiso || '—'}`;
    estado.className = 'encargo-estado listo';
    enviar.disabled = false;
    detener.hidden = true;
  }
}

fetch('/engine').then((r) => r.json()).then(pintarMotor).catch(() => {});

const caja = $('encargo-texto');
const enviarEncargo = async () => {
  const texto = caja.value.trim();
  if (!texto || motor.ejecutando || !motor.claude) return;
  pintarMotor({ ejecutando: true });
  const r = await post('/prompt', { text: texto });
  if (r.ok) caja.value = '';
  else {
    pintarMotor({ ejecutando: false });
    $('encargo-estado').textContent = r.error || 'no se pudo lanzar el encargo';
    $('encargo-estado').className = 'encargo-estado error';
  }
};

$('encargo').addEventListener('submit', (e) => { e.preventDefault(); enviarEncargo(); });
$('btn-detener').addEventListener('click', () => post('/run/stop'));
caja.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); enviarEncargo(); }
});
caja.addEventListener('input', () => {
  caja.style.height = 'auto';
  caja.style.height = `${Math.min(150, caja.scrollHeight)}px`;
});

$('btn-reset').addEventListener('click', () => post('/reset?taller=1'));
$('btn-limpiar').addEventListener('click', () => hud.limpiarLog());
$('ficha-cerrar').addEventListener('click', () => seleccionar(hud.seleccion));

const MODOS = [['iso', '⬔ Isométrica'], ['cenital', '▤ Cenital']];
$('btn-camara').addEventListener('click', (e) => {
  const i = MODOS.findIndex(([m]) => m === e.currentTarget.dataset.modo);
  const [modo, etiqueta] = MODOS[(i + 1) % MODOS.length];
  e.currentTarget.dataset.modo = modo;
  e.currentTarget.textContent = etiqueta;
  office.setCamara(modo);
});

$('btn-hud').addEventListener('click', () => document.body.classList.toggle('hud-oculto'));

const ayuda = $('ayuda');
$('btn-ayuda').addEventListener('click', () => { ayuda.hidden = false; });
$('btn-cerrar-ayuda').addEventListener('click', () => { ayuda.hidden = true; });
ayuda.addEventListener('click', (e) => { if (e.target === ayuda) ayuda.hidden = true; });

// La barra lateral navega llevando el foco al sitio de la escena que toca.
for (const enlace of document.querySelectorAll('#lateral nav a')) {
  enlace.addEventListener('click', () => {
    for (const otro of document.querySelectorAll('#lateral nav a')) otro.classList.remove('on');
    enlace.classList.add('on');
    const vista = enlace.dataset.vista;
    if (vista === 'oficina') { office.setCamara('iso'); office.desenfocar(); }
    if (vista === 'calidad') { office.destinoCamara = office.salaCalidad.position.clone(); office.zoomObjetivo = 2; }
    if (vista === 'salidas') { office.destinoCamara = office.salaCalidad.position.clone(); office.zoomObjetivo = 2.4; }
    if (vista === 'cadena') { office.setCamara('cenital'); office.desenfocar(); }
    if (vista === 'agentes') { office.setCamara('iso'); office.desenfocar(); }
  });
}

addEventListener('keydown', (e) => {
  if (e.target.matches('input, textarea')) return;
  const k = e.key.toLowerCase();
  if (k === 'r') post('/reset?taller=1');
  if (k === 'c') $('btn-camara').click();
  if (k === 'h') document.body.classList.toggle('hud-oculto');
  if (k === '?') ayuda.hidden = !ayuda.hidden;
  if (k === 'escape') {
    ayuda.hidden = true;
    if (hud.seleccion) seleccionar(hud.seleccion);
  }
});
