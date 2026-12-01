import { useState, useEffect } from "react";
import { storage, db, auth } from "../firebase/firebaseConfig";
import {
  collection,
  addDoc,
  serverTimestamp,
  getDoc,
  doc,
} from "firebase/firestore";
import { ref, uploadBytes, getDownloadURL } from "firebase/storage";
import styles from "../styles/AddProduct.module.css";

/* ================= DICCIONARIOS DE COLORES AMPLIADOS ================= */
const diccionarioColores = {
  verde: "#008000",
  "verde claro": "#90ee90",
  "verde oscuro": "#006400",
  esmeralda: "#50c878",
  lima: "#00ff00",
  rojo: "#ff0000",
  bordo: "#800000",
  bordó: "#800000",
  coral: "#ff7f50",
  salmon: "#fa8072",
  salmón: "#fa8072",
  azul: "#0000ff",
  celeste: "#87ceeb",
  turquesa: "#40e0d0",
  cian: "#00ffff",
  cyan: "#00ffff",
  amarillo: "#ffff00",
  naranja: "#ffa500",
  mostaza: "#ffdb58",
  oro: "#ffd700",
  dorado: "#ffd700",
  negro: "#000000",
  blanco: "#ffffff",
  "blanco perlado": "#f0ead6",
  gris: "#808080",
  "gris claro": "#d3d3d3",
  "gris oscuro": "#a9a9a9",
  plateado: "#c0c0c0",
  cromado: "#d8d8d8",
  rosa: "#ffc0cb",
  fucsia: "#ff00ff",
  magenta: "#ff00ff",
  violeta: "#8a2be2",
  lila: "#c8a2c8",
  purpura: "#800080",
  púrpura: "#800080",
  marron: "#a52a2a",
  marrón: "#a52a2a",
  beige: "#f5f5dc",
};

const diccionarioHexANombre = {
  "#008000": "Verde",
  "#90ee90": "Verde Claro",
  "#006400": "Verde Oscuro",
  "#50c878": "Esmeralda",
  "#00ff00": "Lima",
  "#ff0000": "Rojo",
  "#800000": "Bordó",
  "#ff7f50": "Coral",
  "#fa8072": "Salmón",
  "#0000ff": "Azul",
  "#87ceeb": "Celeste",
  "#40e0d0": "Turquesa",
  "#00ffff": "Cian",
  "#ffff00": "Amarillo",
  "#ffa500": "Naranja",
  "#ffdb58": "Mostaza",
  "#ffd700": "Dorado",
  "#000000": "Negro",
  "#ffffff": "Blanco",
  "#f0ead6": "Blanco Perlado",
  "#808080": "Gris",
  "#d3d3d3": "Gris Claro",
  "#a9a9a9": "Gris Oscuro",
  "#c0c0c0": "Plateado",
  "#d8d8d8": "Cromado",
  "#ffc0cb": "Rosa",
  "#ff00ff": "Magenta",
  "#8a2be2": "Violeta",
  "#c8a2c8": "Lila",
  "#800080": "Púrpura",
  "#a52a2a": "Marrón",
  "#f5f5dc": "Beige",
};

/* ================= CAMPOS PREDETERMINADOS POR CATEGORÍA ================= */
const fichasPorCategoria = {
  celulares: ["Marca", "Modelo", "Memoria RAM", "Almacenamiento", "Cámara Principal", "Batería"],
  "smart tv": ["Marca", "Modelo", "Pulgadas", "Resolución", "Smart TV", "Puertos HDMI"],
  bicicletas: ["Marca", "Modelo", "Rodado", "Material del cuadro", "Velocidades", "Frenos"],
  herramientas: ["Marca", "Modelo", "Potencia", "Alimentación", "Velocidad máxima"],
  heladeras: ["Marca", "Modelo", "Capacidad", "Eficiencia Energética", "Sistema de Frío"],
  cocinas: ["Marca", "Modelo", "Tipo de Alimentación", "Hornallas", "Horno con Luz"],
  colchones: ["Marca", "Modelo", "Medidas", "Densidad", "Firmeza"],
  default: ["Marca", "Modelo", "Material", "Garantía", "Origen"],
};

/* ================= UTILS ================= */
const formatText = (value) => {
  if (!value) return "";
  return value.charAt(0).toUpperCase() + value.slice(1).toLowerCase();
};

const hexToRgb = (hex) => {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return result
    ? {
        r: parseInt(result[1], 16),
        g: parseInt(result[2], 16),
        b: parseInt(result[3], 16),
      }
    : null;
};

const getDefaultFicha = (categoriaId) => {
  const catKey = categoriaId ? categoriaId.toLowerCase().trim() : "default";
  const keysPredeterminadas = fichasPorCategoria[catKey] || fichasPorCategoria["default"];
  return keysPredeterminadas.map((label) => ({ label, value: "" }));
};

const createEmptyColor = (nombreInicial = "", colorHexInicial = "#ffffff") => ({
  nombre: nombreInicial,
  colorHex: colorHexInicial,
  image: "",
  stock4320: 0,
  stock4034: 0,
  stock2440: 0,
});

const createEmptyModel = (categoriaId) => ({
  attr: "",
  price: "",
  esCombo: false,
  priceJuego: "",
  unidadesPorJuego: "",
  tieneFichaTecnica: false,
  image: "",
  stock4320: 0,
  stock4034: 0,
  stock2440: 0,
  fichaTecnica: getDefaultFicha(categoriaId),
  colores: [createEmptyColor("Blanco", "#ffffff")],
});

const parsearFichaTecnica = (fichaRaw, categoriaId) => {
  if (Array.isArray(fichaRaw)) {
    const mapeada = fichaRaw.map((item) => ({
      label: item.label || item.etiqueta || item.key || "",
      value: item.value || item.valor || "",
    }));
    if (mapeada.length > 0) return mapeada;
  } else if (fichaRaw && typeof fichaRaw === "object") {
    const entries = Object.entries(fichaRaw).map(([label, value]) => ({ label, value }));
    if (entries.length > 0) return entries;
  }
  return getDefaultFicha(categoriaId);
};

const fichaTieneDatosCargados = (fichaList) =>
  Array.isArray(fichaList) &&
  fichaList.some((item) => String(item.value || "").trim() !== "");

export default function AddProduct({ onClose, onSave, categoriaId, producto }) {
  const [name, setName] = useState(producto?.name || "");
  const [tag, setTag] = useState(producto?.tag || "");
  const [imageFile, setImageFile] = useState(null);
  const [loading, setLoading] = useState(false);

  // Claves de imagen: "model-{mIdx}" o "color-{mIdx}-{cIdx}"
  const [variantImages, setVariantImages] = useState({});

  const [modelos, setModelos] = useState(() => {
    if (producto?.variantes && producto.variantes.length > 0) {
      // Caso 1: Nueva estructura anidada (cada variante ya tiene array `colores`)
      const yaAnidada = producto.variantes.some((v) => Array.isArray(v.colores));
      if (yaAnidada) {
        return producto.variantes.map((v) => {
          const fichaParseada = parsearFichaTecnica(v.fichaTecnica, categoriaId);
          const tieneComboGuardado =
            Number(v.priceJuego || 0) > 0 && Number(v.unidadesPorJuego || 0) > 1;

          return {
            attr: v.modelo || v.attr || "",
            price: v.price ?? "",
            esCombo: tieneComboGuardado,
            priceJuego: tieneComboGuardado ? v.priceJuego : "",
            unidadesPorJuego: tieneComboGuardado ? v.unidadesPorJuego : "",
            tieneFichaTecnica: fichaTieneDatosCargados(fichaParseada),
            image: v.image || "",
            stock4320: Number(v.stock?.["Los Andes 4320"] ?? 0),
            stock4034: Number(v.stock?.["Los Andes 4034"] ?? 0),
            stock2440: Number(v.stock?.["Jofre 2440"] ?? v.stock?.["Mosconi"] ?? 0),
            fichaTecnica: fichaParseada,
            colores: Array.isArray(v.colores)
              ? v.colores.map((c) => ({
                  nombre: c.nombre || c.attr || "",
                  colorHex: c.colorHex || "#ffffff",
                  image: c.image || "",
                  stock4320: Number(c.stock?.["Los Andes 4320"] ?? 0),
                  stock4034: Number(c.stock?.["Los Andes 4034"] ?? 0),
                  stock2440: Number(c.stock?.["Jofre 2440"] ?? c.stock?.["Mosconi"] ?? 0),
                }))
              : [],
          };
        });
      }

      // Caso 2: Estructura plana anterior
      const planosModelos = producto.variantes.filter(
        (v) => (v.tipoVariante || (v.colorHex ? "color" : "modelo")) === "modelo"
      );
      const planosColores = producto.variantes.filter(
        (v) => (v.tipoVariante || (v.colorHex ? "color" : "modelo")) === "color"
      );

      if (planosModelos.length > 0) {
        return planosModelos.map((m) => {
          const nombreMod = m.modelo || m.attr || "";
          const fichaConValores = parsearFichaTecnica(m.fichaTecnica, categoriaId);

          const hijosDelModelo = planosColores.filter(
            (c) => (c.modelo || c.modeloPadre || "") === nombreMod
          );

          const coloresConvertidos = hijosDelModelo.map((c) => {
            const tieneValoresPropios = fichaTieneDatosCargados(c.fichaTecnica);
            const modeloSinValores = !fichaTieneDatosCargados(fichaConValores);
            if (tieneValoresPropios && modeloSinValores) {
              c.fichaTecnica.forEach((f, idx) => {
                if (fichaConValores[idx] && f.value) {
                  fichaConValores[idx].value = f.value;
                }
              });
            }

            return {
              nombre: c.attr || c.nombre || "",
              colorHex: c.colorHex || "#ffffff",
              image: c.image || "",
              stock4320: Number(c.stock?.["Los Andes 4320"] ?? 0),
              stock4034: Number(c.stock?.["Los Andes 4034"] ?? 0),
              stock2440: Number(c.stock?.["Jofre 2440"] ?? c.stock?.["Mosconi"] ?? 0),
            };
          });

          const tieneComboGuardado =
            Number(m.priceJuego || 0) > 0 && Number(m.unidadesPorJuego || 0) > 1;

          return {
            attr: nombreMod,
            price: m.price ?? "",
            esCombo: tieneComboGuardado,
            priceJuego: tieneComboGuardado ? m.priceJuego : "",
            unidadesPorJuego: tieneComboGuardado ? m.unidadesPorJuego : "",
            tieneFichaTecnica: fichaTieneDatosCargados(fichaConValores),
            image: m.image || "",
            stock4320: Number(m.stock?.["Los Andes 4320"] ?? 0),
            stock4034: Number(m.stock?.["Los Andes 4034"] ?? 0),
            stock2440: Number(m.stock?.["Jofre 2440"] ?? m.stock?.["Mosconi"] ?? 0),
            fichaTecnica: fichaConValores,
            colores: coloresConvertidos,
          };
        });
      }
    }

    return [createEmptyModel(categoriaId)];
  });

  useEffect(() => {
    const handleEsc = (e) => e.key === "Escape" && onClose?.();
    window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, [onClose]);

  const handleAddModel = () => {
    setModelos((prev) => [...prev, createEmptyModel(categoriaId)]);
  };

  const handleRemoveModel = (mIdx) => {
    if (modelos.length === 1) {
      alert("El producto debe tener al menos un modelo.");
      return;
    }
    setModelos((prev) => prev.filter((_, idx) => idx !== mIdx));
  };

  const handleModelChange = (mIdx, field, value) => {
    setModelos((prev) => {
      const copia = [...prev];
      const modeloActual = { ...copia[mIdx], [field]: value };

      if (field === "esCombo" && !value) {
        modeloActual.priceJuego = "";
        modeloActual.unidadesPorJuego = "";
      }

      if (
        field === "tieneFichaTecnica" &&
        value &&
        (!modeloActual.fichaTecnica || modeloActual.fichaTecnica.length === 0)
      ) {
        modeloActual.fichaTecnica = getDefaultFicha(categoriaId);
      }

      copia[mIdx] = modeloActual;
      return copia;
    });
  };

  const handleAddFichaRow = (mIdx) => {
    setModelos((prev) => {
      const copia = [...prev];
      const fichaActual = [...(copia[mIdx].fichaTecnica || [])];
      fichaActual.push({ label: "", value: "" });
      copia[mIdx] = { ...copia[mIdx], fichaTecnica: fichaActual };
      return copia;
    });
  };

  const handleRemoveFichaRow = (mIdx, fIdx) => {
    setModelos((prev) => {
      const copia = [...prev];
      const fichaFiltrada = (copia[mIdx].fichaTecnica || []).filter((_, idx) => idx !== fIdx);
      copia[mIdx] = { ...copia[mIdx], fichaTecnica: fichaFiltrada };
      return copia;
    });
  };

  const handleFichaChange = (mIdx, fIdx, field, value) => {
    setModelos((prev) => {
      const copia = [...prev];
      const fichaCopia = [...(copia[mIdx].fichaTecnica || [])];
      fichaCopia[fIdx] = { ...fichaCopia[fIdx], [field]: value };
      copia[mIdx] = { ...copia[mIdx], fichaTecnica: fichaCopia };
      return copia;
    });
  };

  const handleAddColorToModel = (mIdx) => {
    setModelos((prev) => {
      const copia = [...prev];
      const coloresActuales = [...(copia[mIdx].colores || [])];
      coloresActuales.push(createEmptyColor("Blanco", "#ffffff"));
      copia[mIdx] = { ...copia[mIdx], colores: coloresActuales };
      return copia;
    });
  };

  const handleRemoveColorFromModel = (mIdx, cIdx) => {
    setModelos((prev) => {
      const copia = [...prev];
      const coloresFiltrados = (copia[mIdx].colores || []).filter((_, idx) => idx !== cIdx);
      copia[mIdx] = { ...copia[mIdx], colores: coloresFiltrados };
      return copia;
    });
  };

  const handleColorChange = (mIdx, cIdx, field, value) => {
    setModelos((prev) => {
      const copia = [...prev];
      const coloresCopia = [...(copia[mIdx].colores || [])];
      const colorActual = { ...coloresCopia[cIdx], [field]: value };

      if (field === "nombre") {
        const colorBuscado = String(value || "").trim().toLowerCase();
        if (diccionarioColores[colorBuscado]) {
          colorActual.colorHex = diccionarioColores[colorBuscado];
        }
      }

      if (field === "colorHex") {
        const targetRgb = hexToRgb(value);
        if (targetRgb) {
          let minDistance = Infinity;
          let closestName = colorActual.nombre;

          for (const [hex, nombreColor] of Object.entries(diccionarioHexANombre)) {
            const rgb = hexToRgb(hex);
            if (rgb) {
              const distance =
                Math.pow(targetRgb.r - rgb.r, 2) +
                Math.pow(targetRgb.g - rgb.g, 2) +
                Math.pow(targetRgb.b - rgb.b, 2);
              if (distance < minDistance) {
                minDistance = distance;
                closestName = nombreColor;
              }
            }
          }
          colorActual.nombre = closestName;
        }
      }

      coloresCopia[cIdx] = colorActual;
      copia[mIdx] = { ...copia[mIdx], colores: coloresCopia };
      return copia;
    });
  };

  const handleRemoveColorImage = (mIdx, cIdx) => {
    const key = `color-${mIdx}-${cIdx}`;
    if (variantImages[key]) {
      const nextImgs = { ...variantImages };
      delete nextImgs[key];
      setVariantImages(nextImgs);
    }
    setModelos((prev) => {
      const copia = [...prev];
      const coloresCopia = [...(copia[mIdx].colores || [])];
      coloresCopia[cIdx] = { ...coloresCopia[cIdx], image: "" };
      copia[mIdx] = { ...copia[mIdx], colores: coloresCopia };
      return copia;
    });
  };

  const sendNotification = async (detail) => {
    const user = auth.currentUser;
    if (!user) return;
    try {
      const userDoc = await getDoc(doc(db, "usuarios", user.uid));
      const userName = userDoc.exists() ? userDoc.data().nombre : "Desconocido";
      await addDoc(collection(db, "notificaciones"), {
        userId: user.uid,
        userName,
        userEmail: user.email,
        action: producto ? "editó producto" : "creó producto",
        detail,
        timestamp: serverTimestamp(),
      });
    } catch (err) {
      // Silencioso si falla notificación
    }
  };

  const handleSubmit = async () => {
    const hayModeloSinNombreOPrecio = modelos.some(
      (m) =>
        String(m.attr || "").trim() === "" ||
        m.price === "" ||
        m.price === null ||
        Number.isNaN(Number(m.price))
    );

    const hayComboIncompleto = modelos.some(
      (m) =>
        m.esCombo &&
        (Number(m.priceJuego || 0) <= 0 || Number(m.unidadesPorJuego || 0) <= 1)
    );

    const hayColorSinNombre = modelos.some((m) =>
      (m.colores || []).some((c) => String(c.nombre || "").trim() === "")
    );

    if (!String(name || "").trim() || hayModeloSinNombreOPrecio || hayColorSinNombre) {
      alert(
        "Completá el nombre del producto, el nombre y precio de cada modelo, y el nombre de cada color."
      );
      return;
    }

    if (hayComboIncompleto) {
      alert(
        "Si marcaste venta en combo/juego, completá el precio del combo y una cantidad mayor a 1 unidad."
      );
      return;
    }

    try {
      setLoading(true);
      let imageURL = producto?.image || "";

      if (imageFile) {
        const fileName = `${Date.now()}-${imageFile.name}`;
        const storageRef = ref(storage, `products/${fileName}`);
        await uploadBytes(storageRef, imageFile);
        imageURL = await getDownloadURL(storageRef);
      }

      const variantesProcesadas = await Promise.all(
        modelos.map(async (m, mIdx) => {
          let modelImageURL = m.image || "";
          const modelKey = `model-${mIdx}`;
          if (variantImages[modelKey]) {
            const fileName = `${Date.now()}-${variantImages[modelKey].name}`;
            const storageRef = ref(storage, `variants/${fileName}`);
            await uploadBytes(storageRef, variantImages[modelKey]);
            modelImageURL = await getDownloadURL(storageRef);
          }

          const fichaTecnicaLimpia = m.tieneFichaTecnica
            ? (m.fichaTecnica || [])
                .filter(
                  (item) =>
                    String(item.label || "").trim() !== "" &&
                    String(item.value || "").trim() !== ""
                )
                .map((item) => ({
                  label: String(item.label || "").trim(),
                  value: String(item.value || "").trim(),
                }))
            : [];

          const origenColores =
            Array.isArray(m.colores) && m.colores.length > 0
              ? m.colores
              : [
                  {
                    nombre: "Blanco",
                    colorHex: "#ffffff",
                    image: "",
                    stock4320: m.stock4320,
                    stock4034: m.stock4034,
                    stock2440: m.stock2440,
                  },
                ];

          const coloresProcesados = await Promise.all(
            origenColores.map(async (c, cIdx) => {
              let colorImageURL = c.image || "";
              const colorKey = `color-${mIdx}-${cIdx}`;
              if (variantImages[colorKey]) {
                const fileName = `${Date.now()}-${variantImages[colorKey].name}`;
                const storageRef = ref(storage, `variants/${fileName}`);
                await uploadBytes(storageRef, variantImages[colorKey]);
                colorImageURL = await getDownloadURL(storageRef);
              }

              return {
                nombre: String(c.nombre || "").trim(),
                colorHex: c.colorHex || "",
                image: colorImageURL,
                stock: {
                  "Los Andes 4320": Number(c.stock4320) || 0,
                  "Los Andes 4034": Number(c.stock4034) || 0,
                  "Jofre 2440": Number(c.stock2440) || 0,
                },
              };
            })
          );

          const modeloLimpio = String(m.attr || "").trim();

          return {
            modelo: modeloLimpio,
            price: Number(m.price),
            priceJuego: m.esCombo ? Number(m.priceJuego) : null,
            unidadesPorJuego: m.esCombo ? Number(m.unidadesPorJuego) : null,
            image: modelImageURL,
            fichaTecnica: fichaTecnicaLimpia,
            colores: coloresProcesados,
          };
        })
      );

      const nuevoProducto = {
        name: String(name || "").trim(),
        tag: String(tag || "").trim(),
        type: "product",
        image: imageURL,
        variantes: variantesProcesadas,
      };
      if (!producto) {
        nuevoProducto.createdAt = serverTimestamp();
      }

      await onSave(nuevoProducto);

      if (producto && producto.name !== name) {
        await sendNotification({
          tipo: "nombre",
          producto: producto.name,
          antes: producto.name,
          despues: name,
        });
      } else if (!producto) {
        await sendNotification({
          tipo: "nombre",
          producto: name,
          antes: "",
          despues: name,
        });
      }
      onClose?.();
    } catch (error) {
      console.error(error);
      alert("Ocurrió un error al guardar. Revisá la consola.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={styles.overlay} onClick={onClose}>
      <form
        className={styles.productForm}
        onSubmit={(e) => {
          e.preventDefault();
          handleSubmit();
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <button type="button" className={styles.closeButton} onClick={onClose}>
          ×
        </button>

        <h2>{producto ? "Editar producto" : "Nuevo producto"}</h2>

        <div className={styles.headerInputs}>
          <label>
            Nombre del producto
            <input
              type="text"
              value={name}
              onChange={(e) => setName(formatText(e.target.value))}
            />
          </label>
          <label>
            Badge (Etiqueta principal)
            <input
              type="text"
              value={tag}
              onChange={(e) => setTag(formatText(e.target.value))}
            />
          </label>
          <label>
            Imagen principal general del producto
            <input
              type="file"
              accept="image/*"
              onChange={(e) => setImageFile(e.target.files?.[0] || null)}
            />
          </label>
          {producto?.image && !imageFile && (
            <img src={producto.image} alt="Principal" style={{ width: 80, borderRadius: 6 }} />
          )}
        </div>

        <fieldset className={styles.treeFieldset}>
          <legend>Modelos, Opciones y Colores</legend>

          {modelos.map((modelo, mIdx) => (
            <div key={mIdx} className={styles.variantRow}>
              <div className={styles.variantModelo}>
                <div className={styles.cardHeader}>
                  <h4>Modelo #{mIdx + 1}</h4>
                </div>

                <label>
                  Nombre del Modelo
                  <input
                    type="text"
                    value={modelo.attr}
                    onChange={(e) => handleModelChange(mIdx, "attr", e.target.value)}
                    placeholder="Ej: Hitachi 2600w / Silla Lucy / Termo 1L"
                  />
                </label>

                <label>
                  Subir foto de este modelo
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) =>
                      setVariantImages({
                        ...variantImages,
                        [`model-${mIdx}`]: e.target.files?.[0] || null,
                      })
                    }
                  />
                </label>
                {modelo.image && (
                  <img src={modelo.image} alt={modelo.attr} className={styles.previewImg} />
                )}

                <label>
                  Precio unidad
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={modelo.price}
                    onChange={(e) => handleModelChange(mIdx, "price", e.target.value)}
                    onWheel={(e) => e.target.blur()}
                  />
                </label>

                {/* CHECK: VENTA EN COMBO / JUEGO */}
                <label
                  style={{
                    display: "flex",
                    flexDirection: "row",
                    alignItems: "center",
                    gap: "8px",
                    marginTop: "10px",
                    padding: "8px 10px",
                    borderRadius: "6px",
                    border: "1px solid #cbd5e1",
                    backgroundColor: modelo.esCombo ? "#eff6ff" : "#f8fafc",
                    cursor: "pointer",
                    fontSize: "0.85rem",
                    fontWeight: "600",
                    color: "#1e293b",
                    textTransform: "none",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={Boolean(modelo.esCombo)}
                    onChange={(e) => handleModelChange(mIdx, "esCombo", e.target.checked)}
                    style={{ width: "16px", height: "16px", margin: 0 }}
                  />
                  <span>También se vende en combo / juego (ej: juego x6)</span>
                </label>

                {modelo.esCombo && (
                  <div
                    style={{
                      marginTop: "8px",
                      padding: "10px",
                      borderRadius: "6px",
                      border: "1px solid #bfdbfe",
                      backgroundColor: "#f0f9ff",
                    }}
                  >
                    <div className={styles.grid2Cols}>
                      <label>
                        Precio combo / juego
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={modelo.priceJuego}
                          onChange={(e) => handleModelChange(mIdx, "priceJuego", e.target.value)}
                          onWheel={(e) => e.target.blur()}
                          placeholder="Ej: 180000"
                        />
                      </label>
                      <label>
                        Unidades por combo
                        <input
                          type="number"
                          min="2"
                          step="1"
                          value={modelo.unidadesPorJuego}
                          onChange={(e) =>
                            handleModelChange(mIdx, "unidadesPorJuego", e.target.value)
                          }
                          onWheel={(e) => e.target.blur()}
                          placeholder="Ej: 6"
                        />
                      </label>
                    </div>
                  </div>
                )}

                {(!modelo.colores || modelo.colores.length === 0) && (
                  <div style={{ marginTop: "12px" }}>
                    <span
                      style={{
                        fontSize: "0.85rem",
                        fontWeight: "600",
                        color: "#475569",
                        display: "block",
                        marginBottom: "6px",
                      }}
                    >
                      Stock sucursales (si no agregás colores)
                    </span>
                    <div className={styles.grid3Cols}>
                      <label>
                        Stk 4320
                        <input
                          type="number"
                          min="0"
                          value={modelo.stock4320}
                          onChange={(e) => handleModelChange(mIdx, "stock4320", e.target.value)}
                          onWheel={(e) => e.target.blur()}
                        />
                      </label>
                      <label>
                        Stk 4034
                        <input
                          type="number"
                          min="0"
                          value={modelo.stock4034}
                          onChange={(e) => handleModelChange(mIdx, "stock4034", e.target.value)}
                          onWheel={(e) => e.target.blur()}
                        />
                      </label>
                      <label>
                        Stk 2440
                        <input
                          type="number"
                          min="0"
                          value={modelo.stock2440}
                          onChange={(e) => handleModelChange(mIdx, "stock2440", e.target.value)}
                          onWheel={(e) => e.target.blur()}
                        />
                      </label>
                    </div>
                  </div>
                )}

                {/* CHECK: LLEVA FICHA TÉCNICA */}
                <label
                  style={{
                    display: "flex",
                    flexDirection: "row",
                    alignItems: "center",
                    gap: "8px",
                    marginTop: "12px",
                    padding: "8px 10px",
                    borderRadius: "6px",
                    border: "1px solid #cbd5e1",
                    backgroundColor: modelo.tieneFichaTecnica ? "#f0fdf4" : "#f8fafc",
                    cursor: "pointer",
                    fontSize: "0.85rem",
                    fontWeight: "600",
                    color: "#1e293b",
                    textTransform: "none",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={Boolean(modelo.tieneFichaTecnica)}
                    onChange={(e) =>
                      handleModelChange(mIdx, "tieneFichaTecnica", e.target.checked)
                    }
                    style={{ width: "16px", height: "16px", margin: 0 }}
                  />
                  <span>Lleva ficha técnica</span>
                </label>

                {modelo.tieneFichaTecnica && (
                  <fieldset
                    style={{
                      marginTop: "8px",
                      padding: "10px",
                      borderRadius: "6px",
                      border: "1px dashed #cbd5e1",
                      background: "#f8fafc",
                    }}
                  >
                    <legend style={{ fontSize: "0.8rem", fontWeight: "600", color: "#475569" }}>
                      Ficha Técnica del Modelo
                    </legend>

                    {modelo.fichaTecnica?.map((item, fIdx) => (
                      <div
                        key={fIdx}
                        style={{
                          display: "flex",
                          gap: "6px",
                          marginBottom: "6px",
                          alignItems: "center",
                        }}
                      >
                        <input
                          type="text"
                          placeholder="Característica"
                          value={item.label}
                          onChange={(e) => handleFichaChange(mIdx, fIdx, "label", e.target.value)}
                          style={{
                            flex: 1,
                            padding: "4px 6px",
                            borderRadius: "4px",
                            border: "1px solid #cbd5e1",
                            fontSize: "0.8rem",
                          }}
                        />
                        <input
                          type="text"
                          placeholder="Valor"
                          value={item.value}
                          onChange={(e) => handleFichaChange(mIdx, fIdx, "value", e.target.value)}
                          style={{
                            flex: 1,
                            padding: "4px 6px",
                            borderRadius: "4px",
                            border: "1px solid #cbd5e1",
                            fontSize: "0.8rem",
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => handleRemoveFichaRow(mIdx, fIdx)}
                          style={{
                            background: "#fee2e2",
                            color: "#ef4444",
                            border: "1px solid #fca5a5",
                            borderRadius: "4px",
                            padding: "4px 8px",
                            cursor: "pointer",
                            fontSize: "0.8rem",
                          }}
                        >
                          ✕
                        </button>
                      </div>
                    ))}

                    <button
                      type="button"
                      onClick={() => handleAddFichaRow(mIdx)}
                      style={{
                        marginTop: "4px",
                        padding: "4px 8px",
                        background: "#f1f5f9",
                        border: "1px solid #cbd5e1",
                        borderRadius: "4px",
                        fontSize: "0.75rem",
                        fontWeight: "600",
                        cursor: "pointer",
                        color: "#334155",
                      }}
                    >
                      + Agregar Ficha Técnica
                    </button>
                  </fieldset>
                )}

                <div className={styles.variantActions} style={{ marginTop: "15px" }}>
                  <button
                    type="button"
                    onClick={() => handleAddColorToModel(mIdx)}
                    className={styles.btnAddColor}
                  >
                    + Agregar Color
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveModel(mIdx)}
                    className={styles.btnRemoveVariant}
                  >
                    Borrar Modelo
                  </button>
                </div>
              </div>

              {modelo.colores && modelo.colores.length > 0 && (
                <div className={styles.coloresScroll}>
                  {modelo.colores.map((color, cIdx) => {
                    const colorKey = `color-${mIdx}-${cIdx}`;
                    const hasImage = !!variantImages[colorKey] || !!color.image;

                    return (
                      <div key={cIdx} className={styles.variantColorMini}>
                        <div className={styles.cardHeaderColor}>
                          <h4>Color #{cIdx + 1}</h4>
                        </div>

                        <label>
                          Nombre Color (Ej: Blanco)
                          <input
                            type="text"
                            value={color.nombre}
                            onChange={(e) =>
                              handleColorChange(mIdx, cIdx, "nombre", formatText(e.target.value))
                            }
                            placeholder="Ej: Blanco"
                          />
                        </label>

                        <label>
                          Subir imagen del color
                          <input
                            type="file"
                            accept="image/*"
                            onChange={(e) =>
                              setVariantImages({
                                ...variantImages,
                                [colorKey]: e.target.files?.[0] || null,
                              })
                            }
                          />
                        </label>

                        {hasImage ? (
                          <div
                            style={{
                              display: "flex",
                              flexDirection: "column",
                              alignItems: "flex-start",
                              margin: "10px 0",
                            }}
                          >
                            {color.image && !variantImages[colorKey] && (
                              <img
                                src={color.image}
                                alt={color.nombre}
                                className={styles.previewImg}
                                style={{
                                  width: "60px",
                                  borderRadius: "4px",
                                  border: "1px solid #ddd",
                                }}
                              />
                            )}
                            {variantImages[colorKey] && (
                              <span
                                style={{
                                  fontSize: "0.85rem",
                                  color: "#16a34a",
                                  fontWeight: "bold",
                                }}
                              >
                                ✅ Imagen nueva lista para subir
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => handleRemoveColorImage(mIdx, cIdx)}
                              style={{
                                marginTop: "5px",
                                fontSize: "0.75rem",
                                cursor: "pointer",
                                padding: "4px 8px",
                                borderRadius: "4px",
                                border: "1px solid #ef4444",
                                color: "#ef4444",
                                background: "#fef2f2",
                              }}
                            >
                              🗑️ Quitar imagen y usar color
                            </button>
                          </div>
                        ) : (
                          <label>
                            Tono Visual
                            <input
                              type="color"
                              value={color.colorHex || "#ffffff"}
                              onChange={(e) =>
                                handleColorChange(mIdx, cIdx, "colorHex", e.target.value)
                              }
                              className={styles.colorInput}
                            />
                          </label>
                        )}

                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            margin: "15px 0 5px 0",
                          }}
                        >
                          <span style={{ fontSize: "0.85rem", fontWeight: "600", color: "#475569" }}>
                            Stock sucursales
                          </span>
                        </div>

                        <div className={styles.grid3Cols}>
                          <label>
                            Stk 4320
                            <input
                              type="number"
                              min="0"
                              value={color.stock4320}
                              onChange={(e) =>
                                handleColorChange(mIdx, cIdx, "stock4320", e.target.value)
                              }
                              onWheel={(e) => e.target.blur()}
                            />
                          </label>
                          <label>
                            Stk 4034
                            <input
                              type="number"
                              min="0"
                              value={color.stock4034}
                              onChange={(e) =>
                                handleColorChange(mIdx, cIdx, "stock4034", e.target.value)
                              }
                              onWheel={(e) => e.target.blur()}
                            />
                          </label>
                          <label>
                            Stk 2440
                            <input
                              type="number"
                              min="0"
                              value={color.stock2440}
                              onChange={(e) =>
                                handleColorChange(mIdx, cIdx, "stock2440", e.target.value)
                              }
                              onWheel={(e) => e.target.blur()}
                            />
                          </label>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleRemoveColorFromModel(mIdx, cIdx)}
                          className={styles.btnRemoveVariantMini}
                        >
                          Eliminar Color
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ))}

          <button type="button" onClick={handleAddModel} className={styles.btnAddModel}>
            + Agregar Otro Modelo Base
          </button>
        </fieldset>

        <div className={styles.formActions}>
          <button type="button" onClick={onClose} className={styles.btnCancel}>
            Cancelar
          </button>
          <button type="submit" disabled={loading} className={styles.btnSubmit}>
            {loading ? "Guardando..." : "Guardar Producto"}
          </button>
        </div>
      </form>
    </div>
  );
}