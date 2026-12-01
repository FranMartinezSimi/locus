# Pizarra Viva — Documento de Diseño (MVP)

**Fecha:** 2026-12-01  
**Referencia visual:** `Concepto 3 — Fusión v2 (Inspector + Nodos + Muestreo + Tinta Inteligente)` en [pizarra.pen](file:///Users/juanfranciscomartinezsimi/Documents/pizarra.pen)  
**Proyecto:** Aplicación web *local-first* en TypeScript (sin backend, ejecución 100% en cliente).

---

## 1. Intención y el "Por Qué"

En la práctica moderna de la ciencia de datos casi todo el mundo salta directo al código y delega el cálculo a librerías opacas sin mirar los datos crudos ni entender la matemática subyacente. Por otro lado, las pizarras visuales existentes (como Excalidraw o Miro) son "tinta muerta": permiten dibujar, pero no entienden datos, no calculan ni grafican.

**Pizarra Viva** llena ese vacío: una **cuadrícula minimalista de libreta de ingeniería** donde el usuario puede:
1. Soltar un documento de datos (CSV/TSV/JSON), inspeccionar filas crudas, sacar muestras reproducibles y operar sobre ellas mediante nodos conectados.
2. Trabajar **únicamente con matemáticas puras** (sin cargar ningún archivo): definir parámetros con sliders interactivos, escribir funciones/ecuaciones renderizadas en KaTeX y trazar curvas en tiempo real.
3. Rayar y anotar libremente encima con **Tinta Inteligente** (trazos suavizados y auto-corrección geométrica para que con mouse nunca se vea feo).

### Audiencia y vara de calidad del MVP
- **Uso personal diario** del autor, hermanado visualmente con su editor de Markdown (silencio visual, tipografía cuidada, KaTeX, barra superior mínima y 3 temas: blanco, crema, oscuro).
- **Primera presentación externa:** un **Doctor en Ciencias de la Computación y Matemáticas**. Esto fija la barra de calidad: rigor matemático explícito, semántica limpia de grafo acíclico dirigido (DAG), reproducibilidad (semilla explícita en muestreo), gráficos vectoriales sin *chartjunk* (estética Tufte / Observable Plot) y demos precargadas listas para tocar en vivo.

---

## 2. Objetivos, No-Objetivos y Anti-Objetivos

### Objetivos (MVP)
- Lienzo infinito con cuadrícula fina, pan/zoom fluido a 60fps y 3 temas (`Papel Blanco`, `Papel Crema`, `Oscuro`).
- **5 tipos de nodos** simples y componibles (`Datos`, `Transformar`, `Cálculo / Math`, `Gráfico / Plot`, `Nota / Markdown`) conectados mediante un **DAG reactivo** con detección de ciclos.
- **Modo Matemáticas Puras** de primera clase: nodos `Cálculo` sin entrada de tabla, parámetros escalares con **slider opcional** en vivo, derivadas/integrales numéricas y trazado directo de funciones `y = f(x)`.
- **Muestreo y selección parcial** directamente desde la tarjeta de datos (muestra aleatoria con semilla explícita, rango, selección de columnas) y bifurcación mediante nodos `Transformar`.
- **Tinta Inteligente**: capa de dibujo libre con suavizado de trazos y modo **Auto-forma** (convierte círculos, elipses, líneas, flechas y rectángulos hechos con mouse en geometría limpia).
- **Inspector lateral izquierdo retráctil (`240px`)** que muestra datasets y muestras anidadas, variables vivas (`n`, `μ`, `s`, `R²`) y lista de nodos.
- **Persistencia local** (autosave en `IndexedDB` para soportar datasets grandes sin el límite de 5 MB de `localStorage` + exportar/importar archivo `.pizarra.json`) y exportación de gráficos individuales a **SVG/PNG**.
- **2 pizarras demo de 1 clic** para presentación:
  1. *Regresión y Muestreo en Datos* (dataset de ventas con outlier, muestra aleatoria con semilla, ajuste lineal con $R^2$ e intervalo de confianza, anotación Auto-forma).
  2. *Matemáticas Puras y Curvas Vivas* (parámetros con sliders, función $f(x)$, derivada $f'(x)$, integral definida sombreada y distribución normal).

### No-Objetivos (fuera del MVP)
- Colaboración multijugador en tiempo real ni cuentas de usuario / login / nube.
- Motor SQL completo ni soporte para archivos de varios gigabytes o Parquet en v1 (el motor queda desacoplado para enchufar DuckDB-WASM o Rust/Tauri en v2).
- Librería de 30+ nodos de machine learning tipo KNIME/Orange.
- Ejecución de Python/R en servidor.

### Anti-Objetivos (qué haría fracasar el MVP aunque "funcione")
- **Ruido visual**: barras saturadas de iconos, menús anidados o gráficos estilo Excel con bordes gruesos y *chartjunk*.
- **Trazos temblorosos con mouse**: si rayar con mouse se ve feo, la promesa de "pizarra" se rompe.
- **Matemática descuidada**: confundir desviación estándar muestral ($s$, divisor $n-1$) con poblacional ($\sigma$, divisor $n$), muestreo sin semilla reproducible, o errores silenciosos en el grafo.
- **Latencia perceptible**: debe arrancar casi al instante y recalcular el DAG en milisegundos al mover un slider o cambiar una muestra.

---

## 3. Enfoques Considerados

| Enfoque | Descripción | Trade-offs |
|---|---|---|
| **1. Lienzo propio ligero (Web local-first TS + Canvas/SVG)** *(Elegido)* | Cuadrícula y trazos en Canvas 2D (`perfect-freehand` + Auto-forma), tarjetas/cables/gráficos en capa HTML/SVG, motor columnar ligero en memoria (`Float64Array`) + `mathjs` + `KaTeX` + gráficos vectoriales SVG (D3/Observable Plot). | **Pros:** control total de cada píxel y de la estética del editor de MD; arranque instantáneo; motor 100% desacoplado de la UI (escalable a Tauri/Rust o DuckDB-WASM). **Contra:** construimos el motor de lienzo/pan/zoom/nodos nosotros (mantenido simple y modular). |
| **2. Sobre `tldraw` SDK** | Usar `tldraw` como lienzo y construir tablas, fórmulas y gráficos como *Custom Shapes*. | **Pros:** dibujo, selección y undo/redo maduros desde el día 1. **Contra:** peso de dependencias y lucha constante contra los estilos y controles propios de `tldraw` para lograr la calma visual deseada. |
| **3. App nativa desde el día 1 (Tauri + Rust/Polars)** | Misma UI del Enfoque 1, con Polars en Rust leyendo archivos pesados desde disco. | **Pros:** rendimiento nativo para archivos de GB. **Contra:** ciclo de iteración más lento (compilación Rust + puente IPC) y fricción extra para compartir/mostrar el MVP rápidamente. |

**Decisión:** **Enfoque 1**. Prioriza tacto impecable, velocidad de iteración, fidelidad exacta a `Concepto 3` y facilidad para presentar el MVP en vivo (o desplegarlo estático) sin sacrificar rigor de ingeniería gracias a la separación estricta entre el núcleo de cómputo (`engine/`) y la interfaz (`ui/`).

---

## 4. Diseño de Arquitectura y Funcionalidad

### 4.1 Separación de Capas (Llamada del diseñador)
- **`core/dag`**: Grafo acíclico dirigido inmutable, ordenamiento topológico (Kahn), detección de ciclos con error claro en la UI, propagación incremental solo a nodos descendientes.
- **`core/data`**: Representación columnar ligera (`ColumnTable` con columnas tipadas `Float64Array` para numéricos y arrays de strings/fechas), parser CSV/TSV/JSON tolerante y rápido, PRNG determinista con semilla (`mulberry32`) para muestreo reproducible.
- **`core/math`**: Evaluador basado en `mathjs` extendido con funciones estadísticas rigurosas (`mean`, `median`, `stdSample`, `stdPop`, `varSample`, `quantile`, `zscore`, `corr`, `ols`, `normalPdf`, `normalCdf`), derivada numérica por diferencias centrales y cuadratura numérica (Simpson compuesto) para integrales definidas.
- **`core/ink`**: Suavizado de trazos (`perfect-freehand`) + reconocedor geométrico ligero para `Auto-forma` (segmento/flecha, círculo/elipse, rectángulo) usando heurísticas geométricas rápidas sobre la polilínea del trazo.
- **`ui/`**: Lienzo infinito (pan con espacio+arrastre o rueda, zoom centrado en cursor), capa de nodos/cables, capa de tinta, barra superior, inspector izquierdo retráctil y barra flotante de tinta.

### 4.2 Los 5 Tipos de Nodos

1. **`Dataset` (Datos Crudos)**
   - **Entrada:** drag & drop de CSV/TSV/JSON, botón cargar archivo, o pegar tabla del portapapeles.
   - **UI:** cabecera con nombre y conteo (`12,480 filas · 4 cols`), **strip de muestreo integrado** (`Todo` | `Muestra N aleatoria` + `Semilla` | `Rango filas`), tabla virtualizada/compacta con columnas seleccionables e indicador de fila incluida/excluida, franja inferior con `min / prom / max / nulos`.
   - **Salida:** `TableValue` (subconjunto activo según el strip de muestreo).

2. **`Transformar` (Pipe Inmutable)**
   - **Entrada:** 1 `TableValue`.
   - **Operaciones (1 por nodo para máxima claridad):**
     - `Filtrar`: expresión booleana sobre columnas (ej. `monto > 50000` o `abs(zscore(monto)) < 2.5`).
     - `Muestra`: aleatoria con semilla, top-N o rango de filas.
     - `Columna calculada`: añade columna derivada (ej. `margen_neto = monto * 1.19`).
     - `Agrupar`: agrupa por columna categórica y agrega (`mean`, `sum`, `count`, `median`, `min`, `max`).
   - **Salida:** nuevo `TableValue` (sin mutar la entrada; permite bifurcar ramas paralelas).

3. **`Cálculo / Math` (Pizarrón Matemático Vivo)**
   - **Entrada:** 0, 1 o varias conexiones (`TableValue` o variables de otros nodos `Cálculo`). Funciona de forma autónoma sin datos.
   - **UI:** editor limpio de líneas de expresión + renderizado en tiempo real con **KaTeX** y resultados en pills suaves.
   - **Parámetros interactivos:** cualquier asignación escalar (ej. `a = 1.5`) ofrece un toggle discreto de **slider** (con rango configurable) que actualiza todo el DAG en vivo al arrastrar.
   - **Salida:** mapa de variables vivas (`ScalarValue`, `FunctionValue`, `RegressionValue`) visibles también en el inspector izquierdo.

4. **`Gráfico / Plot` (Visualización Vectorial)**
   - **Entrada:** 1 o más `TableValue` y/o `FunctionValue` / `RegressionValue`.
   - **5 tipos de gráfico (SVG vectorial limpio, sin *chartjunk*):**
     1. `Curva / Línea suave` (con banda de confianza opcional si viene de regresión o función).
     2. `Dispersión + Regresión` (puntos + recta/curva ajustada + etiqueta discreta de $R^2$).
     3. `Distribución` (histograma suave + curva de densidad / normal con línea de media y cola sombreable).
     4. `Barras` (comparativa limpia por categoría).
     5. `Boxplot` (cuartiles, mediana y outliers visibles).
   - **Acciones:** selector de ejes X/Y (auto-inferidos al conectar), dominio $[x_{min}, x_{max}]$ para funciones puras, y botón **Exportar SVG / PNG**.

5. **`Nota` (Markdown + KaTeX)**
   - **Entrada/Salida:** ninguna (nodo de documentación y pensamiento).
   - **UI:** tarjeta ligera con edición Markdown + renderizado KaTeX en vivo, alineada visualmente con el editor de Markdown del usuario.

### 4.3 Capa de Tinta Inteligente
- **Modos:** `Tinta suave` (trazo orgánico suavizado por velocidad), `Auto-forma` (al soltar el trazo detecta si es línea, flecha, círculo/elipse o rectángulo y lo reemplaza por geometría vectorial limpia con un micro-feedback sutil), y `Resaltador` (trazo translúcido).
- **Mini barra flotante inferior** (solo visible cuando la herramienta Lápiz está activa): selector de modo, 3 grosores y 4 tintas sobrias de cuaderno (grafito, azul tinta, rojo corrector, ámbar).
- Los trazos viven en coordenadas del mundo (se escalan y mueven perfectamente con pan/zoom junto a los nodos y gráficos).

### 4.4 Identidad Visual (basada en `Concepto 3` y el editor de MD)
- **3 Temas** conmutables desde los 3 puntitos en la barra superior:
  - `Papel Blanco`: fondo `#FAFAFA`, tarjetas `#FFFFFF`, cuadrícula `#ECEEF2` / `#E2E6EE`.
  - `Papel Crema`: fondo `#FBF7EE`, tarjetas `#FFFDF7`, cuadrícula `#EFE7D6` / `#E6DBC5`.
  - `Oscuro`: fondo `#16181D`, tarjetas `#1F2229`, cuadrícula `#252932` / `#2E3340`.
- **Tipografía:** `Inter` (interfaz), `JetBrains Mono` (datos crudos, ejes, métricas y código de fórmulas), `KaTeX` / `Newsreader` (notación matemática renderizada).
- **Barra superior:** altura compacta (~44px), título editable del documento a la izquierda, herramientas esenciales al centro (`Seleccionar`, `Lápiz`, `Flecha`, `+ Nodo` con los 5 tipos), y a la derecha: selector de `Demos`, `Zoom`, `Exportar/Guardar` y los **3 puntitos de tema**.
- **Inspector izquierdo retráctil (`240px`):** `DATASETS Y MUESTRAS` (árbol anidado), `VARIABLES VIVAS` (actualizadas en tiempo real) y `NODOS EN PIZARRA` (clic para centrar la cámara en el nodo).

---

### 4.5 Decisiones Técnicas de Rigor (Propuestas del Arquitecto)

Las siguientes decisiones técnicas quedaron resueltas para que el plan de construcción sea determinista y resista revisión académica:

1. **Alcance multi-entrada y sintaxis matemática (`Cálculo / Math`):**
   - Si un nombre es único en las entradas conectadas, se usa directo (`monto`, `a`). Si dos entradas comparten nombre (p. ej. dos muestras con columna `monto`), se desambigua con prefijo de nodo (`ventas.monto`, `muestra.monto`); un nombre ambiguo muestra un error claro indicando las opciones válidas.
   - Se acepta sintaxis estándar de `mathjs` más un preprocesador ligero para notación natural (`f'(x)` → derivada numérica, `integral(f, a, b)` → cuadratura de Simpson compuesta), convertido automáticamente a LaTeX vía AST para renderizado en KaTeX.
2. **Techo de datos y persistencia (`IndexedDB`):**
   - Techo objetivo del MVP: fluidez hasta **50,000–100,000 filas** en memoria usando columnas `Float64Array`.
   - El autoguardado corre sobre **`IndexedDB`** (evitando el techo de ~5 MB de `localStorage`), y los archivos exportados `.pizarra.json` incluyen el grafo, trazos y datasets de forma autocontenida.
3. **Rigor estadístico y valores tipados (`NaN`, $t$ de Student, áreas sombreadas):**
   - Las funciones estadísticas (`mean`, `stdSample`, `ols`, `corr`, `zscore`) omiten valores faltantes/`NaN` por defecto **mostrando siempre un badge explícito** (`n = 498 · 2 nulos omitidos`) — nunca omisión silenciosa.
   - La banda de regresión OLS calcula el **intervalo de confianza al 95% para la media** usando el valor crítico exacto de la distribución $t$ de Student ($t_{\alpha/2,\, n-2}$), etiquetado explícitamente como `IC 95% (media, t_{n-2})`.
   - Las regiones sombreadas (área de integral definida o cola de distribución) se emiten como valores tipados desde `Cálculo` (`IntegralValue`, `DistributionValue`) para que al conectar `Cálculo → Gráfico` el sombreado aparezca automáticamente sin configuración manual.
4. **Rol de `Flecha`, edición de tinta y Undo/Redo:**
   - La herramienta `Flecha` en la barra superior dibuja flechas vectoriales de anotación libre; los cables del DAG se crean arrastrando directamente desde el puerto `●` de cualquier nodo en modo `Seleccionar`.
   - Todos los trazos de tinta y `Auto-forma` son objetos vectoriales seleccionables y borrables en modo `Seleccionar` (clic + `Backspace/Delete`) más un botón borrador discreto en la barra flotante de tinta.
   - Pila unificada de **Undo / Redo (`⌘Z` / `⇧⌘Z`)** cubriendo tanto cambios en el grafo/nodos como trazos de tinta.
5. **Selección de columna en `Dataset`:**
   - Hacer clic en una columna de `Dataset` inspecciona sus estadísticas en el pie (`min / prom / max / nulos`) y la sugiere como eje Y por defecto al conectar un `Gráfico`, sin recortar el resto de columnas hacia abajo (la proyección o filtrado explícito vive en `Transformar`).

---

## 5. Decisiones que Quedan al Implementador

- Framework de UI (ej. React + Vite + TypeScript o Preact) y librería de estado (ej. Zustand o store propio minimalista).
- Detalles internos de renderizado de la cuadrícula y virtualización de filas en `Dataset` (p. ej. renderizar ventana visible de filas).
- Estructura exacta de carpetas dentro de `/Users/juanfranciscomartinezsimi/.gemini/antigravity/scratch/pizarra-viva` y configuración de tests unitarios (Vitest) para el núcleo matemático, DAG y muestreo.
- Exactitud de umbrales heurísticos del reconocedor `Auto-forma` (siempre que líneas, flechas, círculos y rectángulos hechos con mouse se reconozcan de forma natural y predecible).
