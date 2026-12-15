# Locus `v0.2.0-alpha.1`

> *El plano silencioso donde datos y matemáticas piensan juntos.*

**Locus** es una aplicación de escritorio nativa para macOS (Tauri v2 + Rust + SQLite) y web local-first, bilingüe (**Español / English**), pensada como un cuaderno de ingeniería infinito y sin ruido visual. Combina exploración de datos crudos, cálculo matemático vivo, gráficos vectoriales de publicación y dibujo a mano alzada en un mismo lienzo local.

---

## Por qué existe

En la práctica diaria hay una brecha incómoda entre dos mundos:

- Las herramientas de cálculo (Excel, notebooks pesados, IDEs) te encierran en celdas o código y te empujan a delegar la matemática sin mirar los datos.
- Las pizarras visuales (Excalidraw, Miro) ofrecen libertad espacial, pero son **tinta muerta**: no entienden un CSV, no calculan ni grafican.

**Locus** ocupa el espacio intermedio: un plano sereno para **pensar, explorar hipótesis, probar fórmulas y ordenar investigaciones** a la velocidad del pensamiento, sin cuentas en la nube ni teatro colaborativo.

---

## Qué puedes hacer hoy

- **Datos crudos y lectura en español simple**: arrastra un archivo CSV/TSV/JSON o pega directo desde Excel/Sheets/terminal con `⌘V`. Saca muestras reproducibles con semilla explícita, filtra/transforma sin mutar el original, o abre **Resumen** para detectar nulos, valores atípicos y correlaciones sin necesidad de ser estadístico (con gráfico sugerido a 1 clic).
- **Matemática viva sin cargar archivos**: trabaja únicamente con números, vectores y funciones (`f(x)`, derivada numérica `f'(x)`, integral definida por cuadratura de Simpson `integral(f, a, b)`, distribución `normal(μ, σ, umbral)`). Cada parámetro escalar admite un slider en tiempo real, con renderizado en **KaTeX**, autocompletado (`Tab`) y **Diccionario de Fórmulas (`?`)** integrado en cada nodo.
- **Gráficos vectoriales sin *chartjunk***: dispersión + regresión OLS con banda **IC 95% exacta ($t_{n-2}$)**, curvas con tangente/gradiente y área sombreada, densidad normal con cola de probabilidad, barras y boxplot — todos exportables en **SVG** y **PNG Retina**.
- **Tinta Inteligente (mouse y tableta digitalizadora)**: captura nativa de presión y frecuencia vía `PointerEvent`, suavizado tipo pluma fuente, modo **Auto-forma** (corrige círculos, flechas y rectángulos hechos con mouse) y borrador trazo a trazo (`E`).
- **Libertad de cuaderno de investigación**: zonas/marcos de trabajo detrás de los nodos (*Hipótesis*, *Experimento*, *Conclusiones*), formas conectables, texto libre sin caja y notas **post-it** de colores con soporte para **Markdown, HTML, KaTeX y diagramas Mermaid**.
- **Estética silenciosa, multilenguaje y persistencia real**: interfaz en **Español e Inglés** (`⌘,`), 3 temas de papel (*Blanco*, *Crema*, *Oscuro*), fondo configurable (*Cuadrícula fina*, *Puntos*, *Papel liso*), autoguardado nativo en **SQLite**, Undo/Redo unificado y formato abierto portable **`.locus`** (`schema: "locus/1"`).

---

## Principios de diseño

1. **Silencio por defecto**: sin barras saturadas, sin stickers, sin login ni distracciones.
2. **Rigor explícito**: distinción clara entre desviación muestral ($s$, divisor $n-1$) y poblacional ($\sigma$, divisor $n$), semilla determinista en muestreo, reporte visible de valores nulos omitidos y evaluación reactiva sobre un grafo acíclico dirigido (DAG) con protección contra ciclos.
3. **Local-first y liviano**: corre 100% en tu máquina con arranque instantáneo y binario nativo de macOS sin Electron.

---

## Arquitectura

Locus sigue una separación estricta en capas (Clean Architecture): el dominio y los motores de cómputo son funciones puras sin dependencias de interfaz, desacoplados del lienzo y de la capa nativa macOS.

```mermaid
flowchart TB
  subgraph Desktop["macOS Desktop App (Tauri v2)"]
    subgraph UI["Interfaz Minimalista (React + SVG)"]
      Canvas["Lienzo Infinito + Tinta Inteligente"]
      Nodes["Nodos (Datos · Transformar · Cálculo · Gráfico · Nota · Formas)"]
      Shell["Barra Superior · Inspector · Configuración"]
    end

    Store["Estado Reactivo (Zustand + Undo/Redo Unificado)"]

    subgraph Core["Núcleo Puro (TypeScript sin DOM)"]
      DAG["Motor DAG (Kahn + Detección de Ciclos)"]
      Data["Datos (Float64Array · CSV/JSON · PRNG · Resumen)"]
      Math["Matemática (OLS IC 95% · Derivadas · Simpson · KaTeX)"]
      Ink["Tinta (Suavizado + Auto-forma)"]
    end

    Domain["Dominio Inmutable (Contratos y Tipos)"]

    subgraph Native["Backend Nativo (Rust)"]
      SQLite["Persistencia Local (rusqlite · pizarra.db)"]
      Export["Importar / Exportar (.locus · SVG · PNG)"]
    end
  end

  UI --> Store
  Store --> DAG
  Store --> Ink
  Store --> Native
  DAG --> Data
  DAG --> Math
  Core --> Domain
```

---

## Atajos esenciales

| Acción | Atajo |
|---|---|
| Seleccionar / Lápiz / Flecha / Borrador | `V` / `P` / `A` / `E` |
| Volver a selección / cerrar menú | `Esc` |
| Mover lienzo / Zoom | `Espacio + arrastre` / `⌘ + rueda` |
| Ajustar todo a la vista / Zoom 100% | `⇧1` / `⌘0` |
| Pegar tabla (CSV, TSV, JSON) | `⌘V` |
| Duplicar nodo seleccionado | `⌘D` |
| Deshacer / Rehacer | `⌘Z` / `⇧⌘Z` |
| Guardar ahora / Configuración | `⌘S` / `⌘,` |

---

## Ejecución y compilación (macOS)

Requisitos: **Node.js 20+** y **Rust / Cargo** (toolchain estable).

```bash
# Instalar dependencias
npm install

# Abrir la app de escritorio nativa en modo desarrollo
npm run tauri:dev

# Empaquetar la aplicación macOS (.app / .dmg)
npm run tauri:build
```

### Verificación y tests

```bash
# Tests unitarios e integración (motor de datos, matemática, DAG, tinta y auditoría)
npm test

# Verificación de tipos estricta y build de frontend
npm run build

# Tests del backend nativo Rust + SQLite
cd src-tauri && cargo test
```
