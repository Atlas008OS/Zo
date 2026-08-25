// El panel de información, con la estructura de la referencia: cadena arriba,
// ficha del agente a la derecha, actividad en vivo abajo a la izquierda y
// registro abajo a la derecha.

const $ = (id) => document.getElementById(id);
const HITOS = new Set(['handoff', 'prd', 'approval.wait', 'approval.granted', 'role.start', 'role.accept', 'note', 'session.end']);
const hora = (ms) => new Date(ms || Date.now()).toLocaleTimeString('es', { hour12: false });
const escapar = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const trocear = (texto) => String(texto).split(/,\s*(?![^(]*\))/).map((s) => s.trim()).filter(Boolean);

export class Hud {
  constructor({ roles, chain, gates }, { alSeleccionar } = {}) {
    this.roles = roles;
    this.chain = chain;
    this.gates = gates;
    this.alSeleccionar = alSeleccionar;
    this.eslabones = new Map();
    this.seleccion = null;
    this.#cadena();
  }

  #cadena() {
    const nav = $('cadena');
    nav.innerHTML = '';
    this.chain.forEach((rol, i) => {
      if (i > 0) {
        const f = document.createElement('span');
        f.className = 'flecha';
        f.textContent = '→';
        f.dataset.entre = `${this.chain[i - 1]}|${rol}`;
        nav.append(f);
      }
      const el = document.createElement('div');
      el.className = 'eslabon';
      el.dataset.rol = rol;
      el.dataset.estado = 'idle';
      el.style.setProperty('--c', this.roles[rol].color);
      el.innerHTML = `<b>${this.roles[rol].label}</b><small>${this.roles[rol].mode}</small><span class="cola" hidden>0</span>`;
      el.addEventListener('click', () => this.alSeleccionar?.(rol));
      nav.append(el);
      this.eslabones.set(rol, el);
    });
  }

  render(state) {
    const viva = state.session.live;
    $('titulo').textContent = state.task.name ? state.task.name : 'La Oficina';
    $('subtitulo').textContent = state.task.name
      ? `${viva ? 'en curso' : 'sesión cerrada'} · ${state.current || 'sin rol activo'}`
      : (viva ? 'sesión viva · esperando una tarea' : 'seis roles, un solo núcleo · esperando trabajo');

    const activos = this.chain.filter((r) => state.roles[r]?.status === 'active' || state.roles[r]?.status === 'waiting').length;
    $('p-activos').textContent = activos;
    $('p-handoffs').textContent = state.stats.handoffs;
    $('p-archivos').textContent = state.stats.files;

    const total = Object.keys(this.gates).length;
    const pasadas = Object.values(state.gates).filter((g) => g?.status === 'pass').length;
    const pct = Math.round((pasadas / total) * 100);
    $('p-progreso').textContent = `${pct}%`;
    $('p-barra').style.width = `${pct}%`;

    for (const rol of this.chain) {
      const r = state.roles[rol] || {};
      const el = this.eslabones.get(rol);
      el.dataset.estado = r.status || 'idle';
      el.classList.toggle('sel', this.seleccion === rol);
      const pend = r.queue?.new || 0;
      const cola = el.querySelector('.cola');
      cola.hidden = pend === 0;
      cola.textContent = pend;
    }

    this.#tiempoReal(state);
    this.#ficha(state);

    const parada = $('parada');
    if (state.approval) {
      parada.hidden = false;
      $('parada-texto').textContent = state.approval.message;
    } else {
      parada.hidden = true;
    }
  }

  #tiempoReal(state) {
    const fallos = Object.values(state.gates).filter((g) => g?.status === 'fail').length;
    const enCola = this.chain.reduce((a, r) => a + (state.roles[r]?.queue?.new || 0), 0);
    const filas = [
      ['Agentes activos', this.chain.filter((r) => state.roles[r]?.status === 'active').length, false],
      ['Handoffs en cola', enCola, enCola > 0],
      ['Puertas en rojo', fallos, fallos > 0],
      ['Salidas', state.outputs.length, false],
      ['Eventos', state.stats.events, false],
    ];
    $('tr-lista').innerHTML = filas
      .map(([k, v, dest]) => `<li class="${dest ? 'destacada' : ''}"><span>${k}</span><b>${v}</b></li>`)
      .join('');
  }

  #ficha(state) {
    const panel = $('ficha');
    const rol = this.seleccion
      || state.current
      || this.chain.find((r) => state.roles[r]?.status === 'waiting');
    if (!rol || !this.roles[rol]) { panel.hidden = true; return; }

    const info = this.roles[rol];
    const r = state.roles[rol] || {};
    panel.hidden = false;
    panel.style.setProperty('--c', info.color);
    $('ficha-sala').textContent = `SALA · ${info.mode.toUpperCase()}`;
    $('ficha-nombre').textContent = info.label;
    $('ficha-sub').textContent = info.es;
    $('ficha-posee').innerHTML = trocear(info.owns).map((s) => `<li>${escapar(s)}</li>`).join('');
    $('ficha-noposee').innerHTML = trocear(info.forbids).map((s) => `<li>${escapar(s)}</li>`).join('');
    $('ficha-gate').textContent = info.gate || 'nada que aprobar — reenvía siempre';

    const q = r.queue || { new: 0, in_process: 0, completed: 0 };
    $('c-new').textContent = q.new;
    $('c-proc').textContent = q.in_process;
    $('c-done').textContent = q.completed;

    $('ficha-actividad').innerHTML = (r.activity || []).slice(-5).reverse()
      .map((a) => `<li>${escapar(a.tool)}${a.target ? ` · ${escapar(a.target)}` : ''}</li>`)
      .join('') || '<li>sin movimientos todavía</li>';
  }

  seleccionar(rol) {
    this.seleccion = rol;
  }

  log(evento) {
    const ol = $('log');
    const li = document.createElement('li');
    li.className = HITOS.has(evento.type) ? `hito ${evento.level || ''}` : (evento.level || '');
    const color = evento.role && this.roles[evento.role] ? this.roles[evento.role].color : '#7a746c';
    li.innerHTML = `<time>${hora(evento.at)}</time>`
      + (evento.role ? `<span class="rol" style="color:${color}">${evento.role}</span>` : '')
      + `<span>${escapar(evento.text || evento.type)}</span>`;
    ol.append(li);
    while (ol.children.length > 140) ol.firstChild.remove();
    ol.scrollTop = ol.scrollHeight;
  }

  animarFlecha(from, to) {
    const f = document.querySelector(`.flecha[data-entre="${from}|${to}"]`);
    if (!f) return;
    f.classList.remove('activa');
    void f.offsetWidth;
    f.classList.add('activa');
    setTimeout(() => f.classList.remove('activa'), 800);
  }

  conexion(viva) {
    $('conexion').classList.toggle('viva', viva);
    $('conexion-texto').textContent = viva ? 'en directo' : 'sin conexión';
  }

  limpiarLog() { $('log').innerHTML = ''; }
}
