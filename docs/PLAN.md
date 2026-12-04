# Rost-AI · Plan de producto y desarrollo

Plataforma de Recursos Humanos para empresas privadas y entidades del Estado, de cualquier tamaño,
con asistencia biométrica como punto de entrada. Este documento ordena los 20 requerimientos en una
arquitectura, un modelo de datos y fases de entrega. Los números entre corchetes, como **[R9]**,
remiten a la lista original de requerimientos.

---

## 0. Decisiones tomadas y avance (22 de noviembre de 2026)

**Decisiones:**
- Primero en local, con PostgreSQL en la máquina de desarrollo.
- Biometría en el servidor, con modelos que permiten uso comercial: YuNet (MIT) y SFace
  (Apache 2.0). Se descartó InsightFace porque sus modelos son solo para investigación no comercial.
- IA: primero Gemini, con administración de varias API keys y cambio automático entre ellas (mismo
  diseño que personal-clinic).

**Hecho (Fase 0 y parte de la Fase 1):**
- Estructura del proyecto (`apps/web`, `apps/api`, `services/biometria`).
- PostgreSQL con RLS por empresa.
- Catálogo de Panamá (INEC 2023).
- Roles, alcances y auditoría.
- Contraseñas Argon2id con bloqueo tras intentos fallidos.
- Tema administrativo azul.
- Dependencias **[R11]**, con ubicación, geocerca, foto, contactos e indicador de trabajadores.
- Unidades organizacionales y jornadas.
- Empleados (expediente básico) **[R9 parcial]**.
- Registro del rostro.
- Entrar con el rostro **[R1 parcial]**.
- Cuatro tipos de marcación con foto cifrada y coordenadas **[R2]**.
- Marcaciones para RRHH con foto, mapa, 10 agrupaciones, Excel e impresión/PDF **[R10]**.
- Marcación manual.
- Agenda semanal y mensual del empleado **[R5 parcial]**.
- Perfil y cambio de contraseña **[R7]**.
- Empresas (multiempresa) **[R20]**.
- Administración de API keys de IA.

**Hecho (Fase 2, misma fecha):**
- Expediente ampliado **[R9]**:
  - estado civil, nacionalidad, número de la CSS y residencia;
  - perfil profesional y lugar de trabajo;
  - salud cifrada, que solo ven RRHH y el propio empleado, con registro en la auditoría;
  - contactos de urgencia, familiares y dependientes;
  - fueros;
  - documentos con categoría y vencimiento.
- Procesos configurables **[R12]**:
  - 13 procesos predeterminados por empresa;
  - pasos (jefe → director → RRHH), analistas asignados y tiempos mínimo y máximo;
  - diagrama del flujo y solicitudes vencidas.
- Solicitudes **[R3, R4]**:
  - tardanzas, permisos, ausencias, vacaciones, incapacidad, licencias y misiones;
  - tiempo compensatorio por realizar, realizado y utilizado;
  - certificaciones;
  - evidencias adjuntas, comentarios y anulación.
- Aprobación en cadena:
  - si un paso no tiene responsable, se omite y queda registrado;
  - nadie aprueba su propia solicitud;
  - el último paso de RRHH aplica al saldo, marca para descuento o archiva en el expediente.
- Saldos **[R5]**:
  - vacaciones acumuladas, a 30 días por cada 11 meses;
  - compensatorio en sus tres estados;
  - incapacidad;
  - ajustes manuales con motivo;
  - validación de saldo suficiente.
- Agenda con tardanzas y ausencias calculadas según la jornada, y botón **Justificar**.
- Bandeja **Por atender**, con contador en el menú.

**Hecho (Fase 3 y ajustes, misma fecha):**
- Asistente de RRHH **[R6]**:
  - responde con los datos del propio empleado (sin salud), las políticas de la base de conocimiento, los procesos y los feriados;
  - sugiere abrir solicitudes, que el empleado revisa y envía;
  - pasa la conversación a RRHH si el empleado lo pide o si el tema es sensible;
  - bandeja de **Atención de chat** con contador.
- Consulta con IA **[R18]**:
  - la IA arma un plan JSON sobre fuentes en lista blanca;
  - se ejecuta en PostgreSQL solo en lectura, con RLS y el alcance del usuario;
  - la IA recibe nombres y cédulas como códigos;
  - las respuestas se muestran con cifras, barras y tablas, y se exportan a CSV.
- Catálogos:
  - cargos y nacionalidades, con importación desde Excel;
  - 245 países;
  - jornadas legales (diurna, nocturna y mixta);
  - feriados de Panamá, incluidos los movibles y el descanso del lunes;
  - código de empleado automático con prefijo y secuencia.
- Teléfono con país y bandera; residencia con país primero; foto del empleado tomada con la cámara o cargada.
- Correo SMTP:
  - contraseña temporal por correo;
  - recuperación de contraseña con enlace de 1 hora;
  - avisos de solicitudes.
- Nuevo inicio de sesión con video del aplicativo.

**Ajustes (22 de noviembre de 2026, tarde):**
- Horas en formato a. m. / p. m., también en el Excel.
- Visor de la cámara ajustado al alto de la pantalla y centrado al marcar.
- Regla: si en un día terminado solo hay dos marcaciones, la segunda cuenta como salida.
  - Se aplica con la vista `marcaciones_v` y se conserva lo marcado originalmente.
- Almuerzo por turno: si se marca o no, el horario y los minutos permitidos.
  - Sin almuerzo, tras la entrada solo se ofrece la salida.
  - Después de la hora de fin de almuerzo, la salida aparece primero.
- **Parámetros laborales** (Administración):
  - país y zona horaria;
  - días de vacaciones por cada N meses;
  - días de incapacidad al año;
  - duración de los fueros.
- **Límites por tipo de solicitud**, por evento, mes o año, con indicación de remunerado y base legal.
  - Nuevas licencias predeterminadas: duelo, maternidad y paternidad.
- Gráfica de asistencia mensual del año en el expediente, visible para RRHH y para el empleado.
- Video del inicio de sesión en el panel izquierdo.
- Comando `npm run cuenta:restablecer -- correo` para recuperar una cuenta desde la terminal.

- **Kioscos de marcación** (Administración → Kioscos):
  - equipos fijos que solo registran asistencia biométrica, vinculados con un código de un solo uso y asociados a una dependencia;
  - modo **cédula + rostro** (verificación 1:1) o **solo rostro** (identificación 1:N con margen sobre el segundo candidato);
  - pantalla pública `/kiosco`, con pausa del equipo tras 20 fallos en 5 minutos.
- Inicio de sesión: panel de bienvenida al 60 % y formulario al 40 %.

- **Entrega del 22 de noviembre (migración 006):**
  - **Módulos por empresa:** el superadministrador elige qué módulos tiene cada empresa (kiosco, solicitudes, asistente, consulta con IA, visitas, carné); la API los bloquea y el menú los oculta.
  - **Plataforma:** superusuarios; logo de la empresa; usuarios administrativos de cada empresa (rol, activar, restablecer contraseña).
  - **Organigrama** en modo diagrama (Mermaid): exportar SVG, copiar el código para diagrams.net, imprimir. Cada unidad tiene responsable y secretaría.
  - **Salud (Panamá):** 18 días de licencia por enfermedad por año calendario (no se acumulan); gravidez 6 + 8 semanas; paternidad configurable con su base legal. Los límites de las solicitudes se ajustan solos.
  - **Kiosco:**
    - umbrales de movimiento más tolerantes y reintento automático (3 intentos);
    - video de fondo en bucle;
    - el administrador puede cargar su propia foto o video.
  - **Selector de cámara** al tomar fotos o registrar el rostro.
  - **Mi carné digital:**
    - incluye logo, foto, datos generales, tipo de sangre, alergias y QR;
    - el QR abre la página pública `/e/…`, que no muestra datos de salud ni la cédula y permite evaluar la atención (máximo 3 por hora);
    - RRHH y el jefe ven las evaluaciones.
  - **Recepción (rol `recepcion`):**
    - registro de visitas escaneando el QR o el código de barras de la cédula o el pasaporte, con foto opcional, área y persona;
    - (de Visitas-QR) ficha única por visitante, licencia de conducir y QR nuevo de la cédula, motivos de catálogo, etiqueta con QR `RV:<id>` y salida escaneándola, salida automática diaria, panel con indicadores, exportación a Excel y eliminación auditada;
    - avisa a la persona visitada y a la secretaría del área (campana y correo).
- **Migración 007:**
  - La licencia por enfermedad se reinicia cada año calendario (no se acumula).
  - **Solo registrar asistencia** desde el inicio de sesión: código de empresa + cédula → tipo de marcación (si hay más de uno) → rostro. No abre sesión. Verificación 1:1 en el servidor, geocerca igual que en el portal, retos de un solo uso y límite de 15 consultas por IP cada 10 minutos.

- **Migración 008: Planilla y modelos de documentos.**
  - **Planilla (módulo `planilla`, rol "Analista de planilla"):**
    - datos de pago por persona: salario fijo o por hora, frecuencia, planilla o servicios profesionales, y ACH, cheque o efectivo con la cuenta cifrada;
    - catálogos de entidades (21 bancos de Panamá con su ruta ACH a confirmar, financieras, cooperativas, pensiones alimenticias, juzgados…) y de conceptos (horas extra con factor, bonos, comisiones, vales, viáticos, ausencias, adelantos, préstamos, pensiones), cada uno indicando si afecta CSS, SE o ISR;
    - descuentos automáticos por monto o porcentaje, con deuda total y saldo, primera o segunda quincena; las pensiones van primero y nunca dejan el neto negativo;
    - planillas regulares (semanal, quincenal, mensual), décimo tercer mes y especiales;
    - cálculo de CSS 9.75 % / 13.25 %, SE 1.25 % / 1.5 %, riesgos profesionales e ISR con la tabla de la DGI, proyectado a 13 meses (todo configurable);
    - sugerencia de horas de más según las marcaciones;
    - aprobación (mueve los saldos de préstamos), reapertura, pago y anulación;
    - archivo ACH con formato configurable (separador o ancho fijo, columnas, centavos, códigos de cuenta) que puede incluir los pagos a entidades;
    - cheques numerados con el monto en letras, comprobantes imprimibles, Excel y "Mis pagos" en el portal.
  - **Modelos de documentos (módulo `documentos`):**
    - Word (.docx) con `{{variables}}` de la persona y la empresa; las variables desconocidas se piden al generar;
    - ejemplos incluidos: contrato, certificación laboral y constancia de horario;
    - "Generar documento" en la ficha del empleado (y sugerido al crearlo), con copia opcional en su expediente;
    - el salario solo se llena para quien puede ver la planilla.
  - Kiosco: muestra el logo de la empresa si existe.

- **Recepción y organigrama:**
  - escáner de la cédula: lee el QR del reverso (cédula, nombres, sexo, nacimiento, nacionalidad, vencimiento);
  - escáner del pasaporte: lee la MRZ por OCR en el navegador (Tesseract, servido desde la propia aplicación) y la valida con sus dígitos de control; también acepta lectores USB de MRZ;
  - aviso de documento vencido; autocompletar por la cédula que trae el pasaporte;
  - se guarda solo un resumen del documento, no el contenido completo del código;
  - organigrama: al tocar una unidad se ven las personas que trabajan en ella (con sus subunidades).

- **Migración 009:**
  - Empleado VIP: no registra asistencia (sin ausencias, tardanzas ni "sin marcar").
  - Catálogo de tipos de sangre, que se elige en los datos de salud.
  - Descuentos: tipo de entidad → lista de bancos, o nombre escrito (se crea en el catálogo).
  - Formato de archivo de Caja de Ahorros para entidades públicas (texto separado por comas, preseleccionado si la empresa es del sector público).
  - Modelos de cheque:
    - tamaño en mm, imagen del cheque del banco opcional y datos que se arrastran a su lugar;
    - vista previa e impresión a tamaño real (solo datos o con la plantilla);
    - listado de cheques en texto.

- **Migración 010:**
  - Pagos pendientes:
    - rechazos de ACH (registro, archivo de reenvío con la cuenta corregida, confirmación);
    - cheques emitidos (entregado, cobrado, vencidos según la vigencia configurable, anulación con reposición);
    - cheque de reposición impreso con el modelo de cheque.
  - Archivo SIPE (.xlsx, 25 columnas A–Y) por mes; cada concepto indica su columna SIPE.
  - Entidades estatales centralizadas o descentralizadas:
    - la descentralizada calcula solo los descuentos de ley;
    - genera el Excel para la Contraloría y carga su archivo de pagos.
  - Correo por Resend (API) o Gmail (contraseña de aplicación).
  - Catálogo de financieras, cooperativas, juzgados, aseguradoras, sindicatos y entidades del Gobierno (a verificar).
  - Interfaz:
    - "Solo registrar asistencia" bajo "Entrar con mi rostro", sin código de empresa;
    - asistente renombrado a Rost-AI con su logo;
    - perfil y Salir en la barra superior.
  - `npm run dev` aplica las migraciones pendientes al arrancar; `npm run semilla:prueba` crea 10 empleados de prueba (`-- demo --borrar` los quita).

**Siguiente:**
- Active Directory: pospuesto por decisión del usuario.
- Anti-spoofing pasivo (MiniFASNet, Apache 2.0).
- Planilla, fase 2:
  - vacaciones pagadas y liquidaciones (prima de antigüedad, indemnización);
  - archivo SIPE de la CSS;
  - asiento contable;
  - formatos ACH reales por banco (con la especificación de cada banco);
  - validación en paralelo con la planilla actual de un cliente piloto.
- Fase 5: analítica e integraciones.

---

## 1. Decisiones de arquitectura

La demo actual (React + Cloudflare Workers + D1) sirve para validar la marcación. Para un producto
comercial hay que cambiar tres cosas: la base de datos, dónde corre la biometría y la posibilidad de
instalarlo en servidores propios.

| Capa | Demo actual | Propuesta comercial | Por qué |
|---|---|---|---|
| Interfaz | React + Vite (PWA) | **Se mantiene**, con tema administrativo azul y diseño adaptable a celular | Ya funciona en celular y PC **[R8, R19]** |
| API | Worker con rutas a mano | **TypeScript + Hono**, con validación (Zod) y OpenAPI | Hono corre igual en Cloudflare y en Node/Docker: nube **o** servidores propios del Estado **[R20]** |
| Base de datos | D1 (SQLite) | **PostgreSQL** con *Row-Level Security* por empresa | Nómina, flujos y reportes necesitan transacciones y SQL robusto. D1 tiene límite de 10 GB por base y no tiene RLS **[R17, R20]** |
| Archivos | R2 (fotos de marcación) | **Almacenamiento S3-compatible**: R2 en nube, MinIO en servidores propios; cifrado y enlaces firmados de corta duración | Expedientes, evidencias, hojas de vida, fotos **[R2, R3, R9]** |
| Biometría | Se calcula en el navegador | **Servicio en servidor** (Python + OpenCV: YuNet + SFace; anti-spoofing pasivo pendiente). El navegador solo guía la secuencia y envía las fotos | Hoy un usuario técnico podría manipular los datos que envía el navegador. Es el hueco de seguridad pendiente de la demo **[R1, R2, R17]** |
| Inicio de sesión | PIN de RRHH | Usuario + contraseña (Argon2id, MFA opcional), **Entra ID / ADFS** (OIDC o SAML), **LDAP** para Active Directory local, y rostro | **[R1, R17]** |
| Tiempo real | — | WebSockets (Durable Objects en nube; servidor Node en instalación propia) | Chat con agentes, notificaciones **[R6]** |
| IA | — | **Gemini primero** (administración de varias API keys con cambio automático; también admite Claude y OpenAI), con herramientas sobre los datos del empleado y búsqueda en reglamentos internos | Chatbot **[R6]** y Consulta con IA **[R18]** |
| Procesos largos | — | Colas: nómina, archivos ACH, exportes, notificaciones | **[R10, R13]** |

**Multiempresa:** cada cliente es una *empresa* (tenant). Todas las tablas llevan `empresa_id`, y
PostgreSQL impide por RLS que una empresa vea datos de otra. Un cliente grande o estatal puede tener
su propia base o su propia instalación.

**Inicio de sesión con rostro [R1]:** se recomienda usarlo como acceso rápido desde un dispositivo ya
registrado y siempre junto con la cédula o el usuario (verificación 1:1, no búsqueda en toda la
empresa). Para el portal completo, el método principal debe ser la contraseña o Active Directory.

---

## 2. Modelo de datos núcleo

- **Organización:** `empresas` (RUC, razón social, razón comercial, sector privado/público) ·
  `dependencias` (sede/sucursal/instalación, con jerarquía) · `unidades` (dirección ejecutiva →
  departamento → sección, en árbol) · `ubicaciones` (país → provincia → distrito → corregimiento →
  lugar/edificio → piso/local) · `contactos_dependencia`.
- **Personas:** `empleados` · `datos_personales` · `datos_salud` (cifrados) · `familiares`,
  `dependientes`, `contactos_urgencia` · `documentos` (tipo, archivo, vencimiento) ·
  `perfil_profesional` · `puestos` · `contratos`.
- **Tiempo:** `jornadas` (horarios, turnos, tolerancias, almuerzo) · `asignacion_jornada` ·
  `marcaciones` (tipo: entrada / inicio de almuerzo / fin de almuerzo / salida, foto, coordenadas,
  dispositivo, puntajes) · `rostros` (plantillas biométricas cifradas) · `calendario_feriados`.
- **Incidencias y saldos:** `incidencias` (tardanza, permiso, ausencia, vacaciones, licencia,
  incapacidad, misión oficial, compensatorio) · `evidencias` · `saldos` (vacaciones, compensatorio
  por realizar/realizado/utilizado, incapacidad) con su historial de movimientos · `fueros`
  (maternidad, paternidad, discapacidad, sindical, leyes especiales).
- **Flujos:** `procesos` (definición: pasos, roles, tiempos mínimo/máximo) · `solicitudes` ·
  `pasos_solicitud` (quién, cuándo, decisión, comentario) · `colas_atencion` (ventanilla, analistas,
  bot) · `asignacion_analista_dependencia`.
- **Seguridad:** `usuarios` · `roles` · `permisos` · `alcances` (qué dependencias/unidades ve cada
  usuario) · `auditoria` (quién vio o cambió qué y cuándo) · `consentimientos`.
- Más adelante: nómina, reclutamiento, desempeño, capacitación (ver fases 5 y 6).

---

## 3. Módulos

### Portal del empleado
| Req. | Funcionalidad | Notas |
|---|---|---|
| R1 | Acceso por rostro, usuario/contraseña o Active Directory | Ver sección 1 |
| R2 | Marcar entrada, inicio y fin de almuerzo y salida; se guardan foto y coordenadas solo si la marcación es exitosa | **Ya hecho en la demo** (foto en R2 + mapa en RRHH). Falta agregar los dos tipos de almuerzo y validar contra la jornada |
| R3 | Registrar tardanzas, permisos, ausencias, compensatorio (por realizar, realizado, utilizado), vacaciones, licencias y misiones oficiales, con evidencias adjuntas | Cada tipo es un *proceso* configurable (R12) |
| R4 | Solicitar certificaciones (de trabajo, de horario, etc.) | Plantillas de documento con datos del empleado, firma digital y número de verificación |
| R5 | Agenda semanal/mensual con marcaciones e incidencias; justificar desde la agenda; ver saldos (vacaciones, compensatorio, incapacidad, fueros, leyes especiales) | Un día con tardanza o ausencia se marca en la agenda y permite "Justificar" ahí mismo |
| R6 | Chatbot de RRHH que responde primero y pasa a un agente humano si no puede resolver | Ver fase 3 |
| R7 | Ver perfil y cambiar contraseña | Los cambios de datos sensibles se envían como solicitud a RRHH |

### Recursos Humanos: gestión administrativa y operativa
| Req. | Funcionalidad | Notas |
|---|---|---|
| R8 | Tema administrativo azul con fondo claro | Menú lateral, migas de pan, tablas con filtros, modo celular |
| R9 | Expediente completo: foto, datos personales y de residencia, perfil profesional, hoja de vida, código, dependencia y ubicación, contactos de urgencia, familiares, dependientes, salud (alergias, condiciones, discapacidad), documentos de contratación, jornada | Pantalla con pestañas. Los datos de salud se cifran y solo los ven roles autorizados |
| R10 | Marcaciones: lista de empleados, entrenamiento del rostro, marcaciones por funcionario con foto y mapa, agrupación por país/provincia/distrito/instalación/dirección/departamento/sección, exportación a Excel y PDF | Foto + mapa **ya hechos**. Agrupación con filtros jerárquicos; exportes generados en segundo plano si son grandes |
| R11 | Dependencias: ubicación completa, piso o local, foto, teléfonos, correos, RUC, razón comercial; indicador de trabajadores por dependencia | Incluye la geocerca (coordenadas y radio) de cada sede para validar las marcaciones |
| R12 | Procesos de RRHH: equipos (bot, ventanilla, analistas por tema), dependencias que atiende cada uno, tiempos mínimo y máximo, diagrama del flujo | Motor de flujos configurable: empleado → jefe inmediato → director → analista → aplicar / rechazar / descontar / archivar en expediente. Alertas al acercarse al tiempo máximo y escalamiento |
| R13 | Nómina: salarios, deducciones, horas extras, recibos, CSS, seguro educativo, ISR, décimo tercer mes; archivos ACH y cheques | Toma las horas y las incidencias aprobadas de los módulos de asistencia. Ver sección 5 |

### Gestión y desarrollo del talento
| Req. | Funcionalidad |
|---|---|
| R14 | Reclutamiento (ATS): vacantes, página pública de empleo, publicación en portales, filtro de hojas de vida (con IA, siempre con revisión humana), agenda de entrevistas, onboarding con lista de tareas que crea el expediente al contratar |
| R15 | Desempeño: objetivos (KPI/OKR), evaluaciones 360°, retroalimentación continua, calibración |
| R16 | Capacitación: catálogo de cursos internos, inscripciones, asistencia, detección de necesidades, planes de carrera, encuestas de clima anónimas |

### Requisitos transversales
| Req. | Cómo se cumple |
|---|---|
| R17 | Roles y alcances por dependencia; cifrado por campo (salud, salario, cuenta bancaria, plantillas biométricas); auditoría de lecturas y cambios; consentimiento informado para biometría y salud; política de retención (fotos, evidencias); exportación y borrado de datos a pedido del titular. Cumple la Ley 81 de 2019 y su reglamento |
| R18 | Tableros: rotación, ausentismo, tardanzas, horas extras, costo laboral, plazas vacantes. **Consulta con IA:** preguntas en lenguaje natural sobre los datos, limitadas a lo que el usuario puede ver |
| R19 | API REST pública documentada, webhooks, exportes contables (asientos de nómina) y conectores a ERP (SAP, Odoo, Dynamics). Interfaz adaptable a celular e instalable (PWA) |
| R20 | Multiempresa en la nube, o instalación propia en Docker para entidades que no pueden usar la nube. Estructura organizacional configurable y reglas distintas para el sector privado (Código de Trabajo) y el público (Carrera Administrativa) |

---

## 4. Fases de entrega

Cada fase termina con algo que se puede mostrar o vender. Las fases 0 a 2 forman el producto mínimo
comercial: **asistencia + autoservicio + flujos de aprobación**.

### Fase 0 · Fundaciones
- Repositorio único (interfaz, API, servicio biométrico), PostgreSQL, migraciones, datos de prueba.
- Multiempresa con RLS, usuarios, roles, alcances y auditoría.
- Inicio de sesión: contraseña + MFA; Entra ID / ADFS (OIDC o SAML).
- Tema administrativo azul **[R8]** y menú por rol.
- Catálogos: ubicaciones de Panamá (provincias, distritos, corregimientos) y estructura organizacional.
- Migración de la demo (empleados, rostros, marcaciones).

**Listo cuando:** dos empresas de prueba conviven sin verse los datos y cada rol ve solo su menú.

### Fase 1 · Asistencia comercial
- Dependencias **[R11]** y expediente del empleado **[R9]** (primera versión: datos, documentos, foto, jornada).
- Biometría en servidor; inicio de sesión con rostro **[R1]**.
- Cuatro tipos de marcación con foto y coordenadas **[R2]**; geocerca por dependencia; tardanzas calculadas contra la jornada.
- Marcaciones para RRHH con foto, mapa, agrupaciones y exportación a Excel/PDF **[R10]**.
- Portal del empleado: agenda semanal/mensual y perfil **[R5 parcial, R7]**.

**Listo cuando:** una empresa piloto marca un mes completo y RRHH saca su reporte sin ajustes manuales.

### Fase 2 · Solicitudes y flujos
- Motor de flujos y procesos configurables, con tiempos y diagrama **[R12]**.
- Incidencias con evidencias **[R3]**, justificación desde la agenda **[R5]**, certificaciones **[R4]**.
- Saldos: vacaciones, compensatorio, incapacidad, fueros y leyes especiales **[R5]**.
- Notificaciones (correo, en la app y WhatsApp opcional).

### Fase 3 · Chatbot y Consulta con IA
- Bot que responde con los datos del propio empleado (saldos, marcaciones, estado de solicitudes) y con los reglamentos de la empresa; puede abrir solicitudes **[R6]**.
- Paso a agente humano: bandeja de atención en tiempo real, asignación por cola y dependencia y tiempos de respuesta **[R6, R12]**.
- Consulta con IA para RRHH **[R18]**.

### Fase 4 · Nómina Panamá
- Conceptos de pago y descuento configurables, cálculo por período, horas extras desde asistencia, CSS, seguro educativo, ISR, décimo tercer mes, vacaciones y liquidaciones **[R13]**.
- Recibos en PDF en el portal del empleado; archivos ACH por banco; cheques; asiento contable.
- Validación en paralelo con la planilla actual de un cliente piloto antes de liberar.

### Fase 5 · Analítica e integraciones
- Tableros en tiempo real **[R18]**, API pública, webhooks y conectores contables y ERP **[R19]**.

### Fase 6 · Talento
- Reclutamiento y onboarding **[R14]**, desempeño **[R15]**, capacitación y clima **[R16]**.
- **Hecho (R15, primera parte) · Evaluación del desempeño:**
  - Plantillas con criterios, peso (suman 100 %), escala configurable y rangos de calificación; el criterio "asistencia" sugiere la nota con las marcaciones del período.
  - Períodos parametrizables: mensual, bimestral, trimestral, cuatrimestral, semestral, anual (se generan los del año) o personalizado.
  - RRHH evalúa a todos; el supervisor, a su equipo. Borrador → enviada (aviso al trabajador) → acusada con comentario en "Mis evaluaciones". RRHH puede reabrir. Exportación a Excel e historial en la ficha.
  - Pendiente: objetivos KPI/OKR, 360°, calibración.

---

## 5. Parámetros legales de Panamá (validar con un contador y un abogado laboral)

Todos se guardan como **tablas configurables con fecha de vigencia**, nunca fijos en el código: cambian
con las leyes y difieren entre el sector privado y el público.

| Tema | Referencia inicial |
|---|---|
| CSS cuota obrera | 9.75 % |
| CSS cuota patronal | 13.25 % antes de la reforma; la Ley 462 de 2025 la aumenta de forma escalonada. **Validar la tasa vigente** |
| Seguro educativo | 1.25 % empleado · 1.50 % empleador |
| Riesgos profesionales | Patronal, según la actividad de la empresa |
| Décimo tercer mes | Tres partidas (15 de abril, 15 de agosto, 15 de diciembre), cada una 1/12 de lo devengado en el cuatrimestre; cotiza a la CSS con tasas propias (validar) |
| ISR asalariados (anual) | Exento hasta B/.11,000 · 15 % entre 11,000 y 50,000 · 25 % sobre el excedente de 50,000 (más B/.5,850) |
| Horas extras | Recargos según el art. 33 del Código de Trabajo (25 % diurna, 50 % nocturna, 75 % prolongación nocturna) y límites semanales |
| Vacaciones | 30 días por cada 11 meses de trabajo continuo |
| Incapacidad | 18 días por año calendario, no acumulables |
| Maternidad / paternidad | 14 semanas de licencia y fuero posterior; licencia de paternidad según la Ley 27 de 2017 |
| Fueros especiales | Discapacidad y enfermedades crónicas (Ley 59 de 2005, Ley 25 de 2018), fuero sindical |
| Sector público | Carrera Administrativa, SIACAP, planilla por Contraloría/MEF: reglas aparte (validar con un cliente estatal) |
| Datos personales | Ley 81 de 2019 y Decreto Ejecutivo 285 de 2021: la biometría y la salud son datos sensibles; requieren consentimiento expreso |
| Pagos | ACH Directo (Telered); cada banco tiene su formato de archivo |

---

## 6. Riesgos

- **Nómina:** es el módulo con más riesgo legal y de reputación. Se libera solo después de correr
  en paralelo con la planilla real de un cliente.
- **Biometría:** sin el servicio en servidor, la marcación puede manipularse. Debe quedar en la fase 1.
- **Sector público:** las reglas y los formatos de planilla difieren. Conviene tener un cliente
  estatal piloto antes de comprometer fechas.
- **IA:** el bot y la Consulta con IA solo pueden ver lo que el usuario tiene permitido; cada
  respuesta queda registrada.

## 7. Decisiones pendientes

1. ~~Nube o instalación propia~~ → primero en local (sección 0).
2. ~~PostgreSQL y biometría en servidor~~ → aprobados.
3. ~~Proveedor de IA~~ → Gemini primero, con administración de API keys.
4. ¿Hay una empresa piloto para la fase 1? (Pendiente.)
5. ~~Consulta con IA de otros proyectos~~ → se reutiliza el diseño de `personal-clinic` (`supabase/functions/ask-data` y `_shared/ai.ts`).
6. ¿Proveedor de Active Directory del primer cliente: Entra ID (nube), ADFS o AD local por LDAP? (Pendiente.)
