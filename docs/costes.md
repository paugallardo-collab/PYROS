# Costes de operación de PYROS v2 (RNF-10)

**Objetivo:** como mucho unos **USD 30 al mes** por alojamiento, base de datos, almacenamiento e inferencia, sin API comercial de IA obligatoria.

**Resultado:** la opción recomendada ronda **11 € al mes más IVA**, además de **1 USD al mes** de dominio. La opción sustituta ronda 13 € más IVA. Ambas caben con holgura. Queda **PENDIENTE** confirmar, en la consola del proveedor:
- la disponibilidad del plan;
- el precio de la IPv4;
- el IVA aplicable al país de facturación.

Precios leídos en las páginas oficiales el **2026-12-03** con un agente de consulta web. Los importes entre comillas son literales; los totales son cálculos propios. Los precios cambian: revísalos antes de contratar.

## Supuestos de dimensionado

Un solo servidor virtual ejecuta los tres contenedores de `docker-compose.yml`:
- PostgreSQL 17;
- la API de Node con la interfaz compilada;
- Ollama con `llama3.2:3b` en CPU.

El modelo de 3B necesita unos 8 GB de RAM en total con el resto de servicios. Por eso se buscó **4 vCPU y 8 GB**.

| Componente | Cómo se cubre | Coste adicional |
|---|---|---|
| Alojamiento | Servidor virtual de 4 vCPU y 8 GB | Ver tabla de opciones |
| Base de datos | PostgreSQL en el mismo servidor (contenedor), no gestionada | 0 |
| Almacenamiento | Disco NVMe incluido (80 GB en las opciones Hetzner). PYROS guarda inventario PSI, tablas ingeridas (KB) y cuentas. **No** aloja los datos crudos de PSI (de MB a TB; ver [inventario](inventario-datos.md)). | 0 |
| Inferencia | Ollama en la CPU del mismo servidor; sin pago por token. Con `LLM_PROVIDER=none`, la IA responde en modo evidencia sin cargar la CPU. | 0 |
| Copias de seguridad | Backups del proveedor (20 % del servidor), más `pg_dump` diario ([operación](operacion.md)) | Incluido abajo |
| TLS | Let's Encrypt: «provides free TLS certificates» ([letsencrypt.org](https://letsencrypt.org/)) | 0 |
| Dominio `.org` | Porkbun: renovación «$11.84» al año, con «All prices include ICANN and any other fees» ([porkbun.com](https://porkbun.com/products/domains)) | ≈ 0,99 USD/mes (cálculo) |

## Opciones de servidor (4 vCPU · 8 GB)

| Proveedor y plan | Precio literal | Backups | Total mensual (cálculo) | ¿Cabe en USD 30? |
|---|---|---|---|---|
| **Hetzner CX33** (x86, 80 GB NVMe, 20 TB de tráfico en la UE) · recomendado | «€ 8.99 per month, excl. VAT» | 20 % → 1,80 € | **10,79 € + IVA** | Sí |
| **Hetzner CAX21** (ARM Ampere, 80 GB) · sustituto | «€ 10.99 per month, excl. VAT» | 20 % → 2,20 € | **13,19 € + IVA** | Sí |
| Hetzner CPX32 (AMD, 160 GB, HEL1) | «€ 30.49 per month, excl. VAT» | 20 % → 6,10 € | 36,59 € + IVA | No |
| Hetzner CCX13 dedicado (2 vCPU, 8 GB) | «€ 36.99 per month, excl. VAT» | — | > 36,99 € | No |
| DigitalOcean Basic (4 vCPU, 8 GiB, 160 GiB) | «$48.00» al mes | «20% (Weekly)» → 9,60 USD | 57,60 USD | No |

Fuentes:
- [Hetzner Cloud, Cost-Optimized](https://www.hetzner.com/cloud/cost-optimized/)
- [Hetzner Cloud, Regular Performance](https://www.hetzner.com/cloud/regular-performance/)
- [Hetzner Cloud, General Purpose](https://www.hetzner.com/cloud/general-purpose/)
- [FAQ de facturación de Hetzner](https://docs.hetzner.com/cloud/billing/faq/), que define los backups como «20% of the price of the server»
- [DigitalOcean Droplets](https://www.digitalocean.com/pricing/droplets)

**Arquitectura y ARM.** No se ha verificado que las imágenes de `node`, `postgres` y `ollama/ollama` que fija el repositorio se publiquen para ARM64, ni se ha probado la pila en ARM. Antes de elegir el CAX21, compruébalo con `docker manifest inspect <imagen>`.

## Total estimado

| Escenario | Cálculo | Mensual |
|---|---|---|
| Recomendado | CX33 con backups (10,79 €) + dominio (0,99 USD) | ≈ 10,79 € + 0,99 USD, más IVA |
| Sustituto | CAX21 con backups (13,19 €) + dominio (0,99 USD) | ≈ 13,19 € + 0,99 USD, más IVA |
| Prueba de holgura | Sustituto con un recargo hipotético del 25 % por IVA o IPv4 (16,49 €), a un cambio pesimista de 1,30 USD/€ | ≈ 21,4 USD + 0,99 USD = **22,4 USD** |

La prueba de holgura **no** afirma un tipo de IVA ni un tipo de cambio. Muestra que incluso con supuestos desfavorables el total queda por debajo de USD 30.

## Puntos abiertos (PENDIENTE)

1. **Disponibilidad.** Las páginas de Hetzner marcaban CX33 y CAX21 como «currently unavailable» el 2026-12-03. Hay que confirmar en la consola si se pueden contratar en NBG1 o HEL1.
2. **IPv4 primaria.** La FAQ de Hetzner dice que las IP primarias se facturan aparte, sin cifra. Las tablas llevan la etiqueta «Price incl. IPv4». Hay que confirmar el importe en la consola.
3. **IVA.** Todos los precios de Hetzner son «excl. VAT» y el impuesto depende del país de facturación. El equipo debe confirmarlo para su caso.
4. **Rendimiento de la IA en el servidor.** En un portátil i5-1035G4 (4 núcleos, 8 GB), el generador `llama3.2:3b` tardó una mediana de 10,0 s y un p95 de 25,1 s por respuesta ([evaluación](../evidencias/evaluacion-ia-llama3.2-3b.json)). En una vCPU compartida **no se ha medido**. Si resulta lenta, se mantiene `LLM_PROVIDER=none` (modo evidencia) o se baja la cuota diaria.

## Opciones descartadas

- **API comercial de IA.** El proyecto exige que no sea obligatoria. PYROS funciona sin modelo y con un servidor propio (Ollama o compatible con OpenAI).
- **Base de datos gestionada.** Duplicaría el coste para un volumen de datos de KB. Un `pg_dump` diario y los backups del servidor cubren la recuperación.
- **GPU.** Fuera de presupuesto. La evaluación muestra que el modelo de 3B responde correctamente en CPU, aunque con latencias de segundos.
