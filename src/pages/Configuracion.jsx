import React, { useEffect, useState } from "react";
import {
  updatePassword,
  EmailAuthProvider,
  reauthenticateWithCredential,
} from "firebase/auth";
import {
  doc,
  getDoc,
  updateDoc,
  collection,
  getDocs,
} from "firebase/firestore";
import { ref, uploadBytes, getDownloadURL } from "firebase/storage";
import * as XLSX from "xlsx";
import { auth, db, storage } from "../firebase/firebaseConfig";
import styles from "../styles/Configuracion.module.css";
import { Loader } from "../components/Loader";

const COLECCIONES_CATEGORIAS = ["categorias", "categories", "rubros"];
const COLECCIONES_PRODUCTOS = ["productos", "products", "items", "catalogo"];

const CLAVES_PRECIO = [
  "price",
  "precio",
  "preciocontado",
  "precio_contado",
  "contado",
  "preciolista",
  "precio_lista",
  "precioefectivo",
  "precio_efectivo",
  "precioventa",
  "precio_venta",
  "preciofinal",
  "precio_final",
  "pricejuego",
  "price_juego",
  "importe",
];

const CLAVES_IGNORAR = new Set([
  "id",
  "categoriaid",
  "idcategoria",
  "createdat",
  "updatedat",
  "colorhex",
  "stock",
  "unidadesporjuego",
  "cuotas",
]);

const redondearCien = (valor) => Math.round(valor / 100) * 100;

const parsearNumero = (raw) => {
  if (raw === undefined || raw === null || raw === "") return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  const limpio = String(raw)
    .replace(/\s+/g, "")
    .replace(/\.(?=\d{3}(\D|$))/g, "")
    .replace(",", ".")
    .replace(/[^\d.-]/g, "");
  const num = Number(limpio);
  return Number.isFinite(num) ? num : null;
};

const esUrlImagenValida = (val) => {
  if (typeof val !== "string") return false;
  const s = val.trim();
  return s.startsWith("http://") || s.startsWith("https://");
};

const buscarPrecioRecursivo = (nodo, profundidad = 0, visitados = new Set()) => {
  if (!nodo || typeof nodo !== "object" || profundidad > 5) return null;
  if (visitados.has(nodo)) return null;
  visitados.add(nodo);

  if (Array.isArray(nodo)) {
    for (const item of nodo) {
      const encontrado = buscarPrecioRecursivo(item, profundidad + 1, visitados);
      if (encontrado !== null && encontrado > 0) return encontrado;
    }
    return null;
  }

  for (const [clave, valor] of Object.entries(nodo)) {
    const k = String(clave).toLowerCase();
    if (CLAVES_IGNORAR.has(k)) continue;
    if (CLAVES_PRECIO.includes(k)) {
      const num = parsearNumero(valor);
      if (num !== null && num > 0) return num;
    }
  }

  for (const [clave, valor] of Object.entries(nodo)) {
    const k = String(clave).toLowerCase();
    if (CLAVES_IGNORAR.has(k)) continue;
    if (valor && typeof valor === "object") {
      const encontrado = buscarPrecioRecursivo(valor, profundidad + 1, visitados);
      if (encontrado !== null && encontrado > 0) return encontrado;
    }
  }

  return null;
};

const buscarImagenRecursiva = (nodo, profundidad = 0, visitados = new Set()) => {
  if (!nodo || typeof nodo !== "object" || profundidad > 6) return "";
  if (visitados.has(nodo)) return "";
  visitados.add(nodo);

  if (Array.isArray(nodo)) {
    for (const item of nodo) {
      const encontrada = buscarImagenRecursiva(item, profundidad + 1, visitados);
      if (encontrada) return encontrada;
    }
    return "";
  }

  const clavesImagen = [
    "image",
    "imagenurl",
    "imagen",
    "fotourl",
    "img",
    "imageurl",
    "urlimagen",
    "url",
    "thumb",
    "thumbnail",
  ];

  for (const [clave, valor] of Object.entries(nodo)) {
    const k = String(clave).toLowerCase();
    if (clavesImagen.includes(k) && esUrlImagenValida(valor)) {
      return valor.trim();
    }
  }

  for (const [, valor] of Object.entries(nodo)) {
    if (valor && typeof valor === "object") {
      const encontrada = buscarImagenRecursiva(valor, profundidad + 1, visitados);
      if (encontrada) return encontrada;
    }
  }

  return "";
};

const extraerImagenCategoria = (data = {}) => {
  const candidatos = [
    data.imagenUrl,
    data.imagen,
    data.fotoUrl,
    data.image,
    data.img,
    data.imageUrl,
    data.urlImagen,
    data.url,
    Array.isArray(data.imagenes) ? data.imagenes[0] : "",
    Array.isArray(data.images) ? data.images[0] : "",
    Array.isArray(data.fotos) ? data.fotos[0] : "",
  ];
  const encontrada = candidatos.find((v) => esUrlImagenValida(v));
  return encontrada ? encontrada.trim() : buscarImagenRecursiva(data);
};

const extraerPrecioContado = (data = {}) => {
  const variantes = Array.isArray(data.variantes) ? data.variantes : [];

  for (const v of variantes) {
    if (!v || typeof v !== "object") continue;
    const ft = v.fichaTecnica;
    const fichas = Array.isArray(ft)
      ? ft
      : ft && typeof ft === "object"
        ? [ft]
        : [];

    for (const f of fichas) {
      if (!f || typeof f !== "object") continue;
      const p = parsearNumero(
        f.price ?? f.precio ?? f.priceJuego ?? f.precioContado ?? f.precioLista
      );
      if (p !== null && p > 0) {
        return redondearCien(p);
      }
    }
  }

  const candidatos = [
    data.price,
    data.precio,
    data.precioContado,
    data.contado,
    data.precioVenta,
    data.precioLista,
    data.precioFinal,
    data.valor,
    data.precios?.contado,
    data.precios?.lista,
    data.precios?.venta,
  ];

  for (const raw of candidatos) {
    const p = parsearNumero(raw);
    if (p !== null && p > 0) {
      return redondearCien(p);
    }
  }

  const recursivo = buscarPrecioRecursivo(data);
  if (recursivo !== null && recursivo > 0) {
    return redondearCien(recursivo);
  }

  return 0;
};

const extraerImagenProducto = (data = {}) => {
  const candidatosRaiz = [
    data.image,
    data.imagenUrl,
    data.imagen,
    data.fotoUrl,
    data.img,
    data.imageUrl,
    data.urlImagen,
    data.url,
    Array.isArray(data.imagenes) ? data.imagenes.find(esUrlImagenValida) : "",
    Array.isArray(data.images) ? data.images.find(esUrlImagenValida) : "",
    Array.isArray(data.fotos) ? data.fotos.find(esUrlImagenValida) : "",
  ];

  const directa = candidatosRaiz.find((v) => esUrlImagenValida(v));
  if (directa) return directa.trim();

  const variantes = Array.isArray(data.variantes) ? data.variantes : [];
  for (const v of variantes) {
    if (!v || typeof v !== "object") continue;

    if (esUrlImagenValida(v.image)) return v.image.trim();
    if (esUrlImagenValida(v.imagenUrl)) return v.imagenUrl.trim();

    const ft = v.fichaTecnica;
    const fichas = Array.isArray(ft)
      ? ft
      : ft && typeof ft === "object"
        ? [ft]
        : [];
    for (const f of fichas) {
      if (!f || typeof f !== "object") continue;
      const imgF = [f.image, f.imagenUrl, f.imagen, f.fotoUrl].find(
        esUrlImagenValida
      );
      if (imgF) return imgF.trim();
    }

    const colores = Array.isArray(v.colores) ? v.colores : [];
    for (const c of colores) {
      if (!c || typeof c !== "object") continue;
      const imgC = [c.image, c.imagenUrl, c.imagen, c.fotoUrl].find(
        esUrlImagenValida
      );
      if (imgC) return imgC.trim();
    }
  }

  return buscarImagenRecursiva(data);
};

const leerPrimeraColeccionConDatos = async (candidatas) => {
  let ultimoError = null;

  for (const nombreCol of candidatas) {
    try {
      const snap = await getDocs(collection(db, nombreCol));
      if (!snap.empty) {
        return { nombreCol, docs: snap.docs };
      }
    } catch (err) {
      ultimoError = err;
    }
  }

  if (ultimoError) throw ultimoError;
  return { nombreCol: candidatas[0], docs: [] };
};

const Configuracion = () => {
  const user = auth.currentUser;

  const [nombre, setNombre] = useState("");
  const [rol, setRol] = useState("");
  const [fotoUrl, setFotoUrl] = useState("");
  const [fotoFile, setFotoFile] = useState(null);

  const [passwordActual, setPasswordActual] = useState("");
  const [passwordNueva, setPasswordNueva] = useState("");

  const [mensaje, setMensaje] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [exportando, setExportando] = useState(false);

  /* ===== TRAER DATOS DEL USUARIO ===== */
  useEffect(() => {
    if (!user) return;

    const fetchUserData = async () => {
      try {
        const refUser = doc(db, "usuarios", user.uid);
        const snap = await getDoc(refUser);

        if (snap.exists()) {
          const data = snap.data();
          setNombre(data.nombre || "");
          setRol(data.role || "");
          setFotoUrl(data.fotoUrl || "");
        }
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    };

    fetchUserData();
  }, [user]);

  /* ===== SUBIR FOTO ===== */
  const handleUploadFoto = async () => {
    if (!fotoFile) return;

    setMensaje("");
    setError("");

    try {
      const fotoRef = ref(storage, `usuarios/${user.uid}/perfil.jpg`);
      await uploadBytes(fotoRef, fotoFile);

      const url = await getDownloadURL(fotoRef);

      await updateDoc(doc(db, "usuarios", user.uid), {
        fotoUrl: url,
      });

      setFotoUrl(url);
      setFotoFile(null);
      setMensaje("📸 Foto actualizada correctamente");
    } catch (err) {
      console.error(err);
      setError("Error al subir la foto");
    }
  };

  /* ===== EXPORTAR EXCEL COMPATIBLE CON VALHALLA STORE ===== */
  const handleExportarExcel = async () => {
    setMensaje("");
    setError("");
    setExportando(true);

    try {
      const [catRes, prodRes] = await Promise.all([
        leerPrimeraColeccionConDatos(COLECCIONES_CATEGORIAS),
        leerPrimeraColeccionConDatos(COLECCIONES_PRODUCTOS),
      ]);

      const grupos = new Map();

      catRes.docs.forEach((d) => {
        const data = d.data();
        const catNombre = String(
          data.nombre || data.titulo || data.name || data.categoria || d.id
        ).trim();
        const clave = catNombre.toLowerCase();

        grupos.set(d.id, {
          id: d.id,
          nombreKey: clave,
          categoria: catNombre,
          imagenCategoria: extraerImagenCategoria(data),
          activa: data.activa ?? true,
          productos: [],
        });
      });

      const mapaNombreAClave = new Map();
      grupos.forEach((g, id) => {
        if (!mapaNombreAClave.has(g.nombreKey)) {
          mapaNombreAClave.set(g.nombreKey, id);
        }
      });

      let docsProductos = prodRes.docs;
      if (docsProductos.length === 0 && catRes.docs.length > 0) {
        const subSnaps = await Promise.all(
          catRes.docs.map(async (catDoc) => {
            try {
              const sub = await getDocs(
                collection(db, catRes.nombreCol, catDoc.id, "productos")
              );
              return sub.docs.map((pDoc) => ({
                doc: pDoc,
                catIdForzado: catDoc.id,
              }));
            } catch {
              return [];
            }
          })
        );
        const planos = subSnaps.flat();
        if (planos.length > 0) {
          planos.forEach(({ doc: pDoc, catIdForzado }) => {
            const data = pDoc.data();
            const target = grupos.get(catIdForzado);
            if (target) {
              target.productos.push({
                id: pDoc.id,
                producto: String(
                  data.name || data.nombre || data.titulo || pDoc.id
                ).trim(),
                price: extraerPrecioContado(data),
                imagen: extraerImagenProducto(data),
              });
            }
          });
          docsProductos = [];
        }
      }

      let sinPrecioCount = 0;
      let sinImagenCount = 0;

      docsProductos.forEach((d) => {
        const data = d.data();
        const catId =
          data.categoriaId || data.idCategoria || data.categoryId || "";
        const catTexto =
          data.categoriaNombre ||
          data.categoria ||
          data.rubro ||
          data.category ||
          "";

        let grupoKey = catId && grupos.has(catId) ? catId : null;
        if (!grupoKey && catTexto) {
          const encontrada = mapaNombreAClave.get(
            String(catTexto).trim().toLowerCase()
          );
          if (encontrada) {
            grupoKey = encontrada;
          } else {
            grupoKey = `texto:${String(catTexto).trim()}`;
            if (!grupos.has(grupoKey)) {
              grupos.set(grupoKey, {
                id: grupoKey,
                nombreKey: String(catTexto).trim().toLowerCase(),
                categoria: String(catTexto).trim(),
                imagenCategoria: "",
                activa: true,
                productos: [],
              });
            }
          }
        }

        if (!grupoKey) {
          grupoKey = "__sin_categoria__";
          if (!grupos.has(grupoKey)) {
            grupos.set(grupoKey, {
              id: grupoKey,
              nombreKey: "sin categoría",
              categoria: "Sin categoría",
              imagenCategoria: "",
              activa: true,
              productos: [],
            });
          }
        }

        const price = extraerPrecioContado(data);
        const imagen = extraerImagenProducto(data);

        if (price === 0) sinPrecioCount += 1;
        if (!imagen) sinImagenCount += 1;

        grupos.get(grupoKey).productos.push({
          id: d.id,
          producto: String(
            data.name || data.nombre || data.titulo || d.id
          ).trim(),
          price,
          imagen,
        });
      });

      const listaGrupos = Array.from(grupos.values()).sort((a, b) =>
        a.categoria.localeCompare(b.categoria, "es")
      );

      const filasValhalla = [];
      const filasCategorias = [];
      const filasJerarquicas = [];

      listaGrupos.forEach((grupo) => {
        filasCategorias.push({
          Categoria: grupo.categoria,
          Imagen_Categoria: grupo.imagenCategoria,
          Cantidad_Productos: grupo.productos.length,
          Activa: grupo.activa,
        });

        const ordenados = [...grupo.productos].sort((a, b) =>
          a.producto.localeCompare(b.producto, "es")
        );

        filasJerarquicas.push([
          `CATEGORÍA: ${grupo.categoria}`,
          `Productos: ${ordenados.length}`,
          grupo.imagenCategoria,
        ]);
        filasJerarquicas.push(["Producto", "price", "Imagen"]);

        if (ordenados.length === 0) {
          filasJerarquicas.push(["(Sin productos)", 0, ""]);
        } else {
          ordenados.forEach((prod) => {
            filasValhalla.push({
              Categoria: grupo.categoria,
              Producto: prod.producto,
              price: prod.price,
              Imagen: prod.imagen,
            });

            filasJerarquicas.push([prod.producto, prod.price, prod.imagen]);
          });
        }

        filasJerarquicas.push(["", "", ""]);
      });

      if (filasValhalla.length === 0 && filasCategorias.length === 0) {
        setError(
          "No se encontraron categorías ni productos en Firestore para exportar."
        );
        return;
      }

      const wb = XLSX.utils.book_new();

      const wsValhalla = XLSX.utils.json_to_sheet(filasValhalla);
      wsValhalla["!cols"] = [
        { wch: 24 },
        { wch: 38 },
        { wch: 16 },
        { wch: 60 },
      ];
      XLSX.utils.book_append_sheet(wb, wsValhalla, "Valhalla_Import");

      const wsJerarquia = XLSX.utils.aoa_to_sheet(filasJerarquicas);
      wsJerarquia["!cols"] = [
        { wch: 42 },
        { wch: 16 },
        { wch: 60 },
      ];
      XLSX.utils.book_append_sheet(wb, wsJerarquia, "Catalogo_Por_Categoria");

      const wsCategorias = XLSX.utils.json_to_sheet(filasCategorias);
      wsCategorias["!cols"] = [
        { wch: 26 },
        { wch: 56 },
        { wch: 18 },
        { wch: 10 },
      ];
      XLSX.utils.book_append_sheet(wb, wsCategorias, "Categorias");

      const fecha = new Date().toISOString().slice(0, 10);
      XLSX.writeFile(wb, `Valhalla_GFH_catalogo_${fecha}.xlsx`);

      setMensaje(
        `📊 Excel listo (${filasCategorias.length} categorías, ${filasValhalla.length} productos · sin precio: ${sinPrecioCount} · sin img: ${sinImagenCount})`
      );
    } catch (err) {
      console.error("Error al exportar Excel:", err);
      setError(
        `Error al exportar el Excel: ${err?.message || "revisá consola y permisos"}`
      );
    } finally {
      setExportando(false);
    }
  };

  /* ===== CAMBIAR CONTRASEÑA (CORRECTO) ===== */
  const handleChangePassword = async (e) => {
    e.preventDefault();
    setMensaje("");
    setError("");

    if (!passwordActual || !passwordNueva) {
      setError("Completá ambos campos");
      return;
    }

    if (passwordNueva.length < 6) {
      setError("La nueva contraseña debe tener al menos 6 caracteres");
      return;
    }

    try {
      const credential = EmailAuthProvider.credential(
        user.email,
        passwordActual
      );

      await reauthenticateWithCredential(user, credential);
      await updatePassword(user, passwordNueva);

      setMensaje("✅ Contraseña actualizada correctamente");
      setPasswordActual("");
      setPasswordNueva("");
    } catch (err) {
      console.error(err);

      if (err.code === "auth/wrong-password") {
        setError("La contraseña actual es incorrecta");
      } else {
        setError("Error al cambiar la contraseña");
      }
    }
  };

  if (!user || loading) {
    return (
      <p style={{ padding: 20 }}>
        <Loader />
      </p>
    );
  }

  return (
    <div className={styles.configContainer}>
      <div className={styles.configCard}>
        <h2>⚙️ Configuración de usuario</h2>

        {/* FOTO */}
        <div style={{ textAlign: "center", marginBottom: 20 }}>
          <img
            src={fotoUrl || "/avatar-default.png"}
            alt="Perfil"
            style={{
              width: 120,
              height: 120,
              borderRadius: "50%",
              objectFit: "cover",
              border: "2px solid #38bdf8",
              marginBottom: 10,
            }}
          />

          <input
            type="file"
            accept="image/*"
            onChange={(e) => setFotoFile(e.target.files[0])}
          />

          <button
            className={styles.button}
            type="button"
            onClick={handleUploadFoto}
            disabled={!fotoFile}
            style={{ marginTop: 10 }}
          >
            Subir foto
          </button>
        </div>

        {/* INFO */}
        <div className={styles.userInfo}>
          <p>
            <strong>Nombre:</strong> {nombre || "—"}
          </p>
          <p>
            <strong>Email:</strong> {user.email}
          </p>
          <p>
            <strong>Rol:</strong> {rol || "—"}
          </p>
        </div>

        <div className={styles.divider} />

        {/* EXPORTAR CATÁLOGO */}
        <h3>Exportar catálogo para Valhalla Store</h3>
        <p style={{ fontSize: 14, opacity: 0.85, marginBottom: 10 }}>
          Descarga categoría, producto, precio (price) e imagen desde variantes y
          ficha técnica.
        </p>
        <button
          className={styles.button}
          type="button"
          onClick={handleExportarExcel}
          disabled={exportando}
        >
          {exportando ? "Generando Excel..." : "📥 Descargar Excel para Valhalla"}
        </button>

        <div className={styles.divider} />

        {/* CONTRASEÑA */}
        <h3>Cambiar contraseña</h3>

        <form onSubmit={handleChangePassword}>
          <input
            className={styles.input}
            type="password"
            placeholder="Contraseña actual"
            value={passwordActual}
            onChange={(e) => setPasswordActual(e.target.value)}
          />

          <input
            className={styles.input}
            type="password"
            placeholder="Nueva contraseña"
            value={passwordNueva}
            onChange={(e) => setPasswordNueva(e.target.value)}
          />

          {error && <p className={styles.error}>{error}</p>}
          {mensaje && <p className={styles.success}>{mensaje}</p>}

          <button className={styles.button} type="submit">
            Guardar nueva contraseña
          </button>
        </form>
      </div>
    </div>
  ); 
};

export default Configuracion;
