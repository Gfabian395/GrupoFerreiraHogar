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

const PREMIOS_PODIO = [
  { puesto: 3, titulo: "3° puesto", premio: "Set de tereré", medalla: "\u{1F949}" },
  { puesto: 2, titulo: "2° puesto", premio: "Juego de living 3 cuerpos", medalla: "\u{1F948}" },
  { puesto: 1, titulo: "1° puesto", premio: "Juego de 6 sillas Giula + mesa", medalla: "\u{1F947}" },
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

  if (digitos.length === 12 && digitos.slice(2, 4) === "15") {
    digitos = digitos.slice(0, 2) + digitos.slice(4);
  }

  return digitos.length >= 8 ? `549${digitos}` : "";
}

export default function SorteoClientes({ clientes = [], onClose }) {
  const [excluirConDeuda, setExcluirConDeuda] = useState(false);
  const [filtroClase, setFiltroClase] = useState("todos"); // todos | excelente | pagador
  const [modoVivo, setModoVivo] = useState(true); // Arranca limpio para transmitir en vivo

  // Guardamos los ganadores por puesto: [{ puesto: 3, premio, medalla, cliente }, ...]
  const [ganadoresPodio, setGanadoresPodio] = useState([]);
  const [ultimoGanador, setUltimoGanador] = useState(null);

  const [sorteando, setSorteando] = useState(false);
  const [telonActivo, setTelonActivo] = useState(false);
  const [nombreEnVivo, setNombreEnVivo] = useState("");
  const [segundosRestantes, setSegundosRestantes] = useState(0);
  const [lluviaActiva, setLluviaActiva] = useState(false);
  const [copiado, setCopiado] = useState(false);

  const [mostrarWhatsAppPanel, setMostrarWhatsAppPanel] = useState(false);
  const [mensajeParticipantes, setMensajeParticipantes] = useState(
    "¡Hola {nombre}! \u{1F973} Queríamos agradecerte por estar siempre al día con nosotros. Ese compromiso te abrió un lugar en el *sorteo exclusivo de Grupo Ferreira Hogar*.\n\n\u{1F3C6} *Estos son los premios:*\n\u{1F947} *1er premio:* Juego de 6 sillas Giula + mesa\n\u{1F948} *2do premio:* Juego de living 3 cuerpos\n\u{1F949} *3er premio:* Set de tereré\n\n¡Ojalá salga tu nombre! \u{1F389}"
  );
  const [telefonosCopiados, setTelefonosCopiados] = useState(false);

  const timerRef = useRef(null);
  const telonTimerRef = useRef(null);
  const cicloNombresRef = useRef(null);
  const intervaloRef = useRef(null);
  const lluviaTimerRef = useRef(null);
  const sorteandoRef = useRef(false);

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

  const idsYaGanadores = useMemo(
    () => new Set(ganadoresPodio.map((g) => g.cliente.id)),
    [ganadoresPodio]
  );

  const participantesDisponibles = useMemo(
    () => participantes.filter((c) => !idsYaGanadores.has(c.id)),
    [participantes, idsYaGanadores]
  );

  const proximoPuesto = useMemo(() => {
    const indice = ganadoresPodio.length;
    return PREMIOS_PODIO[indice] || null;
  }, [ganadoresPodio.length]);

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

  const sortearSiguientePuesto = () => {
    if (sorteando || !proximoPuesto || participantesDisponibles.length === 0) {
      return;
    }

    limpiarTimers();

    const idx = indiceSeguroAleatorio(participantesDisponibles.length);
    if (idx === -1) return;
    const ganadorElegido = participantesDisponibles[idx];
    const puestoInfo = proximoPuesto;

    const finEn = Date.now() + DURACION_SORTEO_MS;
    setSorteando(true);
    setTelonActivo(false);
    setCopiado(false);
    setSegundosRestantes(Math.ceil(DURACION_SORTEO_MS / 1000));
    dispararLluvia(DURACION_SORTEO_MS + 1800);

    cicloNombresRef.current = setInterval(() => {
      const idxRandom = indiceSeguroAleatorio(participantesDisponibles.length);
      const candidato = participantesDisponibles[idxRandom];
      setNombreEnVivo(candidato?.nombre || "Mezclando...");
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
      const nuevoRegistro = {
        ...puestoInfo,
        cliente: ganadorElegido,
      };
      setGanadoresPodio((prev) => [...prev, nuevoRegistro]);
      setUltimoGanador(nuevoRegistro);
      setNombreEnVivo(ganadorElegido.nombre || "Ganador");
      setTelonActivo(false);
      setSegundosRestantes(0);
      setSorteando(false);
      dispararLluvia(4000);
    }, DURACION_SORTEO_MS);
  };

  const reiniciarPodio = () => {
    if (sorteando) return;
    limpiarTimers();
    setGanadoresPodio([]);
    setUltimoGanador(null);
    setNombreEnVivo("");
    setTelonActivo(false);
    setCopiado(false);
  };

  const podioOrdenadoParaMostrar = useMemo(
    () => [...ganadoresPodio].sort((a, b) => a.puesto - b.puesto),
    [ganadoresPodio]
  );

  const copiarMensajeWhatsApp = async () => {
    if (!ganadoresPodio.length) return;
    const lineas = podioOrdenadoParaMostrar.map((item) => {
      const dniMasc = item.cliente.dni
        ? ` · DNI ${enmascararDni(item.cliente.dni)}`
        : "";
      return `${item.medalla} *${item.titulo}:* ${item.cliente.nombre || "Cliente"} (${item.premio}${dniMasc})`;
    });
    const texto = [
      "\u{1F389} *¡Ganadores del Sorteo Exclusivo — Grupo Ferreira Hogar!* \u{1F389}",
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
            <span>{"\u2728"}</span> Sorteo VIP · Podio 3° → 2° → 1°
          </div>
          <h3 className="mt-2 text-xl font-bold tracking-tight text-white sm:text-2xl">
            Sorteo de Buenos Clientes
          </h3>
          <p className="text-sm text-slate-400">
            Se sortea de a uno: primero <strong>3°</strong>, luego <strong>2°</strong> y por último <strong>1°</strong>.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setModoVivo((prev) => !prev)}
            className={`rounded-xl border px-4 py-2 text-sm font-semibold transition ${
              modoVivo
                ? "border-emerald-400/40 bg-emerald-500 text-slate-950 hover:bg-emerald-400"
                : "border-amber-400/35 bg-amber-400/10 text-amber-300 hover:bg-amber-400/20"
            }`}
          >
            {modoVivo ? "Mostrar controles" : "Modo vivo"}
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

      {/* Chips de resumen (ocultos en Modo vivo y mientras sortea) */}
      {!modoVivo && !sorteando && (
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

      {/* Cuerpo principal */}
      <div className="relative z-10 mt-6 grid gap-7 lg:grid-cols-[380px_1fr] lg:items-center">
        {/* Escenario con telón */}
        <div className="relative flex min-h-80 flex-col items-center justify-center overflow-hidden rounded-3xl border-2 border-amber-400/50 bg-gradient-to-b from-emerald-500/15 via-slate-900 to-slate-950 p-6 text-center shadow-[0_0_40px_rgba(16,185,129,0.18)]">
          <div className="text-xs font-bold uppercase tracking-[0.16em] text-amber-300">
            {sorteando && proximoPuesto
              ? `Sorteando ${proximoPuesto.titulo} · ${proximoPuesto.premio}`
              : ultimoGanador
                ? `${ultimoGanador.medalla} ${ultimoGanador.titulo} · ${ultimoGanador.premio}`
                : proximoPuesto
                  ? `Próximo: ${proximoPuesto.titulo} (${proximoPuesto.premio})`
                  : "Podio completo"}
          </div>

          <div className="mt-3 break-words text-3xl font-black leading-tight text-white sm:text-4xl">
            {sorteando
              ? nombreEnVivo || "Mezclando..."
              : ultimoGanador
                ? ultimoGanador.cliente.nombre || "Ganador"
                : participantesDisponibles.length > 0
                  ? "Listo para sortear"
                  : "Sin participantes"}
          </div>

          {!sorteando && ultimoGanador && (
            <div className="mt-3 text-xs font-bold uppercase tracking-wider text-emerald-300">
              {ultimoGanador.cliente.clasificacion}
              {ultimoGanador.cliente.dni
                ? ` · DNI ${enmascararDni(ultimoGanador.cliente.dni)}`
                : ""}
            </div>
          )}

          {/* Telón secreto */}
          <div
            aria-hidden={!telonActivo}
            className={`absolute inset-0 flex flex-col items-center justify-center gap-2 border-2 border-amber-400 bg-gradient-to-b from-indigo-950 via-slate-950 to-slate-950 transition-opacity duration-300 ${
              telonActivo
                ? "pointer-events-auto opacity-100"
                : "pointer-events-none opacity-0"
            }`}
          >
            <span className="text-4xl">{"\u{1F3AD}"}</span>
            <strong className="px-4 text-sm font-black uppercase tracking-[0.12em] text-amber-200">
              Secreto hasta frenar
            </strong>
            <span className="text-xs text-slate-400">
              Revelando en {segundosRestantes}s...
            </span>
          </div>
        </div>

        {/* Controles y Podio */}
        <div className="space-y-5">
          {/* Controles internos (ocultos en Modo vivo) */}
          {!modoVivo && (
            <>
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
                        setGanadoresPodio([]);
                        setUltimoGanador(null);
                      }}
                      disabled={sorteando}
                      className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                        activo
                          ? "bg-emerald-500 text-slate-950 shadow-md shadow-emerald-500/25"
                          : "border border-white/10 bg-white/5 text-slate-300 hover:bg-white/10"
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-white/10 bg-slate-900/70 px-3.5 py-2.5 text-sm text-slate-200">
                <input
                  type="checkbox"
                  checked={excluirConDeuda}
                  onChange={(e) => {
                    setExcluirConDeuda(e.target.checked);
                    setGanadoresPodio([]);
                    setUltimoGanador(null);
                  }}
                  disabled={sorteando}
                  className="h-4 w-4 accent-emerald-500"
                />
                <span>Excluir clientes con deuda activa</span>
              </label>
            </>
          )}

          {/* Botón principal por etapa */}
          <div className="flex flex-wrap gap-3">
            {proximoPuesto ? (
              <button
                type="button"
                onClick={sortearSiguientePuesto}
                disabled={sorteando || participantesDisponibles.length === 0}
                className="flex-1 rounded-2xl bg-gradient-to-r from-emerald-500 via-amber-400 to-fuchsia-500 px-6 py-3.5 text-base font-extrabold text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {sorteando
                  ? `Sorteando ${proximoPuesto.titulo} (${segundosRestantes}s)...`
                  : `${proximoPuesto.medalla} Sortear ${proximoPuesto.titulo} (${proximoPuesto.premio})`}
              </button>
            ) : (
              <button
                type="button"
                onClick={reiniciarPodio}
                className="flex-1 rounded-2xl border border-amber-400/45 bg-amber-400/15 px-6 py-3.5 text-base font-extrabold text-amber-300 transition hover:bg-amber-400/25"
              >
                Nuevo sorteo de 3 ganadores
              </button>
            )}
          </div>

          {/* Podio de ganadores revelados */}
          {ganadoresPodio.length > 0 && (
            <div className="rounded-2xl border border-amber-400/35 bg-gradient-to-br from-amber-500/15 via-emerald-500/10 to-fuchsia-500/10 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-bold uppercase tracking-wider text-amber-300">
                  {"\u{1F3C6}"} Podio ({ganadoresPodio.length}/3)
                </h4>
                <button
                  type="button"
                  onClick={copiarMensajeWhatsApp}
                  className="rounded-lg border border-white/15 bg-slate-950/70 px-3 py-1.5 text-xs font-semibold text-emerald-300 transition hover:bg-slate-900"
                >
                  {copiado ? "Copiado para WhatsApp" : "Copiar WhatsApp"}
                </button>
              </div>

              <ol className="mt-3 space-y-2">
                {podioOrdenadoParaMostrar.map((item) => (
                  <li
                    key={item.puesto}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-950/65 px-3.5 py-2.5"
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="text-xl">{item.medalla}</span>
                      <div>
                        <div className="font-bold text-white">
                          {item.titulo}: {item.cliente.nombre || "Sin nombre"}
                        </div>
                        <div className="text-xs text-slate-400">
                          {item.premio}
                          {item.cliente.dni
                            ? ` · DNI ${enmascararDni(item.cliente.dni)}`
                            : ""}
                        </div>
                      </div>
                    </div>

                    <span
                      className={`rounded-full px-2.5 py-1 text-[11px] font-bold uppercase ${
                        item.cliente.clasificacion === "excelente"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : "bg-amber-500/20 text-amber-300"
                      }`}
                    >
                      {item.cliente.clasificacion}
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          )}

          {/* Lista segura de participantes (oculta en Modo vivo) */}
          {!modoVivo && (
            <>
              <button
                type="button"
                disabled={sorteando || participantesConTelefono.length === 0}
                onClick={() => setMostrarWhatsAppPanel((prev) => !prev)}
                className="w-full rounded-2xl border border-emerald-400/40 bg-emerald-500/15 px-5 py-3 text-sm font-extrabold text-emerald-300 transition hover:bg-emerald-500/25 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {mostrarWhatsAppPanel
                  ? "Ocultar lista de participantes"
                  : `Lista de ${participantesConTelefono.length} números (${participantesSinTelefono.length} sin tel)`}
              </button>

              {mostrarWhatsAppPanel && (
                <div className="space-y-3 rounded-2xl border border-emerald-400/30 bg-slate-900/90 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                      Números extraídos · {participantesConTelefono.length}
                    </strong>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={copiarTelefonosParticipantes}
                        className="rounded-lg border border-white/15 bg-slate-950 px-3 py-1.5 text-xs font-semibold text-amber-300 transition hover:bg-slate-800"
                      >
                        {telefonosCopiados ? "Copiados" : "Copiar teléfonos"}
                      </button>
                      <button
                        type="button"
                        onClick={exportarCsvParticipantes}
                        className="rounded-lg border border-white/15 bg-slate-950 px-3 py-1.5 text-xs font-semibold text-sky-300 transition hover:bg-slate-800"
                      >
                        CSV
                      </button>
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
                    {participantesConTelefono.map((c) => (
                      <div
                        key={c.id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-slate-950 px-3.5 py-2.5"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-sm font-bold text-white">
                            {c.nombre || "Sin nombre"}
                          </div>
                          <div className="text-xs text-slate-400">
                            +{c.telWa} · {c.clasificacion.toUpperCase()}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
