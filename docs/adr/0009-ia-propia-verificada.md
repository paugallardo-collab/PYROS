# ADR 0009 · IA propia de PYROS: motor científico, recuperación, modelo abierto y verificación independiente

- **Estado:** aceptado (2026-12-02). Amplía el [ADR 0006](0006-recuperacion-lexica.md).
- **Contexto:** el prompt v2 pide una IA:
  - que converse con memoria, resuma, compare, genere *insights* citados y redacte informes;
  - que corra en infraestructura de PYROS, sin una API comercial obligatoria;
  - que verifique sus resultados automáticamente, sin que el generador sea su único juez;
  - con un presupuesto recurrente de unos USD 30 al mes.
- **Decisión:** la «IA de PYROS» tiene cinco capas. Solo una de ellas es un modelo de lenguaje.
  1. **Motor científico determinista** (`src/science/`). Se encarga de:
     - normalizar unidades con conversiones registradas;
     - calcular estadística descriptiva (n, media, mediana, extremos, desviación típica, rango intercuartílico);
     - estimar tendencias por mínimos cuadrados con R², n mínimo y aviso de extrapolación;
     - comparar condiciones.

     Todo cálculo se reproduce a partir de los datos de origen. Es la única capa que calcula.
  2. **Recuperación de evidencia** léxica sobre el catálogo y las tablas PSI ingeridas, sin embeddings (ADR 0006).
  3. **Modelo abierto** para redactar en lenguaje natural:
     - **por defecto:** `llama3.2:3b` servido por Ollama en el servidor de PYROS. Lleva la licencia *Llama 3.2 Community License*, que exige mostrar «Built with Llama».
     - **alternativa sin cambiar código:** cualquier servidor compatible con la API de chat de OpenAI en una red propia (llama.cpp `llama-server`, vLLM).

     La interfaz `LLMProvider` permite cambiar de modelo. Ninguna API comercial es obligatoria ni está configurada por defecto.
  4. **Verificación automática** (`src/server/ai/verify.ts`):
     - reglas deterministas;
     - existencia de las fuentes y los ensayos citados;
     - reproducción de cada número citado frente al dato de origen o al cálculo del motor, con tolerancia por unidad;
     - límites de dominio y lenguaje prohibido (riesgo, «seguro», certificación);
     - un **verificador separado**: otro modelo, o el mismo modelo con otra instrucción y temperatura 0, cuya opinión solo es una **señal adicional**. Si el verificador es el mismo modelo que el generador, se registra y su voto no puede aprobar por sí solo.

     El resultado incluye confianza, motivos y la versión de cada componente.
  5. **Trazabilidad:** cada afirmación conserva fuentes, ensayos, variables, cálculos y versiones, y se guarda con la conversación del usuario.
- **Ajuste fino: no se hace en esta versión.** No hay un conjunto de pares pregunta-respuesta verificados lo bastante grande (hay 18 preguntas etiquetadas) para entrenar y medir una mejora sin sobreajuste. Se documenta el camino:
  1. ampliar el conjunto etiquetado a unas 300 preguntas a partir de las tablas PSI;
  2. separar un conjunto reservado;
  3. aplicar LoRA sobre un modelo de 1–3 B en GPU alquilada por horas;
  4. adoptarlo solo si supera al modelo base en citas correctas y abstenciones del conjunto reservado.

  Hasta entonces, la «adaptación» es la recuperación, el formato JSON restringido y la verificación.
- **Riesgo frente a similitud:** el ranking existente mide similitud de condiciones (ADR 0004). La estimación de riesgo se implementa como un componente separado. Devuelve **«no disponible»** y la lista de datos que faltan, porque ningún conjunto ingerido reporta frecuencias de incendio ni consecuencias.
- **Consecuencias:**
  - Inferencia en CPU: un VPS de 4 vCPU y 8 GB ejecuta un modelo de 3 B cuantizado a pocos tokens por segundo. Se limita con colas y cuotas. Las cifras están en `docs/costes.md`.
  - Si el modelo no está disponible, el servicio responde en **modo evidencia**: recuperación y cálculo, sin redacción generativa, y lo indica.
