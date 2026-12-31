import { useCallback, useEffect, useMemo, useRef, useState } from "react";

const CLASES_SORTEO = new Set(["excelente", "pagador"]);
const DURACION_SORTEO_MS = 5000;
const COLORES_PAPELITOS = [
  "#10b981", // esmeralda
  "#fbbf24", // dorado
  "#ec4899", // fucsia
  "#38bdf8", // celeste
  "#a855f7", // violeta
  "#f97316", // naranja
];

const esBloqueado = (cliente) =>
  String(cliente?.estado || "").toLowerCase().trim() === "bloqueado";

const normalizarClase = (valor) =>
  String(valor || "").toLowerCase().trim();

function indiceSeguroAleatorio(max) {
  if (max <= 0) return -1;
  if (typeof window !== "undefined" && window.crypto?.getRandomValues) {
    const limite = Math.floor(0xffffffff / max) * max;
    const buf = new Uint32Array(1);
    let valor = 0;
    do {
      window.crypto.getRandomValues(buf);
      valor = buf[0];
    } while (valor >= limite);
    return valor % max;
  }
  return Math.floor(Math.random() * max);
}

function enmascararDni(dni) {
  const digitos = String(dni || "").replace(/\D/g, "");
  if (!digitos) return "";
  const ultimos3 = digitos.slice(-3).padStart(3, "0");
  return `**.***.${ultimos3}`;
}

function extraerTelefonoCrudo(cliente) {
  if (!cliente || typeof cliente !== "object") return "";
  const candidatos = [
    cliente.telefono,
    cliente.celular,
    cliente.whatsapp,
    cliente.tel,
    cliente.telefonoMovil,
    cliente.telefono_movil,
    cliente.telefono1,
    cliente.telContacto,
    cliente.numero,
    cliente.phone,
    cliente.contacto?.telefono,
    cliente.contacto?.celular,
    cliente.contacto?.whatsapp,
    cliente.datosContacto?.telefono,
  ];
  const encontrado = candidatos.find(
    (v) => v !== undefined && v !== null && String(v).trim() !== ""
  );
  return encontrado ? String(encontrado).trim() : "";
}

function normalizarTelefonoWhatsApp(valor) {
  let digitos = String(valor || "").replace(/\D/g, "");
  if (!digitos) return "";

  if (digitos.startsWith("549") && digitos.length >= 12) return digitos;
  if (digitos.startsWith("54")) {
    digitos = digitos.slice(2);
  }
  if (digitos.startsWith("0")) digitos = digitos.slice(1);
  if (digitos.startsWith("15")) digitos = digitos.slice(2);

  // Si viene con característica + 15 en el medio (ej. 11 15 1234 5678)
  if (digitos.length === 12 && digitos.slice(2, 4) === "15") {
    digitos = digitos.slice(0, 2) + digitos.slice(4);
  }

  return digitos.length >= 8 ? `549${digitos}` : "";
}

export default function SorteoClientes({ clientes = [], onClose }) {
  const [cantidadGanadores, setCantidadGanadores] = useState(1);
  const [excluirConDeuda, setExcluirConDeuda] = useState(false);
  const [filtroClase, setFiltroClase] = useState("todos"); // todos | excelente | pagador
  const [ocultarContadores, setOcultarContadores] = useState(false);
  const [ganadores, setGanadores] = useState([]);
  const [historial, setHistorial] = useState([]);
  const [sorteando, setSorteando] = useState(false);
  const [telonActivo, setTelonActivo] = useState(false);
  const [nombreEnVivo, setNombreEnVivo] = useState("");
  const [segundosRestantes, setSegundosRestantes] = useState(0);
  const [turnoActual, setTurnoActual] = useState(0);
  const [totalTurnos, setTotalTurnos] = useState(0);
  const [lluviaActiva, setLluviaActiva] = useState(false);
  const [copiado, setCopiado] = useState(false);

  const [mostrarWhatsAppPanel, setMostrarWhatsAppPanel] = useState(false);
  const [mensajeParticipantes, setMensajeParticipantes] = useState(
    "¡Hola {nombre}! \u{1F973} Queríamos agradecerte por estar siempre al día con nosotros. Ese compromiso te abrió un lugar en el *sorteo exclusivo de Grupo Ferreira Hogar*.\n\n\u{1F3C6} *Estos son los premios:*\n\u{1F947} *1er premio:* Juego de 6 sillas Giula + mesa\n\u{1F948} *2do premio:* Juego de living 3 cuerpos\n\u{1F949} *3er premio:* Set de tereré\n\n¡Ojalá salga tu nombre! \u{1F389}"
  );
  const [enviadosWhatsApp, setEnviadosWhatsApp] = useState(() => new Set());
  const [indiceEnvioCola, setIndiceEnvioCola] = useState(0);
  const [telefonosCopiados, setTelefonosCopiados] = useState(false);

  const timerRef = useRef(null);
  const telonTimerRef = useRef(null);
  const cicloNombresRef = useRef(null);
  const intervaloRef = useRef(null);
  const lluviaTimerRef = useRef(null);
  const sorteandoRef = useRef(false);
  const pendientesRef = useRef([]);
  const acumuladosRef = useRef([]);

  const papelitos = useMemo(
    () =>
      Array.from({ length: 46 }, (_, i) => ({
        id: i,
        left: `${(i * 19.7) % 100}%`,
        delay: `${(i % 9) * 0.22}s`,
        duration: `${2.2 + (i % 6) * 0.35}s`,
        color: COLORES_PAPELITOS[i % COLORES_PAPELITOS.length],
        size: 7 + (i % 6),
        rotate: (i * 47) % 360,
      })),
    []
  );

  useEffect(() => {
    sorteandoRef.current = sorteando;
  }, [sorteando]);

  const baseHabilitada = useMemo(() => {
    const vistos = new Set();
    const lista = [];

    for (const c of clientes) {
      if (!c?.id || vistos.has(c.id)) continue;
      if (esBloqueado(c)) continue;

      const clase = normalizarClase(c.clasificacion);
      if (!CLASES_SORTEO.has(clase)) continue;

      if (excluirConDeuda && Number(c.deudaTotal || 0) > 0) continue;

      vistos.add(c.id);
      lista.push({ ...c, clasificacion: clase });
    }

    return lista;
  }, [clientes, excluirConDeuda]);

  const conteoClases = useMemo(() => {
    let excelentes = 0;
    let pagadores = 0;
    for (const c of baseHabilitada) {
      if (c.clasificacion === "excelente") excelentes += 1;
      if (c.clasificacion === "pagador") pagadores += 1;
    }
    return { excelentes, pagadores, total: baseHabilitada.length };
  }, [baseHabilitada]);

  const participantes = useMemo(() => {
    if (filtroClase === "todos") return baseHabilitada;
    return baseHabilitada.filter((c) => c.clasificacion === filtroClase);
  }, [baseHabilitada, filtroClase]);

  const { participantesConTelefono, participantesSinTelefono } = useMemo(() => {
    const conTel = [];
    const sinTel = [];

    for (const c of participantes) {
      const telCrudo = extraerTelefonoCrudo(c);
      const telWa = normalizarTelefonoWhatsApp(telCrudo);
      if (telWa) {
        conTel.push({ ...c, telCrudo, telWa });
      } else {
        sinTel.push(c);
      }
    }

    return { participantesConTelefono: conTel, participantesSinTelefono: sinTel };
  }, [participantes]);

  const limpiarTimers = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    if (telonTimerRef.current) clearTimeout(telonTimerRef.current);
    if (cicloNombresRef.current) clearInterval(cicloNombresRef.current);
    if (intervaloRef.current) clearInterval(intervaloRef.current);
    timerRef.current = null;
    telonTimerRef.current = null;
    cicloNombresRef.current = null;
    intervaloRef.current = null;
  };

  const dispararLluvia = useCallback((duracionMs = 3600) => {
    if (lluviaTimerRef.current) clearTimeout(lluviaTimerRef.current);
    setLluviaActiva(true);
    lluviaTimerRef.current = setTimeout(() => {
      setLluviaActiva(false);
    }, duracionMs);
  }, []);

  const completarTandaRestante = useCallback(() => {
    const finales = [...acumuladosRef.current, ...pendientesRef.current];
    limpiarTimers();
    pendientesRef.current = [];
    acumuladosRef.current = [];

    setGanadores(finales);
    if (finales.length > 0) {
      setNombreEnVivo(finales[finales.length - 1]?.nombre || "Ganador");
      setHistorial((prev) => [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          fecha: new Date().toLocaleTimeString("es-AR", {
            hour: "2-digit",
            minute: "2-digit",
          }),
          ganadores: finales,
        },
        ...prev.slice(0, 4),
      ]);
      dispararLluvia(4200);
    }

    setTelonActivo(false);
    setTurnoActual(0);
    setTotalTurnos(0);
    setSegundosRestantes(0);
    setSorteando(false);
  }, [dispararLluvia]);

  const ejecutarTurno = useCallback(
    (turno, total) => {
      const [ganadorTurno, ...resto] = pendientesRef.current;
      if (!ganadorTurno) {
        completarTandaRestante();
        return;
      }

      pendientesRef.current = resto;
      const finEn = Date.now() + DURACION_SORTEO_MS;

      setTurnoActual(turno);
      setTotalTurnos(total);
      setTelonActivo(false);
      setSegundosRestantes(Math.ceil(DURACION_SORTEO_MS / 1000));
      dispararLluvia(DURACION_SORTEO_MS + 1800);

      cicloNombresRef.current = setInterval(() => {
        const idx = indiceSeguroAleatorio(participantes.length);
        const candidato = participantes[idx];
        setNombreEnVivo(candidato?.nombre || "Seleccionando...");
      }, 85);

      telonTimerRef.current = setTimeout(() => {
        setTelonActivo(true);
      }, Math.max(DURACION_SORTEO_MS - 1800, 1000));

      intervaloRef.current = setInterval(() => {
        const rest = Math.max(0, Math.ceil((finEn - Date.now()) / 1000));
        setSegundosRestantes(rest);
      }, 200);

      timerRef.current = setTimeout(() => {
        limpiarTimers();
        const actualizados = [...acumuladosRef.current, ganadorTurno];
        acumuladosRef.current = actualizados;
        setGanadores(actualizados);
        setNombreEnVivo(ganadorTurno.nombre || "Ganador");
        setTelonActivo(false);

        if (pendientesRef.current.length > 0) {
          ejecutarTurno(turno + 1, total);
        } else {
          completarTandaRestante();
        }
      }, DURACION_SORTEO_MS);
    },
    [participantes, completarTandaRestante, dispararLluvia]
  );

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === "Escape" && !sorteandoRef.current) {
        onClose?.();
      }
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      limpiarTimers();
      if (lluviaTimerRef.current) clearTimeout(lluviaTimerRef.current);
    };
  }, [onClose]);

  const sortear = () => {
    if (sorteando || participantes.length === 0) return;
    limpiarTimers();

    const pool = [...participantes];
    const total = Math.min(
      Math.max(Number(cantidadGanadores) || 1, 1),
      pool.length
    );
    const elegidos = [];

    for (let i = 0; i < total; i += 1) {
      const idx = indiceSeguroAleatorio(pool.length);
      if (idx === -1) break;
      const [ganador] = pool.splice(idx, 1);
      elegidos.push(ganador);
    }

    pendientesRef.current = elegidos;
    acumuladosRef.current = [];
    setGanadores([]);
    setCopiado(false);
    setSorteando(true);

    ejecutarTurno(1, elegidos.length);
  };

  const copiarMensajeWhatsApp = async () => {
    if (!ganadores.length) return;
    const lineas = ganadores.map((g, i) => {
      const dniMasc = g.dni ? ` · DNI ${enmascararDni(g.dni)}` : "";
      return `${i + 1}. *${g.nombre || "Cliente"}* (${String(g.clasificacion || "").toUpperCase()}${dniMasc})`;
    });
    const texto = [
      "\u{1F389} *¡Sorteo Buenos Clientes — Grupo Ferreira Hogar!* \u{1F389}",
      "",
      ...lineas,
      "",
      "¡Gracias por confiar y pagar siempre al día!",
    ].join("\n");

    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2200);
    } catch {
      setCopiado(false);
    }
  };

  const abrirWhatsAppCliente = (cliente) => {
    const primerNombre = (cliente.nombre || "cliente").split(" ")[0];
    const texto = mensajeParticipantes.replace(/\{nombre\}/gi, primerNombre);
    const url = `https://api.whatsapp.com/send?phone=${cliente.telWa}&text=${encodeURIComponent(texto)}`;
    window.open(url, "_blank", "noopener,noreferrer");

    setEnviadosWhatsApp((prev) => {
      const nuevo = new Set(prev);
      nuevo.add(cliente.id);
      return nuevo;
    });
  };

  const enviarSiguienteInvitacion = () => {
    if (!participantesConTelefono.length) return;
    const idx = Math.min(indiceEnvioCola, participantesConTelefono.length - 1);
    const cliente = participantesConTelefono[idx];
    abrirWhatsAppCliente(cliente);
    setMostrarWhatsAppPanel(true);
    setIndiceEnvioCola((prev) =>
      prev + 1 < participantesConTelefono.length ? prev + 1 : 0
    );
  };

  const copiarTelefonosParticipantes = async () => {
    const lista = participantesConTelefono.map((c) => `+${c.telWa}`).join("\n");
    if (!lista) return;
    try {
      await navigator.clipboard.writeText(lista);
      setTelefonosCopiados(true);
      setTimeout(() => setTelefonosCopiados(false), 2000);
    } catch {
      setTelefonosCopiados(false);
    }
  };

  const exportarCsvParticipantes = () => {
    if (!participantesConTelefono.length) return;
    const escapar = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const filas = [
      ["id", "nombre", "clasificacion", "telefono_whatsapp"].map(escapar).join(","),
      ...participantesConTelefono.map((c) =>
        [c.id, c.nombre || "Sin nombre", c.clasificacion, `+${c.telWa}`]
          .map(escapar)
          .join(",")
      ),
    ];
    const blob = new Blob([filas.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `participantes_sorteo_${filtroClase}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="relative overflow-hidden rounded-3xl border border-emerald-500/25 bg-slate-950 p-5 text-slate-100 shadow-2xl sm:p-7">
      <style>{`
        @keyframes caerPapelito {
          0% { transform: translateY(-12vh) rotate(0deg); opacity: 1; }
          100% { transform: translateY(108vh) rotate(720deg); opacity: 0.9; }
        }
      `}</style>

      {/* Lluvia de papelitos */}
      {lluviaActiva && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-20 overflow-hidden"
        >
          {papelitos.map((p) => (
            <span
              key={p.id}
              style={{
                position: "absolute",
                top: "-20px",
                left: p.left,
                width: `${p.size}px`,
                height: `${Math.round(p.size * 0.6)}px`,
                backgroundColor: p.color,
                borderRadius: "2px",
                transform: `rotate(${p.rotate}deg)`,
                animation: `caerPapelito ${p.duration} linear ${p.delay} infinite`,
              }}
            />
          ))}
        </div>
      )}

      {/* Glow decorativo */}
      <div className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-emerald-500/15 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-24 -left-24 h-64 w-64 rounded-full bg-fuchsia-500/15 blur-3xl" />

      {/* Encabezado */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-amber-300">
            <span>✨</span> Sorteo VIP
          </div>
          <h3 className="mt-2 text-xl font-bold tracking-tight text-white sm:text-2xl">
            Sorteo de Buenos Clientes
          </h3>
          <p className="text-sm text-slate-400">
            Combina clientes{" "}
            <span className="font-semibold text-emerald-300">Excelentes</span> y{" "}
            <span className="font-semibold text-amber-300">Pagadores</span>,
            excluyendo bloqueados · 5s por ganador con telón secreto.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setOcultarContadores((prev) => !prev)}
            className="rounded-xl border border-amber-400/35 bg-amber-400/10 px-4 py-2 text-sm font-semibold text-amber-300 transition hover:bg-amber-400/20"
          >
            {ocultarContadores ? "Mostrar cantidades" : "Ocultar cantidades"}
          </button>

          {onClose && (
            <button
              type="button"
              disabled={sorteando}
              onClick={onClose}
              className="rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-sm font-medium text-slate-200 transition hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Cerrar
            </button>
          )}
        </div>
      </div>

      {/* Chips de resumen (ocultables para el sorteo) */}
      {!ocultarContadores && !sorteando && (
        <div className="relative z-10 mt-5 grid grid-cols-3 gap-3">
          <div className="rounded-2xl border border-white/10 bg-white/5 p-3">
            <div className="text-xs text-slate-400">Habilitados</div>
            <div className="mt-0.5 text-2xl font-extrabold text-white">
              {conteoClases.total}
            </div>
          </div>
          <div className="rounded-2xl border border-emerald-400/25 bg-emerald-500/10 p-3">
            <div className="text-xs text-emerald-200/80">Excelentes</div>
            <div className="mt-0.5 text-2xl font-extrabold text-emerald-300">
              {conteoClases.excelentes}
            </div>
          </div>
          <div className="rounded-2xl border border-amber-400/25 bg-amber-500/10 p-3">
            <div className="text-xs text-amber-200/80">Pagadores</div>
            <div className="mt-0.5 text-2xl font-extrabold text-amber-300">
              {conteoClases.pagadores}
            </div>
          </div>
        </div>
      )}

      {/* Cuerpo principal: Escenario + Controles */}
      <div className="relative z-10 mt-6 grid gap-7 lg:grid-cols-[360px_1fr] lg:items-center">
        {/* Escenario con telón */}
        <div className="relative flex min-h-80 flex-col items-center justify-center overflow-hidden rounded-3xl border-2 border-amber-400/50 bg-gradient-to-b from-emerald-500/15 via-slate-900 to-slate-950 p-6 text-center shadow-[0_0_40px_rgba(16,185,129,0.18)]">
          <div className="text-xs font-bold uppercase tracking-[0.16em] text-amber-300">
            {sorteando
              ? `Selección ${turnoActual} de ${totalTurnos}`
              : "Escenario de sorteo"}
          </div>

          <div className="mt-3 break-words text-3xl font-black leading-tight text-white sm:text-4xl">
            {sorteando
              ? nombreEnVivo || "Mezclando..."
              : ganadores.length > 0
                ? ganadores[ganadores.length - 1]?.nombre || "Ganador"
                : participantes.length > 0
                  ? "Listo para sortear"
                  : "Sin participantes"}
          </div>

          {!sorteando && ganadores.length > 0 && (
            <div className="mt-3 text-xs font-bold uppercase tracking-wider text-emerald-300">
              {ganadores[ganadores.length - 1]?.clasificacion}
              {ganadores[ganadores.length - 1]?.dni
                ? ` · DNI ${enmascararDni(ganadores[ganadores.length - 1].dni)}`
                : ""}
            </div>
          )}

          {/* Telón secreto al frenar */}
          <div
            aria-hidden={!telonActivo}
            className={`absolute inset-0 flex flex-col items-center justify-center gap-2 border-2 border-amber-400 bg-gradient-to-b from-indigo-950 via-slate-950 to-slate-950 transition-opacity duration-300 ${telonActivo
                ? "pointer-events-auto opacity-100"
                : "pointer-events-none opacity-0"
              }`}
          >
            <span className="text-4xl">🎭</span>
            <strong className="px-4 text-sm font-black uppercase tracking-[0.12em] text-amber-200">
              Secreto hasta frenar
            </strong>
            <span className="text-xs text-slate-400">
              Revelando en {segundosRestantes}s...
            </span>
          </div>
        </div>

        {/* Controles y Resultados */}
        <div className="space-y-5">
          {/* Selector de grupo */}
          <div className="flex flex-wrap gap-2">
            {[
              { id: "todos", label: "Excelentes + Pagadores" },
              { id: "excelente", label: "Solo Excelentes" },
              { id: "pagador", label: "Solo Pagadores" },
            ].map((tab) => {
              const activo = filtroClase === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setFiltroClase(tab.id);
                    setIndiceEnvioCola(0);
                  }}
                  disabled={sorteando}
                  className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${activo
                      ? "bg-emerald-500 text-slate-950 shadow-md shadow-emerald-500/25"
                      : "border border-white/10 bg-white/5 text-slate-300 hover:bg-white/10"
                    }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Opciones */}
          <div className="grid gap-4 rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-sm text-slate-300">
              <span>Cantidad de ganadores</span>
              <input
                type="number"
                min={1}
                max={Math.max(participantes.length, 1)}
                value={cantidadGanadores}
                onChange={(e) => setCantidadGanadores(e.target.value)}
                disabled={sorteando}
                className="rounded-xl border border-white/15 bg-slate-900 px-3 py-2 text-white outline-none focus:border-emerald-400"
              />
            </label>

            <label className="flex cursor-pointer items-center gap-3 self-end rounded-xl border border-white/10 bg-slate-900/70 px-3.5 py-2.5 text-sm text-slate-200">
              <input
                type="checkbox"
                checked={excluirConDeuda}
                onChange={(e) => setExcluirConDeuda(e.target.checked)}
                disabled={sorteando}
                className="h-4 w-4 accent-emerald-500"
              />
              <span>Excluir clientes con deuda activa</span>
            </label>
          </div>

          {/* Botones principales */}
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={sortear}
              disabled={sorteando || participantes.length === 0}
              className="flex-1 rounded-2xl bg-gradient-to-r from-emerald-500 via-amber-400 to-fuchsia-500 px-6 py-3.5 text-base font-extrabold text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {sorteando
                ? `🎊 Sorteo ${turnoActual}/${totalTurnos} (${segundosRestantes}s)...`
                : `🎉 Sortear entre ${participantes.length} clientes`}
            </button>

            {sorteando && (
              <button
                type="button"
                onClick={completarTandaRestante}
                className="rounded-2xl border border-amber-400/45 bg-slate-900 px-5 py-3.5 text-sm font-extrabold text-amber-300 transition hover:bg-slate-800"
              >
                Ver ganador ahora
              </button>
            )}
          </div>

          {/* Botón invitación exclusiva a los N números */}
          <button
            type="button"
            disabled={sorteando || participantesConTelefono.length === 0}
            onClick={enviarSiguienteInvitacion}
            className="w-full rounded-2xl border border-emerald-400/45 bg-emerald-500/20 px-5 py-3.5 text-sm font-extrabold text-emerald-300 transition hover:bg-emerald-500/30 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {participantesConTelefono.length > 0
              ? `📲 Enviar invitación a los ${participantesConTelefono.length} números (${enviadosWhatsApp.size}/${participantesConTelefono.length} enviados)`
              : "📲 Enviar invitación (0 números detectados)"}
          </button>

          {participantesConTelefono.length > 0 && (
            <button
              type="button"
              onClick={() => setMostrarWhatsAppPanel((prev) => !prev)}
              className="w-full rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-xs font-semibold text-slate-300 transition hover:bg-white/10"
            >
              {mostrarWhatsAppPanel
                ? "Ocultar lista de invitaciones"
                : `Ver lista y editar mensaje (${participantesSinTelefono.length} sin tel)`}
            </button>
          )}

          {mostrarWhatsAppPanel && (
            <div className="space-y-3 rounded-2xl border border-emerald-400/30 bg-slate-900/90 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                  Números extraídos · {enviadosWhatsApp.size}/
                  {participantesConTelefono.length} enviados
                </strong>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={copiarTelefonosParticipantes}
                    className="rounded-lg border border-white/15 bg-slate-950 px-3 py-1.5 text-xs font-semibold text-amber-300 transition hover:bg-slate-800"
                  >
                    {telefonosCopiados ? "✅ Copiados" : "📋 Copiar teléfonos"}
                  </button>
                  <button
                    type="button"
                    onClick={exportarCsvParticipantes}
                    className="rounded-lg border border-white/15 bg-slate-950 px-3 py-1.5 text-xs font-semibold text-sky-300 transition hover:bg-slate-800"
                  >
                    ⬇️ CSV
                  </button>
                  {enviadosWhatsApp.size > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setEnviadosWhatsApp(new Set());
                        setIndiceEnvioCola(0);
                      }}
                      className="rounded-lg border border-white/10 bg-transparent px-3 py-1.5 text-xs text-slate-400 transition hover:text-slate-200"
                    >
                      Reiniciar marcas
                    </button>
                  )}
                </div>
              </div>

              <textarea
                rows={4}
                value={mensajeParticipantes}
                onChange={(e) => setMensajeParticipantes(e.target.value)}
                placeholder="Usá {nombre} para insertar el primer nombre del cliente"
                className="w-full rounded-xl border border-white/15 bg-slate-950 p-3 text-sm text-slate-100 outline-none focus:border-emerald-400"
              />

              <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
                {participantesConTelefono.map((c) => {
                  const yaEnviado = enviadosWhatsApp.has(c.id);
                  return (
                    <div
                      key={c.id}
                      className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 ${yaEnviado
                          ? "border-emerald-500/30 bg-emerald-500/10"
                          : "border-white/10 bg-slate-950"
                        }`}
                    >
                      <div className="min-w-0">
                        <div className="truncate text-sm font-bold text-white">
                          {c.nombre || "Sin nombre"}
                        </div>
                        <div className="text-xs text-slate-400">
                          +{c.telWa} · {c.clasificacion.toUpperCase()}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => abrirWhatsAppCliente(c)}
                        className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-extrabold transition ${yaEnviado
                            ? "bg-emerald-900 text-emerald-200 hover:bg-emerald-800"
                            : "bg-emerald-500 text-slate-950 hover:bg-emerald-400"
                          }`}
                      >
                        {yaEnviado ? "✅ Reenviar" : "Enviar"}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Ganadores */}
          {!sorteando && ganadores.length > 0 && (
            <div className="rounded-2xl border border-amber-400/35 bg-gradient-to-br from-amber-500/15 via-emerald-500/10 to-fuchsia-500/10 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-bold uppercase tracking-wider text-amber-300">
                  🏆 Ganador(es) del sorteo
                </h4>
                <button
                  type="button"
                  onClick={copiarMensajeWhatsApp}
                  className="rounded-lg border border-white/15 bg-slate-950/70 px-3 py-1.5 text-xs font-semibold text-emerald-300 transition hover:bg-slate-900"
                >
                  {copiado ? "✅ Copiado para WhatsApp" : "📋 Copiar WhatsApp"}
                </button>
              </div>

              <ol className="mt-3 space-y-2">
                {ganadores.map((g, idx) => (
                  <li
                    key={g.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-950/65 px-3.5 py-2.5"
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-amber-400 text-xs font-black text-slate-950">
                        {idx + 1}
                      </span>
                      <div>
                        <div className="font-bold text-white">
                          {g.nombre || "Sin nombre"}
                        </div>
                        {g.dni && (
                          <div className="text-xs text-slate-400">
                            DNI {enmascararDni(g.dni)}
                          </div>
                        )}
                      </div>
                    </div>

                    <span
                      className={`rounded-full px-2.5 py-1 text-[11px] font-bold uppercase ${g.clasificacion === "excelente"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : "bg-amber-500/20 text-amber-300"
                        }`}
                    >
                      {g.clasificacion}
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          )}

          {/* Historial rápido de la sesión */}
          {historial.length > 1 && (
            <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-3.5">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Historial reciente
              </div>
              <ul className="mt-2 space-y-1.5 text-xs text-slate-300">
                {historial.slice(1).map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-2"
                  >
                    <span className="truncate">
                      {item.ganadores
                        .map((g) => g.nombre || "Sin nombre")
                        .join(", ")}
                    </span>
                    <span className="shrink-0 text-slate-500">
                      {item.fecha}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
