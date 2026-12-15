<p align="right">
  <a href="./README.md">English</a> · <strong>Español</strong>
</p>

# Locus `v0.2.0-alpha.1`

> *El plano silencioso donde datos y matemáticas piensan juntos.*

[![Licencia: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](./LICENSE)
[![Estado: Alpha](https://img.shields.io/badge/release-v0.2.0--alpha.1-orange.svg)](#)
[![Plataforma: macOS y Web](https://img.shields.io/badge/platform-macOS%20%7C%20Web-lightgrey.svg)](#)
[![Demo Web en Vivo](https://img.shields.io/badge/demo-web%20en%20vivo-2563EB.svg)](https://franmartinezsimi.github.io/locus/)

**Locus** es una aplicación de escritorio nativa para macOS (Tauri v2 + Rust + SQLite) y web *local-first*, bilingüe (**Español / English**), pensada como un cuaderno de ingeniería infinito y sin ruido visual. Combina exploración de datos crudos, cálculo matemático vivo, gráficos vectoriales de publicación y dibujo a mano alzada en un mismo lienzo local.

<p align="center">
  <img src="./docs/screenshots/locus-canvas.png" alt="Lienzo de Locus en macOS con dataset, cálculos en KaTeX, gráfico OLS y Tinta Inteligente" width="100%" />
</p>

<p align="center">
  <img src="./docs/screenshots/locus-formula-dictionary.png" alt="Diccionario de Fórmulas flotante integrado en Locus" width="100%" />
</p>

---

## Por qué existe

En la práctica diaria hay una brecha incómoda entre dos mundos:

- Las **hojas de cálculo, notebooks e IDEs** te encierran en celdas o scripts desechables y te empujan a delegar la matemática sin mirar los datos.
- Las **pizarras visuales** (Excalidraw, Miro) ofrecen libertad espacial, pero son **tinta muerta**: no entienden un CSV, no calculan ni grafican.

**Locus** ocupa el espacio intermedio: un plano sereno para **pensar, explorar hipótesis, ejecutar ETL visual ligero y ordenar investigaciones** a la velocidad del pensamiento, 100% local y sin cuentas ni distracciones.

---

## Qué puedes hacer hoy

- **Datos crudos y lectura en español simple**: arrastra un CSV/TSV/JSON o pega directo desde Excel/Sheets/terminal (`⌘V`). Saca muestras reproducibles con semilla explícita, encadena transformaciones inmutables (`Filtrar`, `Muestra`, `Columna`, `Agrupar`) o abre **Resumen** para detectar nulos, valores atípicos y correlaciones con gráfico sugerido a 1 clic.
- **Matemática viva sin cargar archivos**: trabaja solo con números, vectores y funciones (`f(x)`, derivada numérica `f'(x)`, integral definida por cuadratura de Simpson `integral(f, a, b)`, distribución `normal(μ, σ, umbral)`). Cada parámetro escalar admite un slider en vivo, renderizado **KaTeX**, autocompletado (`Tab`) y **Diccionario de Fórmulas (`?`)** integrado en cada nodo.
- **Gráficos vectoriales sin *chartjunk***: dispersión + regresión OLS con banda **IC 95% exacta ($t_{n-2}$)**, curvas con tangente/gradiente y área sombreada, densidad normal con cola de probabilidad, barras y boxplot — exportables en **SVG** y **PNG Retina**.
- **Tinta Inteligente (mouse y tableta digitalizadora)**: captura nativa de presión vía `PointerEvent`, suavizado tipo pluma fuente, modo **Auto-forma** (corrige líneas, flechas, círculos y rectángulos) y borrador trazo a trazo (`E`).
- **Libertad de cuaderno de investigación**: **Zonas de trabajo** en capa trasera (*Hipótesis*, *Experimento*, *Conclusiones*), formas conectables, texto libre sin caja y notas **post-it** de colores con **Markdown, HTML seguro, KaTeX y diagramas Mermaid**.
- **Estética silenciosa, multilenguaje y persistencia real**: interfaz **Español / Inglés** (`⌘,`), 3 temas de papel (*Blanco*, *Crema*, *Oscuro*), fondo configurable (*Cuadrícula fina*, *Puntos*, *Papel liso*), autoguardado nativo en **SQLite** (IndexedDB en web), Undo/Redo unificado y formato abierto **`.locus`** (`schema: "locus/1"`).

---

## Principios de diseño

1. **Silencio por defecto**: sin barras saturadas, sin stickers, sin login ni distracciones.
2. **Rigor explícito**: distinción clara entre desviación muestral ($s$, $n-1$) y poblacional ($\sigma$, $n$), semilla determinista en muestreo, reporte visible de nulos omitidos y evaluación reactiva en DAG con protección contra ciclos.
3. **Local-first y liviano**: corre 100% en tu máquina — `.app` nativo de ~12 MB (`.dmg` de ~5.6 MB) sin Electron.

---

## Arquitectura

Locus sigue una separación estricta en capas (Clean Architecture): el dominio y los motores de cómputo son funciones puras sin dependencias de interfaz, desacoplados del lienzo y de la capa nativa macOS.

```mermaid
flowchart TB
  subgraph Desktop["macOS Desktop App (Tauri v2) / Web Estática"]
    subgraph UI["Interfaz Minimalista (React + SVG)"]
      Canvas["Lienzo Infinito + Tinta Inteligente"]
      Nodes["Nodos (Datos · Transformar · Cálculo · Gráfico · Nota · Formas/Zonas)"]
      Shell["Barra Superior · Inspector · Configuración (ES/EN)"]
    end

    Store["Estado Reactivo (Zustand + Undo/Redo Unificado)"]

    subgraph Core["Núcleo Puro (TypeScript sin DOM)"]
      DAG["Motor DAG (Kahn + Detección de Ciclos)"]
      Data["Datos (Float64Array · CSV/JSON · PRNG · Resumen)"]
      Math["Matemática (OLS IC 95% · Derivadas · Simpson · KaTeX)"]
      Ink["Tinta (Suavizado + Auto-forma)"]
    end

    Domain["Dominio Inmutable (Contratos y Tipos)"]

    subgraph Native["Capa de Persistencia"]
      SQLite["Rust SQLite (rusqlite) / Web IndexedDB"]
      Export["Formato Abierto .locus · SVG · PNG"]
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

## Ejecución y compilación (macOS / Web)

Requisitos: **Node.js 20+** y **Rust / Cargo** (toolchain estable para compilación de escritorio).

```bash
# Instalar dependencias
npm install

# Ejecutar versión web en desarrollo
npm run dev

# Abrir app de escritorio nativa macOS en desarrollo
npm run tauri:dev

# Empaquetar bundle macOS (.app y .dmg)
npm run tauri:build
```

### Verificación y tests

```bash
# Suite de tests unitarios e integración (datos, matemática, DAG, tinta, i18n, .locus)
npm test

# Verificación de tipos estricta y build web de producción
npm run build

# Tests del backend nativo Rust + SQLite
cd src-tauri && cargo test
```

---

## Contribuciones y Licencia

Las contribuciones son bienvenidas — revisa [CONTRIBUTING.md](./CONTRIBUTING.md) antes de abrir un pull request.

Locus se distribuye bajo licencia **GNU General Public License v3.0 (GPL-3.0-only)** — consulta [LICENSE](./LICENSE) para más detalles.
