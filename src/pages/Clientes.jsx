import { useEffect, useRef, useState, useMemo, useCallback } from "react";
import { collection, getDocs, addDoc, updateDoc, doc } from "firebase/firestore";
import { db } from "../firebase/firebaseConfig";
import AddClient from "../components/AddClient";
import CardClient from "../components/CardClient";
import styles from "../styles/Clientes.module.css";

// ==========================================
// CONSTANTES DE CLASIFICACIÓN MANUAL + BLOQUEADOS
// ==========================================
export const CLASIFICACIONES = [
  { id: "todos", label: "TODOS" },
  { id: "sin clasificar", label: "SIN CLASIFICAR" },
  { id: "excelente", label: "EXCELENTE" },
  { id: "pagador", label: "PAGADOR" },
  { id: "nuevo", label: "NUEVO" },
  { id: "duro", label: "DURO" },
  { id: "bloqueado", label: "BLOQUEADOS" },
];

export const FILTROS_TABLA_PAGO_MES = [
  { id: "todos", label: "TODOS" },
  { id: "pagados_mes", label: "PAGADOS ESTE MES" },
  { id: "no_pagados_mes", label: "NO PAGADOS ESTE MES" },
];

export const CLASES_MANUALES = [
  "sin clasificar",
  "excelente",
  "pagador",
  "nuevo",
  "duro",
];

export const normalizarClasificacion = (valor) => {
  if (!valor) return "sin clasificar";
  const limpia = String(valor).toLowerCase().trim();
  return CLASES_MANUALES.includes(limpia) ? limpia : "sin clasificar";
};

const esClienteBloqueado = (cliente) =>
  String(cliente?.estado || "").toLowerCase().trim() === "bloqueado";

// ==========================================
// HELPERS DE FECHAS Y VENTAS
// ==========================================
const MESES_ES = {
  enero: 0, febrero: 1, marzo: 2, abril: 3, mayo: 4, junio: 5,
  julio: 6, agosto: 7, septiembre: 8, octubre: 9, noviembre: 10, diciembre: 11,
};

const parsearFechaCruda = (fechaObj) => {
  if (!fechaObj) return null;
  if (typeof fechaObj === "object" && typeof fechaObj.toDate === "function") {
    const d = fechaObj.toDate();
    return isNaN(d.getTime()) ? null : d;
  }
  if (fechaObj instanceof Date) {
    return isNaN(fechaObj.getTime()) ? null : d;
  }
  if (typeof fechaObj === "number") {
    const d = new Date(fechaObj);
    return isNaN(d.getTime()) ? null : d;
  }
  if (typeof fechaObj === "string") {
    const str = fechaObj.trim();
    if (!str) return null;

    const matchIso = str.match(/^(\d{1,4})-(\d{2})-(\d{2})/);
    if (matchIso) {
      const anio = Number(matchIso[1]);
      const mes = Number(matchIso[2]) - 1;
      const dia = Number(matchIso[3]);
      return new Date(anio, mes, dia);
    }

    const limpio = str.toLowerCase().replace(/de\s/g, "").trim();
    const partes = limpio.split(/\s+/);
    if (partes.length === 3 && MESES_ES[partes[1]] !== undefined) {
      return new Date(Number(partes[2]), MESES_ES[partes[1]], Number(partes[0]));
    }

    const d = new Date(str);
    if (!isNaN(d.getTime())) return d;
  }
  return null;
};

const parsearFechaVentaSegura = (venta) => {
  const fechaPrincipal = parsearFechaCruda(venta?.fecha);
  const fechaCreacion = parsearFechaCruda(venta?.createdAt);

  if (fechaPrincipal && fechaPrincipal.getFullYear() >= 1950) {
    return fechaPrincipal;
  }
  if (fechaCreacion && fechaCreacion.getFullYear() >= 1950) {
    return fechaCreacion;
  }
  return fechaPrincipal;
};

const parsearMontoSeguro = (val) => {
  if (typeof val === "number") return Number.isFinite(val) ? val : 0;
  if (typeof val === "string") {
    const limpio = val.replace(/\s+/g, "").replace(",", ".");
    const num = Number(limpio);
    return Number.isFinite(num) ? num : 0;
  }
  return 0;
};

const obtenerTotalVenta = (venta) => {
  const descuento = parsearMontoSeguro(venta.descuento);
  const cuotas = Number(venta.cuotas || 0);
  const valorCuota = parsearMontoSeguro(venta.valorCuota);
  const totalCreditoExplicito = parsearMontoSeguro(venta.totalCredito);

  if (totalCreditoExplicito > 0) {
    return Math.max(totalCreditoExplicito - descuento, 0);
  }
  if (cuotas > 1 && valorCuota > 0) {
    return Math.max(valorCuota * cuotas - descuento, 0);
  }

  const totalDirecto = parsearMontoSeguro(venta.total);
  if (totalDirecto > 0) {
    return Math.max(totalDirecto - descuento, 0);
  }
  if (cuotas > 0 && valorCuota > 0) {
    return Math.max(valorCuota * cuotas - descuento, 0);
  }
  return 0;
};

const calcularTotalPagadoVenta = (venta) => {
  const pagosLista = Array.isArray(venta.pagos) ? venta.pagos : [];

  const sumaPagosArray = pagosLista.reduce((sum, p) => {
    const rawMonto = p.montoBase ?? p.monto ?? 0;
    return sum + parsearMontoSeguro(rawMonto);
  }, 0);

  if (sumaPagosArray > 0) {
    return sumaPagosArray;
  }

  return parsearMontoSeguro(venta.pago?.montoPagado);
};

const obtenerCuotasPagadas = (venta) => {
  const totalCuotas = Number(venta.cuotas || 0);
  const valorCuota = parsearMontoSeguro(venta.valorCuota);
  const totalPagado = calcularTotalPagadoVenta(venta);
  const totalVenta = obtenerTotalVenta(venta);

  if (totalVenta > 0 && Math.round(totalPagado) >= Math.round(totalVenta)) {
    return totalCuotas > 0 ? totalCuotas : 1;
  }

  if (totalCuotas <= 0 || valorCuota <= 0) return 0;
  return Math.min(Math.floor(totalPagado / valorCuota), totalCuotas);
};

const estaPagado = (venta) => {
  const totalVenta = obtenerTotalVenta(venta);
  const totalPagado = calcularTotalPagadoVenta(venta);
  const totalCuotas = Number(venta.cuotas || 0);
  const cuotasPagadas = obtenerCuotasPagadas(venta);

  const pagosArray = Array.isArray(venta.pagos) ? venta.pagos : [];
  const tienePagosRegistrados =
    pagosArray.length > 0 || parsearMontoSeguro(venta.pago?.montoPagado) > 0;

  if (
    totalVenta > 0 &&
    tienePagosRegistrados &&
    Math.round(totalPagado) >= Math.round(totalVenta)
  ) {
    return true;
  }

  if (totalCuotas > 0 && cuotasPagadas >= totalCuotas && totalPagado > 0) {
    return true;
  }

  return false;
};

const calcularSaldoVenta = (venta) => {
  if (estaPagado(venta)) return 0;
  const totalVenta = obtenerTotalVenta(venta);
  const totalPagado = calcularTotalPagadoVenta(venta);
  return Math.max(totalVenta - totalPagado, 0);
};

const pagoEnMesActual = (venta, hoy) => {
  const mesActual = hoy.getMonth();
  const anioActual = hoy.getFullYear();

  if (
    venta.pago?.primerCuotaPaga ||
    parsearMontoSeguro(venta.pago?.montoPagado) > 0
  ) {
    const fechaInicial = parsearFechaVentaSegura(venta);
    if (
      fechaInicial &&
      fechaInicial.getMonth() === mesActual &&
      fechaInicial.getFullYear() === anioActual
    ) {
      return true;
    }
  }

  return (venta.pagos || []).some((p) => {
    const fechaPago = parsearFechaCruda(p.fecha);
    return (
      fechaPago &&
      fechaPago.getMonth() === mesActual &&
      fechaPago.getFullYear() === anioActual
    );
  });
};

const resolverQuincena = (cliente, venta, fechaVencimiento) => {
  const preferencia = (
    cliente.quincenaPago ||
    venta.quincenaPago ||
    ""
  )
    .toString()
    .toLowerCase();

  if (preferencia === "primera" || preferencia === "1" || preferencia === "1ra") {
    return "primera";
  }
  if (preferencia === "segunda" || preferencia === "2" || preferencia === "2da") {
    return "segunda";
  }

  const dia = fechaVencimiento ? fechaVencimiento.getDate() : 1;
  return dia <= 15 ? "primera" : "segunda";
};

// ==========================================
// SORTEO PODIO 3° -> 2° -> 1° (LLUVIA + TELÓN)
// ==========================================
const CLASES_SORTEO = new Set(["excelente", "pagador"]);
const DURACION_SORTEO_MS = 5000;
const COLORES_PAPELITOS = ["#10b981", "#fbbf24", "#ec4899", "#38bdf8", "#a855f7", "#f97316"];

const PREMIOS_PODIO = [
  { puesto: 3, titulo: "3° puesto", premio: "Set de tereré", medalla: "\u{1F949}" },
  { puesto: 2, titulo: "2° puesto", premio: "Juego de living 3 cuerpos", medalla: "\u{1F948}" },
  { puesto: 1, titulo: "1° puesto", premio: "Juego de 6 sillas Giula + mesa", medalla: "\u{1F947}" },
];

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

function ModalSorteoClientes({ clientes, onClose }) {
  const [filtroClase, setFiltroClase] = useState("todos");
  const [excluirConDeuda, setExcluirConDeuda] = useState(false);
  const [modoVivo, setModoVivo] = useState(true);

  const [ganadoresPodio, setGanadoresPodio] = useState([]);
  const [ultimoGanador, setUltimoGanador] = useState(null);
  const [historial, setHistorial] = useState([]);

  const [sorteando, setSorteando] = useState(false);
  const [telonActivo, setTelonActivo] = useState(false);
  const [nombreEnVivo, setNombreEnVivo] = useState("");
  const [segundosRestantes, setSegundosRestantes] = useState(0);
  const [lluviaActiva, setLluviaActiva] = useState(false);
  const [copiado, setCopiado] = useState(false);

  const [mostrarListaPanel, setMostrarListaPanel] = useState(false);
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
      if (esClienteBloqueado(c)) continue;
      const clase = normalizarClasificacion(c.clasificacion);
      if (!CLASES_SORTEO.has(clase)) continue;
      if (excluirConDeuda && Number(c.deudaTotal || 0) > 0) continue;
      vistos.add(c.id);
      lista.push({ ...c, clasificacion: clase });
    }
    return lista;
  }, [clientes, excluirConDeuda]);

  const conteo = useMemo(() => {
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
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKeyDown = (e) => {
      if (e.key === "Escape" && !sorteandoRef.current) {
        onClose?.();
      }
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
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
      const nuevoRegistro = { ...puestoInfo, cliente: ganadorElegido };

      setGanadoresPodio((prev) => {
        const actualizado = [...prev, nuevoRegistro];
        if (actualizado.length === PREMIOS_PODIO.length) {
          setHistorial((hPrev) => [
            {
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              hora: new Date().toLocaleTimeString("es-AR", {
                hour: "2-digit",
                minute: "2-digit",
              }),
              ganadores: actualizado,
            },
            ...hPrev.slice(0, 4),
          ]);
        }
        return actualizado;
      });

      setUltimoGanador(nuevoRegistro);
      setNombreEnVivo(ganadorElegido.nombre || "Ganador");
      setTelonActivo(false);
      setSegundosRestantes(0);
      setSorteando(false);
      dispararLluvia(4200);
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

  const podioOrdenado = useMemo(
    () => [...ganadoresPodio].sort((a, b) => a.puesto - b.puesto),
    [ganadoresPodio]
  );

  const copiarWhatsApp = async () => {
    if (!ganadoresPodio.length) return;
    const lineas = podioOrdenado.map((item) => {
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
      setTimeout(() => setCopiado(false), 2000);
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
    <div
      style={{
        position: "fixed",
        inset: 0,
        width: "100vw",
        height: "100vh",
        zIndex: 9999,
        backgroundColor: "#020617",
        color: "#f8fafc",
        display: "flex",
        flexDirection: "column",
        padding: "24px",
        overflowY: "auto",
        boxSizing: "border-box",
      }}
    >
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
          style={{
            position: "fixed",
            inset: 0,
            pointerEvents: "none",
            overflow: "hidden",
            zIndex: 12,
          }}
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

      {/* Encabezado */}
      <div
        style={{
          position: "relative",
          zIndex: 15,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "12px",
          borderBottom: "1px solid rgba(255,255,255,0.12)",
          paddingBottom: "16px",
          flexWrap: "wrap",
        }}
      >
        <div>
          <h3 style={{ margin: 0, fontSize: "24px", color: "#fff" }}>
            Sorteo de Buenos Clientes · Podio 3° → 2° → 1°
          </h3>
         {/*  <p style={{ margin: "4px 0 0", fontSize: "14px", color: "#94a3b8" }}>
            Excelentes + Pagadores (excluye bloqueados) · 5s por puesto con telón secreto
          </p> */}
        </div>

        <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={() => setModoVivo((prev) => !prev)}
            style={{
              background: modoVivo ? "#10b981" : "#0f172a",
              color: modoVivo ? "#020617" : "#fbbf24",
              border: "1px solid rgba(251,191,36,0.35)",
              borderRadius: "12px",
              padding: "10px 16px",
              cursor: "pointer",
              fontWeight: 700,
            }}
          >
            {modoVivo ? "Mostrar controles" : "Modo vivo"}
          </button>

          <button
            type="button"
            disabled={sorteando}
            onClick={onClose}
            style={{
              background: "#1e293b",
              color: "#f8fafc",
              border: "1px solid rgba(255,255,255,0.2)",
              borderRadius: "12px",
              padding: "10px 18px",
              cursor: sorteando ? "not-allowed" : "pointer",
              fontWeight: 700,
              opacity: sorteando ? 0.5 : 1,
            }}
          >
            Cerrar (ESC)
          </button>
        </div>
      </div>

      {/* Contadores (ocultos en Modo vivo y mientras sortea) */}
      {!modoVivo && !sorteando && (
        <div
          style={{
            position: "relative",
            zIndex: 15,
            display: "grid",
            gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
            gap: "12px",
            marginTop: "18px",
          }}
        >
          <div style={{ background: "#0f172a", border: "1px solid rgba(255,255,255,0.08)", borderRadius: "16px", padding: "14px" }}>
            <div style={{ fontSize: "12px", color: "#94a3b8" }}>Habilitados</div>
            <div style={{ fontSize: "26px", fontWeight: 800, color: "#fff" }}>{conteo.total}</div>
          </div>
          <div style={{ background: "rgba(16,185,129,0.16)", border: "1px solid rgba(16,185,129,0.3)", borderRadius: "16px", padding: "14px" }}>
            <div style={{ fontSize: "12px", color: "#6ee7b7" }}>Excelentes</div>
            <div style={{ fontSize: "26px", fontWeight: 800, color: "#34d399" }}>{conteo.excelentes}</div>
          </div>
          <div style={{ background: "rgba(245,158,11,0.16)", border: "1px solid rgba(245,158,11,0.3)", borderRadius: "16px", padding: "14px" }}>
            <div style={{ fontSize: "12px", color: "#fcd34d" }}>Pagadores</div>
            <div style={{ fontSize: "26px", fontWeight: 800, color: "#fbbf24" }}>{conteo.pagadores}</div>
          </div>
        </div>
      )}

      {/* Escenario + Controles */}
      <div
        style={{
          position: "relative",
          zIndex: 15,
          flex: 1,
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
          gap: "32px",
          alignItems: "center",
          marginTop: "24px",
        }}
      >
        {/* Visor con telón */}
        <div
          style={{
            position: "relative",
            minHeight: "340px",
            borderRadius: "28px",
            border: "3px solid rgba(251,191,36,0.55)",
            background: "radial-gradient(circle at 50% 25%, rgba(16,185,129,0.18), #0f172a 72%)",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            padding: "28px",
            overflow: "hidden",
            textAlign: "center",
          }}
        >
          <div style={{ fontSize: "12px", textTransform: "uppercase", letterSpacing: "0.14em", color: "#fbbf24", fontWeight: 700 }}>
            {sorteando && proximoPuesto
              ? `Sorteando ${proximoPuesto.titulo} · ${proximoPuesto.premio}`
              : ultimoGanador
                ? `${ultimoGanador.medalla} ${ultimoGanador.titulo} · ${ultimoGanador.premio}`
                : proximoPuesto
                  ? `Próximo: ${proximoPuesto.titulo} (${proximoPuesto.premio})`
                  : "Podio completo"}
          </div>

          <div
            style={{
              marginTop: "14px",
              fontSize: "clamp(26px, 4vw, 44px)",
              fontWeight: 900,
              color: "#ffffff",
              lineHeight: 1.15,
              maxWidth: "100%",
              wordBreak: "break-word",
            }}
          >
            {sorteando
              ? nombreEnVivo || "Mezclando..."
              : ultimoGanador
                ? ultimoGanador.cliente.nombre || "Ganador"
                : participantesDisponibles.length > 0
                  ? "Listo para sortear"
                  : "Sin participantes"}
          </div>

          {!sorteando && ultimoGanador && (
            <div style={{ marginTop: "12px", fontSize: "13px", color: "#34d399", fontWeight: 700 }}>
              {String(ultimoGanador.cliente.clasificacion || "").toUpperCase()}
              {ultimoGanador.cliente.dni
                ? ` · DNI ${enmascararDni(ultimoGanador.cliente.dni)}`
                : ""}
            </div>
          )}

          {/* Telón de suspenso */}
          <div
            aria-hidden={!telonActivo}
            style={{
              position: "absolute",
              inset: 0,
              background: "linear-gradient(180deg, #1e1b4b 0%, #020617 100%)",
              border: "3px solid #fbbf24",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              gap: "8px",
              opacity: telonActivo ? 1 : 0,
              pointerEvents: telonActivo ? "auto" : "none",
              transition: "opacity 0.35s ease",
            }}
          >
            <strong style={{ color: "#fde68a", fontSize: "16px", letterSpacing: "0.08em", textTransform: "uppercase" }}>
              Secreto hasta frenar
            </strong>
            <span style={{ color: "#94a3b8", fontSize: "13px" }}>
              Revelando en {segundosRestantes}s...
            </span>
          </div>
        </div>

        {/* Controles y Podio */}
        <div style={{ display: "flex", flexDirection: "column", gap: "16px", maxWidth: "560px" }}>
          {/* Filtros internos (ocultos en Modo vivo) */}
          {!modoVivo && (
            <>
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                {[
                  { id: "todos", label: "Ambos" },
                  { id: "excelente", label: "Solo Excelentes" },
                  { id: "pagador", label: "Solo Pagadores" },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    disabled={sorteando}
                    onClick={() => {
                      setFiltroClase(tab.id);
                      setGanadoresPodio([]);
                      setUltimoGanador(null);
                    }}
                    style={{
                      padding: "9px 14px",
                      borderRadius: "10px",
                      border: "1px solid rgba(255,255,255,0.16)",
                      background: filtroClase === tab.id ? "#10b981" : "#1e293b",
                      color: filtroClase === tab.id ? "#020617" : "#f8fafc",
                      fontWeight: 700,
                      fontSize: "13px",
                      cursor: "pointer",
                    }}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <label style={{ fontSize: "14px", color: "#cbd5e1", display: "flex", alignItems: "center", gap: "8px" }}>
                <input
                  type="checkbox"
                  checked={excluirConDeuda}
                  disabled={sorteando}
                  onChange={(e) => {
                    setExcluirConDeuda(e.target.checked);
                    setGanadoresPodio([]);
                    setUltimoGanador(null);
                  }}
                />
                Excluir deuda activa
              </label>
            </>
          )}

          {/* Botón principal por etapa */}
          <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
            {proximoPuesto ? (
              <button
                type="button"
                onClick={sortearSiguientePuesto}
                disabled={sorteando || participantesDisponibles.length === 0}
                style={{
                  flex: 1,
                  minWidth: "240px",
                  padding: "16px 20px",
                  borderRadius: "16px",
                  border: "none",
                  background: "linear-gradient(90deg, #10b981, #fbbf24, #ec4899)",
                  color: "#020617",
                  fontWeight: 900,
                  fontSize: "16px",
                  cursor: sorteando ? "wait" : "pointer",
                }}
              >
                {sorteando
                  ? `Sorteando ${proximoPuesto.titulo} (${segundosRestantes}s)...`
                  : `${proximoPuesto.medalla} Sortear ${proximoPuesto.titulo} (${proximoPuesto.premio})`}
              </button>
            ) : (
              <button
                type="button"
                onClick={reiniciarPodio}
                style={{
                  flex: 1,
                  padding: "16px 20px",
                  borderRadius: "16px",
                  border: "1px solid rgba(251,191,36,0.45)",
                  background: "rgba(251,191,36,0.14)",
                  color: "#fbbf24",
                  fontWeight: 900,
                  fontSize: "16px",
                  cursor: "pointer",
                }}
              >
                Nuevo sorteo de 3 ganadores
              </button>
            )}
          </div>

          {/* Podio */}
          {ganadoresPodio.length > 0 && (
            <div
              style={{
                background: "rgba(251,191,36,0.12)",
                border: "1px solid rgba(251,191,36,0.35)",
                borderRadius: "16px",
                padding: "16px",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
                <strong style={{ color: "#fbbf24", fontSize: "14px" }}>
                  Podio ({ganadoresPodio.length}/3)
                </strong>
                <button
                  type="button"
                  onClick={copiarWhatsApp}
                  style={{
                    background: "#0f172a",
                    color: "#34d399",
                    border: "1px solid rgba(255,255,255,0.15)",
                    borderRadius: "8px",
                    padding: "6px 12px",
                    fontSize: "12px",
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  {copiado ? "Copiado" : "Copiar WhatsApp"}
                </button>
              </div>

              <ol style={{ margin: "10px 0 0", paddingLeft: "20px" }}>
                {podioOrdenado.map((item) => (
                  <li key={item.puesto} style={{ marginBottom: "8px", fontSize: "15px" }}>
                    <strong>
                      {item.medalla} {item.titulo}: {item.cliente.nombre || "Sin nombre"}
                    </strong>{" "}
                    — <span style={{ color: "#34d399", fontWeight: 700 }}>{item.premio}</span>
                    {item.cliente.dni ? ` · DNI ${enmascararDni(item.cliente.dni)}` : ""}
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
                onClick={() => setMostrarListaPanel((prev) => !prev)}
                style={{
                  padding: "11px 16px",
                  borderRadius: "14px",
                  border: "1px solid rgba(52,211,153,0.4)",
                  background: "rgba(16,185,129,0.14)",
                  color: "#6ee7b7",
                  fontWeight: 800,
                  fontSize: "13px",
                  cursor: participantesConTelefono.length === 0 ? "not-allowed" : "pointer",
                  opacity: participantesConTelefono.length === 0 ? 0.5 : 1,
                }}
              >
                {mostrarListaPanel
                  ? "Ocultar lista de participantes"
                  : `Lista de ${participantesConTelefono.length} números (${participantesSinTelefono.length} sin tel)`}
              </button>

              {mostrarListaPanel && (
                <div
                  style={{
                    background: "#0f172a",
                    border: "1px solid rgba(52,211,153,0.3)",
                    borderRadius: "16px",
                    padding: "14px",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "8px",
                      flexWrap: "wrap",
                      marginBottom: "8px",
                    }}
                  >
                    <strong style={{ color: "#6ee7b7", fontSize: "13px" }}>
                      Números extraídos · {participantesConTelefono.length}
                    </strong>
                    <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                      <button
                        type="button"
                        onClick={copiarTelefonosParticipantes}
                        style={{
                          background: "#020617",
                          color: "#fbbf24",
                          border: "1px solid rgba(255,255,255,0.15)",
                          borderRadius: "8px",
                          padding: "5px 10px",
                          fontSize: "12px",
                          fontWeight: 700,
                          cursor: "pointer",
                        }}
                      >
                        {telefonosCopiados ? "Copiados" : "Copiar teléfonos"}
                      </button>
                      <button
                        type="button"
                        onClick={exportarCsvParticipantes}
                        style={{
                          background: "#020617",
                          color: "#38bdf8",
                          border: "1px solid rgba(255,255,255,0.15)",
                          borderRadius: "8px",
                          padding: "5px 10px",
                          fontSize: "12px",
                          fontWeight: 700,
                          cursor: "pointer",
                        }}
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
                    style={{
                      width: "100%",
                      boxSizing: "border-box",
                      borderRadius: "10px",
                      border: "1px solid rgba(255,255,255,0.18)",
                      background: "#020617",
                      color: "#f8fafc",
                      padding: "10px",
                      fontSize: "13px",
                      resize: "vertical",
                      marginBottom: "10px",
                    }}
                  />

                  <div
                    style={{
                      maxHeight: "200px",
                      overflowY: "auto",
                      display: "flex",
                      flexDirection: "column",
                      gap: "6px",
                    }}
                  >
                    {participantesConTelefono.map((c) => (
                      <div
                        key={c.id}
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: "8px",
                          padding: "8px 10px",
                          borderRadius: "10px",
                          background: "#020617",
                          border: "1px solid rgba(255,255,255,0.08)",
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: "13px", fontWeight: 700, color: "#fff" }}>
                            {c.nombre || "Sin nombre"}
                          </div>
                          <div style={{ fontSize: "11px", color: "#94a3b8" }}>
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

          {historial.length > 0 && (
            <div style={{ fontSize: "12px", color: "#94a3b8" }}>
              <strong>Podios anteriores:</strong>{" "}
              {historial
                .map(
                  (h) =>
                    `${h.ganadores
                      .slice()
                      .sort((a, b) => a.puesto - b.puesto)
                      .map((g) => `${g.puesto}° ${g.cliente.nombre}`)
                      .join(" · ")} (${h.hora})`
                )
                .join(" | ")}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function Clientes() {
  const [clientes, setClientes] = useState([]);
  const [ventas, setVentas] = useState([]);
  const [usuarios, setUsuarios] = useState({});

  const [search, setSearch] = useState("");
  const [chipActivo, setChipActivo] = useState("todos");
  const [filtroTablaPagoMes, setFiltroTablaPagoMes] = useState("todos");
  const [filtroVendedor, setFiltroVendedor] = useState("");
  const [filtroQuincena, setFiltroQuincena] = useState("");

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [clientToEdit, setClientToEdit] = useState(null);
  const [mostrarSorteo, setMostrarSorteo] = useState(false);

  const [limiteVisibles, setLimiteVisibles] = useState(12);
  const loaderRef = useRef(null);

  const [clientesReclamadosHoy, setClientesReclamadosHoy] = useState(() => {
    try {
      const stored = localStorage.getItem("clientesReclamadosHoy");
      return stored ? JSON.parse(stored) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    const expira = localStorage.getItem("expiraVisita");
    if (expira && Date.now() > Number(expira)) {
      localStorage.removeItem("clientesReclamadosHoy");
      localStorage.removeItem("expiraVisita");
      setClientesReclamadosHoy([]);
    }

    const ahora = new Date();
    const proximoReinicio = new Date();
    proximoReinicio.setHours(24, 0, 0, 0);
    const timeout = Math.max(proximoReinicio - ahora, 1000);

    const timer = setTimeout(() => {
      localStorage.removeItem("clientesReclamadosHoy");
      localStorage.removeItem("expiraVisita");
      setClientesReclamadosHoy([]);
    }, timeout);

    return () => clearTimeout(timer);
  }, []);

  const ordenarClientesAZ = (lista) =>
    [...lista].sort((a, b) =>
      (a.nombre || "").localeCompare(b.nombre || "", "es", {
        sensitivity: "base",
      })
    );

  const fetchData = useCallback(async () => {
    try {
      const [snapClientes, snapVentas, snapUsuarios] = await Promise.all([
        getDocs(collection(db, "clientes")),
        getDocs(collection(db, "ventas")),
        getDocs(collection(db, "usuarios")),
      ]);

      const dataClientes = snapClientes.docs.map((d) => {
        const raw = d.data();
        return {
          id: d.id,
          ...raw,
          clasificacion: normalizarClasificacion(raw.clasificacion),
        };
      });

      const dataVentas = snapVentas.docs.map((d) => ({
        id: d.id,
        ...d.data(),
      }));

      const mapUsuarios = {};
      snapUsuarios.docs.forEach((d) => {
        const data = d.data();
        const nombreReal = data.nombre || data.nombreUsuario || data.email || d.id;
        mapUsuarios[d.id] = nombreReal;
        if (data.uid) mapUsuarios[data.uid] = nombreReal;
        if (data.email) mapUsuarios[data.email.toLowerCase().trim()] = nombreReal;
      });

      setClientes(ordenarClientesAZ(dataClientes));
      setVentas(dataVentas);
      setUsuarios(mapUsuarios);
    } catch (error) {
      console.error("Error al obtener datos:", error);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleCambiarClasificacion = useCallback(
    async (clienteId, nuevaClasificacion) => {
      const claseValida = normalizarClasificacion(nuevaClasificacion);
      try {
        await updateDoc(doc(db, "clientes", clienteId), {
          clasificacion: claseValida,
        });

        setClientes((prev) =>
          prev.map((c) =>
            c.id === clienteId ? { ...c, clasificacion: claseValida } : c
          )
        );
      } catch (error) {
        console.error("Error al actualizar clasificación:", error);
        alert("No se pudo actualizar la clasificación del cliente.");
      }
    },
    []
  );

  const ventasPorClienteMap = useMemo(() => {
    const mapa = {};
    ventas.forEach((v) => {
      const claveCliente = v.clienteId || v.idCliente;
      if (!claveCliente) return;
      if (!mapa[claveCliente]) mapa[claveCliente] = [];
      mapa[claveCliente].push(v);
    });
    return mapa;
  }, [ventas]);

  const clientesConCalculos = useMemo(() => {
    return clientes.map((c) => {
      const ventasDelCliente = ventasPorClienteMap[c.id] || [];
      const total = ventasDelCliente.length;
      const terminadas = ventasDelCliente.filter((v) => estaPagado(v)).length;
      const activas = total - terminadas;
      const ventaActiva = ventasDelCliente.find((v) => !estaPagado(v));
      const deudaTotal = ventasDelCliente.reduce(
        (acc, v) => acc + calcularSaldoVenta(v),
        0
      );

      return {
        ...c,
        clasificacion: normalizarClasificacion(c.clasificacion),
        ventasDelCliente,
        comprasPagadas: terminadas,
        comprasTotales: total,
        comprasActivas: activas,
        comprasTerminadas: terminadas,
        idVenta: ventaActiva ? ventaActiva.id : null,
        deudaTotal,
      };
    });
  }, [clientes, ventasPorClienteMap]);

  const contadoresClasificacion = useMemo(() => {
    const conteo = {
      todos: clientesConCalculos.length,
      "sin clasificar": 0,
      excelente: 0,
      pagador: 0,
      nuevo: 0,
      duro: 0,
      bloqueado: 0,
    };

    clientesConCalculos.forEach((c) => {
      const clase = normalizarClasificacion(c.clasificacion);
      conteo[clase] = (conteo[clase] || 0) + 1;
      if (esClienteBloqueado(c)) {
        conteo.bloqueado += 1;
      }
    });

    return conteo;
  }, [clientesConCalculos]);

  const cobrosDelMes = useMemo(() => {
    if (!ventas.length) return [];
    const hoy = new Date();
    const mesActual = hoy.getMonth();
    const anioActual = hoy.getFullYear();

    const itemsCobro = [];

    clientesConCalculos.forEach((cliente) => {
      if (esClienteBloqueado(cliente)) return;

      const claseCliente = normalizarClasificacion(cliente.clasificacion);
      const ventasPendientes = cliente.ventasDelCliente.filter((v) => !estaPagado(v));

      ventasPendientes.forEach((venta) => {
        const fechaBase = parsearFechaVentaSegura(venta);
        if (!fechaBase) return;

        const cuotasPagadas = obtenerCuotasPagadas(venta);
        const proximoVenc = new Date(fechaBase);
        proximoVenc.setMonth(proximoVenc.getMonth() + cuotasPagadas);

        const venceEsteMes =
          proximoVenc.getMonth() === mesActual &&
          proximoVenc.getFullYear() === anioActual;
        const estaAtrasado = proximoVenc < hoy;

        if (!venceEsteMes && !estaAtrasado) return;

        const diferenciaDias = Math.floor(
          (hoy - proximoVenc) / (1000 * 60 * 60 * 24)
        );
        const diasAtraso = diferenciaDias > 0 ? diferenciaDias : 0;

        const nombresProductos =
          venta.productos
            ?.map((p) => p.name || p.nombre || p.descripcion || p.titulo)
            .filter(Boolean)
            .join(", ") ||
          venta.producto ||
          "—";

        const claveVendedorRaw = (
          venta.vendedorReal ||
          venta.cargadoPor ||
          venta.vendedor ||
          ""
        )
          .toString()
          .trim();

        let nombreVendedor = "—";
        const claveLower = claveVendedorRaw.toLowerCase();

        if (claveVendedorRaw) {
          if (usuarios[claveVendedorRaw]) {
            nombreVendedor = usuarios[claveVendedorRaw];
          } else if (usuarios[claveLower]) {
            nombreVendedor = usuarios[claveLower];
          } else if (claveVendedorRaw.includes("@")) {
            const parteMail = claveVendedorRaw.split("@")[0];
            nombreVendedor =
              parteMail.charAt(0).toUpperCase() + parteMail.slice(1);
          } else {
            nombreVendedor = claveVendedorRaw;
          }
        }

        const quincena = resolverQuincena(cliente, venta, proximoVenc);
        const totalCuotasNum = Number(venta.cuotas || 0);
        const cuotaDebeNum =
          totalCuotasNum > 0
            ? Math.min(cuotasPagadas + 1, totalCuotasNum)
            : cuotasPagadas + 1;

        itemsCobro.push({
          idFila: `${cliente.id}-${venta.id}`,
          clienteId: cliente.id,
          nombre: cliente.nombre || "Sin nombre",
          dni: cliente.dni || "—",
          clasificacion: claseCliente,
          producto: nombresProductos,
          vendedor: nombreVendedor,
          proximoVencimiento: proximoVenc,
          cuotaDebe: cuotaDebeNum,
          totalCuotas: totalCuotasNum,
          valorCuota: parsearMontoSeguro(venta.valorCuota) || calcularSaldoVenta(venta),
          diasAtraso,
          pagoEsteMes: pagoEnMesActual(venta, hoy),
          quincena,
        });
      });
    });

    return itemsCobro.sort((a, b) => {
      if (a.proximoVencimiento && b.proximoVencimiento) {
        return a.proximoVencimiento - b.proximoVencimiento;
      }
      return b.diasAtraso - a.diasAtraso;
    });
  }, [clientesConCalculos, ventas, usuarios]);

  const cumpleChipClasificacion = useCallback(
    (item) => {
      if (chipActivo === "todos") return true;
      if (chipActivo === "bloqueado") return esClienteBloqueado(item);
      return normalizarClasificacion(item.clasificacion) === chipActivo;
    },
    [chipActivo]
  );

  const cobrosBaseTabla = useMemo(() => {
    const q = search.trim().toLowerCase();

    return cobrosDelMes.filter((item) => {
      const pasaBusqueda =
        !q ||
        (item.nombre || "").toLowerCase().includes(q) ||
        String(item.dni || "").toLowerCase().includes(q) ||
        (item.producto || "").toLowerCase().includes(q);

      const pasaChip = cumpleChipClasificacion(item);
      const pasaVendedor = !filtroVendedor || item.vendedor === filtroVendedor;
      const pasaQuincena = !filtroQuincena || item.quincena === filtroQuincena;

      return pasaBusqueda && pasaChip && pasaVendedor && pasaQuincena;
    });
  }, [cobrosDelMes, search, cumpleChipClasificacion, filtroVendedor, filtroQuincena]);

  const contadoresTablaPagoMes = useMemo(() => {
    let pagados = 0;
    let noPagados = 0;

    cobrosBaseTabla.forEach((item) => {
      if (item.pagoEsteMes) pagados += 1;
      else noPagados += 1;
    });

    return {
      todos: cobrosBaseTabla.length,
      pagados_mes: pagados,
      no_pagados_mes: noPagados,
    };
  }, [cobrosBaseTabla]);

  const cobrosFiltrados = useMemo(() => {
    return cobrosBaseTabla.filter((item) => {
      if (filtroTablaPagoMes === "pagados_mes") return item.pagoEsteMes;
      if (filtroTablaPagoMes === "no_pagados_mes") return !item.pagoEsteMes;
      return true;
    });
  }, [cobrosBaseTabla, filtroTablaPagoMes]);

  const cobrosPrimeraQuincena = useMemo(
    () => cobrosFiltrados.filter((c) => c.quincena === "primera"),
    [cobrosFiltrados]
  );

  const cobrosSegundaQuincena = useMemo(
    () => cobrosFiltrados.filter((c) => c.quincena === "segunda"),
    [cobrosFiltrados]
  );

  const clientesFiltrados = useMemo(() => {
    const q = search.trim().toLowerCase();

    return clientesConCalculos.filter((cli) => {
      const pasaBusqueda =
        !q ||
        (cli.nombre || "").toLowerCase().includes(q) ||
        String(cli.dni || "").toLowerCase().includes(q) ||
        (cli.direccion || "").toLowerCase().includes(q);

      const pasaChip = cumpleChipClasificacion(cli);

      if (!filtroVendedor) {
        return pasaBusqueda && pasaChip;
      }

      const vendedoresDelCliente = new Set();
      (cli.ventasDelCliente || []).forEach((v) => {
        const raw = (v.vendedorReal || v.cargadoPor || v.vendedor || "")
          .toString()
          .trim();
        const resuelto = usuarios[raw] || usuarios[raw.toLowerCase()] || raw;
        if (resuelto) vendedoresDelCliente.add(resuelto);
      });

      return pasaBusqueda && pasaChip && vendedoresDelCliente.has(filtroVendedor);
    });
  }, [clientesConCalculos, search, cumpleChipClasificacion, filtroVendedor, usuarios]);

  const clientesPaginados = useMemo(
    () => clientesFiltrados.slice(0, limiteVisibles),
    [clientesFiltrados, limiteVisibles]
  );

  useEffect(() => {
    const currentLoader = loaderRef.current;
    if (!currentLoader) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          setLimiteVisibles((prev) => prev + 12);
        }
      },
      { threshold: 0.1 }
    );

    observer.observe(currentLoader);
    return () => observer.unobserve(currentLoader);
  }, [clientesFiltrados.length]);

  const abrirClienteEnNuevaPestana = useCallback(
    (clienteId) => {
      const finDelDia = new Date();
      finDelDia.setHours(23, 59, 59, 999);

      const current = [...clientesReclamadosHoy];
      if (!current.includes(clienteId)) {
        current.push(clienteId);
        localStorage.setItem("clientesReclamadosHoy", JSON.stringify(current));
        setClientesReclamadosHoy(current);
      }
      localStorage.setItem("expiraVisita", String(finDelDia.getTime()));

      const url = `${window.location.origin}/clientes/${clienteId}`;
      window.open(url, "_blank", "noopener,noreferrer");
    },
    [clientesReclamadosHoy]
  );

  const handleSaveClient = async (data) => {
    try {
      const payload = {
        ...data,
        clasificacion: normalizarClasificacion(data.clasificacion),
      };

      if (payload.id) {
        await updateDoc(doc(db, "clientes", payload.id), payload);
      } else {
        await addDoc(collection(db, "clientes"), payload);
      }

      setIsModalOpen(false);
      setClientToEdit(null);
      fetchData();
    } catch (error) {
      console.error("Error al guardar cliente:", error);
    }
  };

  const renderFilasQuincena = (lista) => {
    if (!lista.length) {
      return (
        <tr>
          <td colSpan={6} style={{ textAlign: "center", padding: "16px", color: "#64748b" }}>
            Sin cobros en esta quincena con el filtro actual.
          </td>
        </tr>
      );
    }

    return lista.map((c) => (
      <tr key={c.idFila} className={styles.vencidosRow}>
        <td>
          {clientesReclamadosHoy.includes(c.clienteId) ? (
            <span className={styles.checked}>OK</span>
          ) : null}
        </td>
        <td
          className={styles.clickableCell}
          onDoubleClick={() => abrirClienteEnNuevaPestana(c.clienteId)}
        >
          <strong>{c.nombre}</strong>
          <div style={{ fontSize: "11px", color: "#64748b" }}>
            DNI {c.dni} · {c.producto}
          </div>
          {c.pagoEsteMes && (
            <span
              style={{
                marginTop: "4px",
                backgroundColor: "#dcfce7",
                color: "#166534",
                padding: "2px 6px",
                borderRadius: "10px",
                fontSize: "10px",
                fontWeight: "600",
                display: "inline-block",
              }}
            >
              Pago en el mes
            </span>
          )}
        </td>
        <td>
          <span className={styles.chipBadge}>{c.clasificacion.toUpperCase()}</span>
        </td>
        <td>
          {c.proximoVencimiento
            ? c.proximoVencimiento.toLocaleDateString("es-AR", {
                day: "2-digit",
                month: "2-digit",
              })
            : "—"}
        </td>
        <td>
          #{c.cuotaDebe}
          {c.totalCuotas > 0 ? `/${c.totalCuotas}` : ""} · $
          {Number(c.valorCuota || 0).toLocaleString("es-AR")}
        </td>
        <td
          className={`${styles.diasCell} ${
            c.diasAtraso > 60
              ? styles.red
              : c.diasAtraso > 30
              ? styles.orange
              : styles.yellow
          }`}
        >
          {c.diasAtraso}d
        </td>
      </tr>
    ));
  };

  return (
    <>
      <div className={styles.header}>
        <input
          type="text"
          placeholder="Buscar por nombre, DNI o dirección..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setLimiteVisibles(12);
          }}
          className={styles.searchInput}
        />

        <button
          type="button"
          className={styles.btnVerTodos}
          style={{ marginLeft: "10px", whiteSpace: "nowrap" }}
          onClick={() => setMostrarSorteo(true)}
        >
          Sorteo
        </button>

        <button
          className={styles.addClientBtn}
          onClick={() => {
            setClientToEdit(null);
            setIsModalOpen(true);
          }}
        >
          +
        </button>
      </div>

      {mostrarSorteo && (
        <ModalSorteoClientes
          clientes={clientesConCalculos}
          onClose={() => setMostrarSorteo(false)}
        />
      )}

      <div className={styles.chipsBar} role="tablist" aria-label="Clasificación de clientes">
        {CLASIFICACIONES.map((chip) => {
          const activo = chipActivo === chip.id;
          return (
            <button
              key={chip.id}
              type="button"
              onClick={() => {
                setChipActivo(chip.id);
                setLimiteVisibles(12);
              }}
              className={`${styles.filterChip} ${activo ? styles.chipActive : ""}`}
            >
              <span>{chip.label}</span>
              <span className={styles.chipCount}>
                {contadoresClasificacion[chip.id] ?? 0}
              </span>
            </button>
          );
        })}
      </div>

      <div className={styles.filterContainer}>
        <label>Vendedor: </label>
        <select
          value={filtroVendedor}
          onChange={(e) => {
            setFiltroVendedor(e.target.value);
            setLimiteVisibles(12);
          }}
        >
          <option value="">Todos</option>
          {Array.from(new Set(cobrosDelMes.map((c) => c.vendedor))).map(
            (v, i) => (
              <option key={i} value={v}>
                {v}
              </option>
            )
          )}
        </select>

        <label style={{ marginLeft: "16px" }}>Quincena: </label>
        <select
          value={filtroQuincena}
          onChange={(e) => setFiltroQuincena(e.target.value)}
        >
          <option value="">Ambas quincenas</option>
          <option value="primera">1ra Quincena (1 - 15)</option>
          <option value="segunda">2da Quincena (15 - 30/31)</option>
        </select>

        {(filtroVendedor || filtroQuincena || chipActivo !== "todos" || search) && (
          <button
            type="button"
            onClick={() => {
              setSearch("");
              setChipActivo("todos");
              setFiltroVendedor("");
              setFiltroQuincena("");
              setLimiteVisibles(12);
            }}
            className={styles.btnVerTodos}
            style={{ marginLeft: "12px" }}
          >
            Limpiar filtros
          </button>
        )}
      </div>

      <section className={styles.vencidosContainer}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "10px",
            marginBottom: "14px",
          }}
        >
          <h3 className={styles.vencidosTitle} style={{ margin: 0 }}>
            Cobros del Mes por Quincena ({cobrosFiltrados.length})
          </h3>

          <div
            className={styles.chipsBar}
            style={{ margin: 0 }}
            role="tablist"
            aria-label="Filtrar tabla por estado de pago este mes"
          >
            {FILTROS_TABLA_PAGO_MES.map((chip) => {
              const activo = filtroTablaPagoMes === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setFiltroTablaPagoMes(chip.id)}
                  className={`${styles.filterChip} ${activo ? styles.chipActive : ""}`}
                >
                  <span>{chip.label}</span>
                  <span className={styles.chipCount}>
                    {contadoresTablaPagoMes[chip.id] ?? 0}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className={styles.quincenasGrid}>
          <div className={styles.quincenaBox}>
            <h4 className={styles.quincenaHeader}>
              1ra Quincena (1 - 15) · {cobrosPrimeraQuincena.length}
            </h4>
            <div
              className={styles.tableScrollWrapper}
              style={{ maxHeight: "460px", overflowY: "auto" }}
            >
              <table className={styles.vencidosTable}>
                <thead>
                  <tr>
                    <th className={styles.checkColumn}>OK</th>
                    <th>Cliente</th>
                    <th>Clase</th>
                    <th>Venc.</th>
                    <th>Cuota / Valor</th>
                    <th>Atraso</th>
                  </tr>
                </thead>
                <tbody>{renderFilasQuincena(cobrosPrimeraQuincena)}</tbody>
              </table>
            </div>
          </div>

          <div className={styles.quincenaBox}>
            <h4 className={styles.quincenaHeader}>
              2da Quincena (15 - 30/31) · {cobrosSegundaQuincena.length}
            </h4>
            <div
              className={styles.tableScrollWrapper}
              style={{ maxHeight: "460px", overflowY: "auto" }}
            >
              <table className={styles.vencidosTable}>
                <thead>
                  <tr>
                    <th className={styles.checkColumn}>OK</th>
                    <th>Cliente</th>
                    <th>Clase</th>
                    <th>Venc.</th>
                    <th>Cuota / Valor</th>
                    <th>Atraso</th>
                  </tr>
                </thead>
                <tbody>{renderFilasQuincena(cobrosSegundaQuincena)}</tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      <div className={styles.grid}>
        {clientesPaginados.length > 0 ? (
          clientesPaginados.map((cli) => (
            <div
              key={cli.id}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                abrirClienteEnNuevaPestana(cli.id);
              }}
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  abrirClienteEnNuevaPestana(cli.id);
                }
              }}
            >
              <CardClient
                cliente={cli}
                resaltado={clientesReclamadosHoy.includes(cli.id)}
                onCambiarClasificacion={handleCambiarClasificacion}
                onEdit={(c) => {
                  setClientToEdit(c);
                  setIsModalOpen(true);
                }}
                onDelete={fetchData}
              />
            </div>
          ))
        ) : (
          <p className={styles.empty}>No se encontraron clientes</p>
        )}
      </div>

      <div
        ref={loaderRef}
        style={{ height: "40px", margin: "20px 0", textAlign: "center" }}
      >
        {limiteVisibles < clientesFiltrados.length && (
          <span style={{ color: "#666", fontSize: "14px" }}>
            Cargando más clientes...
          </span>
        )}
      </div>

      {isModalOpen && (
        <AddClient
          onClose={() => {
            setIsModalOpen(false);
            setClientToEdit(null);
          }}
          onSave={handleSaveClient}
          clientToEdit={clientToEdit}
        />
      )}
    </>
  );
}
