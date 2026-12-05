# language: es
Característica: Laboratorio PYROS para demostración con evidencia
  Escenario: Comparar corridas
    Dado el catálogo NASA y dos corridas seleccionables
    Cuando elijo una como A y otra como B
    Entonces veo las condiciones y resultados con unidades, el localizador de fuente y los límites
    Y una medición ausente aparece como «no reportado»

  Escenario: Reabrir comparación
    Dado un par de corridas seleccionado
    Cuando guardo ese par, cambio la selección y recargo la página
    Entonces puedo abrirlo desde el historial y recuperar sus dos identificadores en orden

  Escenario: Predecir forma
    Dado el modo jurado abierto desde inicio
    Cuando elijo una hipótesis y revelo el resultado
    Entonces ambas cámaras muestran el mismo instante y escala bajo gravedades distintas
    Y al pausar o reiniciar cambian simultáneamente el reloj y las medidas de ambas

  Escenario: Variar gravedad
    Dado un mismo estado inicial y un mismo número de pasos
    Cuando repito la corrida con los mismos parámetros obtengo el mismo campo
    Y cuando cambio gravedad la geometría calculada responde

  Escenario: Extinguir por falta de oxígeno
    Dado el laboratorio de exploración con dos cámaras
    Cuando bajo el oxígeno a 0 %
    Entonces ninguna cámara emite luz y ambas indican «Sin llama»
    Y cuando restauro 21 % vuelve a mostrarse la relación alto/ancho

  Escenario: Ordenar altura por gravedad
    Dadas las mismas condiciones y el mismo instante
    Cuando calculo la llama en Luna, Marte y Tierra
    Entonces la altura medida desde la emisión crece en ese orden
    Y en microgravedad sin flujo lateral el campo es simétrico

  Escenario: Validar el catálogo versionado
    Dado el catálogo v2 con investigaciones, corridas, mediciones y fuentes
    Cuando se valida contra el esquema 2.0.0
    Entonces cada medición resuelve su fuente con organización, año y página
    Y cada valor normalizado se reproduce desde el original con su conversión registrada
    Y un catálogo con una fuente inexistente o un dato ausente normalizado se rechaza

  Escenario: Comparar varias corridas
    Dado el explorador con filtros por programa, combustible, presión, O₂ y flujo
    Cuando selecciono tres corridas de investigaciones distintas
    Entonces veo qué variables coinciden, cuáles difieren y cuáles faltan, con sus unidades originales
    Y un aviso explica por qué no forman un experimento controlado

  Escenario: Definir un escenario
    Dada una plantilla de escenario ISS con fuente para presión y O₂
    Cuando edito el flujo y no tengo una fuente para ese valor
    Entonces el parámetro queda marcado como «SUPUESTO DE ESCENARIO»
    Y el escenario no se presenta como recomendación de diseño

  Escenario: Distinguir el origen de la información
    Dada una pantalla con datos del catálogo, una simulación, un ranking y una respuesta del asistente
    Cuando la recorro con teclado o lector de pantalla
    Entonces cada bloque anuncia su etiqueta: DATO PUBLICADO, RESULTADO DEL MODELO, RANKING, INTERPRETACIÓN DE IA o SUPUESTO

  Escenario: Ordenar por similitud
    Dado un escenario y pesos por variable
    Cuando calculo el ranking dos veces con la misma entrada
    Entonces obtengo el mismo orden y el mismo desglose
    Y una corrida sin flujo reportado muestra esa variable como ausente, sin valor imputado
    Y el resultado se rotula como similitud de condiciones, no como riesgo

  Escenario: Guardar una sesión de investigación
    Dados filtros, un escenario editado, una nota y dos citas seleccionadas
    Cuando guardo, recargo y exporto
    Entonces recupero todo y el JSON exportado contiene las citas con su fuente

  Escenario: Preguntar con y sin evidencia
    Dado un registro con una medición respaldada y otra ausente
    Cuando pregunto por cada medición
    Entonces obtengo la cita local pertinente o una explicación de la evidencia faltante

  Escenario: Consultar registro
    Dado un cliente conectado por stdio
    Cuando descubre herramientas y solicita una corrida publicada
    Entonces recibe los valores del catálogo con procedencia y solo dispone de lecturas

  Escenario: Presentar en tablet
    Dado un viewport horizontal de iPad y WebGL no disponible
    Cuando comparo y pauso la experiencia
    Entonces puedo leer los resultados y consultar la fuente con la representación 2D

  Escenario: Usar el laboratorio con teclado y lector de pantalla
    Dado el sistema configurado para reducir movimiento
    Cuando abro la simulación
    Entonces arranca en pausa y los atajos Espacio y R están anunciados
    Y cada deslizador expone su valor con unidad y ningún texto visible mide menos de 11 px

  Escenario: Desconectar red externa
    Dado el proyecto instalado y el servidor local en ejecución
    Cuando se bloquea el acceso a dominios externos
    Entonces puedo usar el catálogo, su evidencia local y el modo jurado

  Escenario: Rechazar defecto
    Dado el control de calidad instalado
    Cuando se introduce un fallo de sintaxis en una prueba controlada
    Entonces el control termina con error y al corregirlo termina correctamente

  Escenario: Medir motor
    Dado el mismo motor y configuración
    Cuando se mide su ejecución directa y en worker
    Entonces ambas mediciones identifican muestras, unidades y límites

  # --- Versión 2 · plataforma científica (RF-17 a RF-29, RNF-08 a RNF-10) ---

  Escenario: Consultar la cobertura de datos
    Dado el inventario de los 12 programas del reto con sus investigaciones PSI
    Cuando abro la vista de datos PSI
    Entonces cada programa muestra sus investigaciones, DOI, licencia, tamaño declarado y estado de cada archivo
    Y un programa con archivos pendientes no aparece como «integrado» sino con su fracción de cobertura

  Escenario: Ingerir una tabla PSI
    Dado un archivo CSV de tabla experimental en la carpeta local de datos crudos
    Cuando ejecuto la ingesta
    Entonces el manifiesto registra SHA-256, tamaño, formato, licencia y versión del procesador
    Y cada columna conserva su nombre y su unidad original
    Y una celda vacía queda como dato ausente, nunca como cero

  Escenario: Calcular una tendencia reproducible
    Dados los ensayos ingeridos con una variable de entrada y una de salida en la misma unidad
    Cuando pido la tendencia
    Entonces obtengo pendiente, intercepto, R² y n con las filas usadas
    Y con menos de 3 puntos o unidades mezcladas el motor se niega y explica por qué

  Escenario: Conversar con memoria y citas
    Dada una conversación abierta en AI Scientist
    Cuando pregunto por un experimento y después pregunto «¿y su presión?»
    Entonces la segunda respuesta usa el experimento de la pregunta anterior
    Y cada afirmación muestra sus fuentes y su etiqueta de origen
    Y «¿Cuánto duró FLEX-005?» o una paráfrasis cita primero el tiempo de combustión medido, no el resumen, aunque llegue codificada en Latin-1

  Escenario: Verificar una respuesta
    Dada una respuesta generada que cita un valor que no coincide con la fuente
    Cuando la verificación automática la revisa
    Entonces la respuesta se retiene y se muestra «no hay evidencia suficiente», el motivo y el dato que falta
    Y la opinión del verificador separado aparece solo como señal adicional

  Escenario: Separar similitud y riesgo
    Dado un escenario de misión y el ranking de ensayos por similitud
    Cuando consulto el riesgo
    Entonces veo «Estimación de riesgo no disponible» y la lista de datos que faltan
    Y la similitud se rotula como similitud de condiciones

  Escenario: Habilitar o retener una recomendación
    Dados umbrales configurados de cobertura, similitud, verificación y número de ensayos
    Cuando la evidencia los supera
    Entonces aparece una RECOMENDACIÓN con fuentes, supuestos, aplicabilidad e incertidumbre
    Y cuando no los supera PYROS se abstiene y dice qué dato falta

  Escenario: Descargar un informe
    Dada una conversación con respuestas verificadas
    Cuando descargo el informe
    Entonces obtengo un archivo Markdown o HTML con preguntas, respuestas, citas, cálculos, verificación, versiones y límites

  Escenario: Explorar la escena 3D
    Dado el laboratorio 3D
    Cuando cambio de Tierra a órbita, Luna y Marte y edito el oxígeno
    Entonces la escena actualiza el vector de gravedad, los sensores y la escala con unidades
    Y la vista indica si es visualización de datos, escenario exploratorio o simulación validada no disponible

  Escenario: Ver la llama en volumen
    Dado el laboratorio 3D con FLEX-005 en órbita
    Cuando observo la cámara de combustión
    Entonces veo un laboratorio completo con la gota a escala real y una llama en volumen que cambia con el tiempo
    Y la gota se consume según la ley d² con la tasa publicada hasta el diámetro de extinción publicado
    Y la vista declara qué es dato publicado, qué es SUPUESTO y que la simulación validada no está disponible

  Escenario: Manejar el laboratorio desde el HUD
    Dado el laboratorio 3D con FLEX-005
    Cuando cambio el oxígeno, el entorno y la corrida desde los paneles superpuestos a la escena
    Entonces la llama cambia sin salir del laboratorio y la telemetría muestra gravedad, flujo, tiempo y diámetro
    Y al pulsar «Cámara de vídeo» veo la gota desde el objetivo de la cámara, a través de la ventana

  Escenario: Guardar entre dispositivos y borrar mis datos
    Dado que uso PYROS sin cuenta
    Cuando exploro, comparo y consulto la IA
    Entonces todo funciona sin iniciar sesión
    Y cuando inicio sesión con Google y acepto el aviso puedo guardar, exportar en JSON y borrar mi cuenta con todos sus datos

  Escenario: Agotar la cuota de IA
    Dada una cuota diaria configurada por el administrador
    Cuando la supero
    Entonces veo un estado de cuota agotada con la hora de reinicio
    Y un usuario sin rol de administrador no puede cambiar la cuota

  Escenario: Cambiar el tema
    Dado un sistema operativo en modo claro
    Cuando abro PYROS
    Entonces se muestra el tema claro y puedo cambiar al oscuro con un control accesible
    Y ambos temas cumplen contraste AA

  Escenario: Recibir ayuda de Pyro
    Dada la mascota Pyro en la esquina inferior derecha
    Cuando visito una sección por primera vez
    Entonces Pyro ofrece un consejo contextual que puedo descartar y que no se repite
    Y puedo activar la voz, silenciarla, reducir el movimiento u ocultar a Pyro

  Escenario: Rechazar entradas inválidas
    Dado el servicio de PYROS
    Cuando envío un cuerpo demasiado grande, JSON inválido o una solicitud sin encabezado CSRF
    Entonces recibo un error genérico sin trazas y no se guarda nada

  Escenario: Consultar la salud del servicio
    Dado el servicio en marcha
    Cuando consulto /api/health
    Entonces veo el estado de la base de datos y del proveedor de IA sin datos personales

  Escenario: Revisar costes
    Dado el despliegue descrito con PostgreSQL, API y Ollama en un servidor
    Cuando reviso docs/costes.md
    Entonces cada precio cita su página oficial y la fecha de lectura
    Y el total mensual estimado no supera unos USD 30, con los puntos sin confirmar marcados como PENDIENTE

  Escenario: Desplegar de forma reproducible
    Dado el Dockerfile y el docker-compose.yml del repositorio
    Cuando reviso imágenes, instalación, usuario, red y variables
    Entonces cada imagen tiene versión exacta, la instalación usa el lockfile y el servicio corre sin privilegios
    Y solo la API publica un puerto, en loopback, y compose se detiene si falta un secreto obligatorio

  Escenario: Usar PYROS en cualquier pantalla
    Dado un teléfono de 320 px, una tableta, un portátil de 1440 px o un monitor de 2560 px
    Cuando recorro el comparador, el explorador, los escenarios, la simulación y el laboratorio 3D
    Entonces la página nunca se desplaza en horizontal y los controles de la cabecera no se solapan
    Y con pantalla táctil cada control mide al menos 44 × 44 px y los campos no fuerzan el zoom

  Escenario: Usar PYROS sin servidor
    Dado el build estático servido sin la API de PYROS
    Cuando abro AI Scientist, Datos PSI y Cuenta
    Entonces el comparador, el laboratorio y la recuperación local de v1 siguen funcionando
    Y las funciones que requieren el servidor dicen que no están disponibles en lugar de fallar
