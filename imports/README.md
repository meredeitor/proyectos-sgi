# Importar cronogramas (v33)

En el proyecto existente, pulsa **Importar cronograma**, pega JSON o carga un archivo y continua por validacion, vista previa, modalidad y confirmacion. La modalidad inicial solo agrega nuevos. Ningun dato se guarda hasta marcar la confirmacion y pulsar **Confirmar y guardar**. Cancelar cierra sin escribir.

## Formato

Consulta `plantilla-cronograma.json`. Se requiere `schemaVersion: 1`, `project` con ID real o titulo exacto y `deliverables` no vacio. No se crean proyectos ni usuarios.

- Entregables: `title`, `activities`; opcionales `code`, `id`, `description`, `owner`, `due`, `priority`, `status`, `notes`, `proposedOwner`, `originalDue`, `intermediateDue`.
- Actividades: `text`; opcionales `id`, `code`, `owner`, `due`, `status`, `done` booleano, `notes`, `proposedOwner`.
- Fechas: AAAA-MM-DD o null/cadena vacia. No se transforma una fecha intermedia en fecha de cierre.
- Prioridad: Alta, Media o Baja; por defecto Media.
- Estados: planned, progress, review, done. Alias: Planeado, Pendiente, En proceso, En revision, Pendiente de confirmar, Entregado con observaciones, Concluido y Completado. Los dos estados detallados de revision se conservan en notas. En actividades solo done/Concluido/Completado se traducen a `done: true`.
- `owner`: nombre de un integrante del equipo capturado en el proyecto. No requiere cuenta de acceso ni perfil en `users`. Las referencias desconocidas requieren seleccionar un responsable de ese equipo o **Dejar sin asignar**; el nombre original queda en notas. `proposedOwner` nunca asigna personas automaticamente.
- `dependsOn`: lista de referencias, conservada en notas con advertencia. No existe motor de dependencias en la app actual.

La coincidencia usa ID cuando se proporciona; en otro caso code importado o nombre normalizado sin acentos, puntuacion ni prefijo E01. Las coincidencias ambiguas bloquean la carga. Dos entregables del archivo con el mismo titulo, o dos actividades del mismo entregable con el mismo texto, son errores.

## Conservacion y concurrencia

Se actualiza un solo documento `projects/{id}` mediante transaccion. Se verifica nuevamente el perfil activo admin o leader asignado. Las reglas Firestore existentes siguen siendo la autoridad; no se cambian reglas ni se crean colecciones nuevas. Una modificacion concurrente obliga a repetir la vista previa. Se conservan campos desconocidos, comentarios, evidencias, actividades existentes y fechas de actividades concluidas. Un entregable concluido y sus actividades quedan protegidos. Las descripciones/notas se agregan sin reemplazar el historial existente.

Cada operacion guarda un recibo en `scheduleImports`: huella SHA-256, usuario, fecha, modalidad y resumen. Se conservan los ultimos 50 recibos; ademas la coincidencia de registros evita duplicacion al repetir archivos antiguos. Cambiar deliberadamente nombres y codigos puede impedir reconocer registros: revisa siempre la vista previa. Archivos hasta 1.5 MB, 200 entregables, 2000 actividades; se rechaza un documento estimado mayor de 850 KB para mantenerse bajo el limite Firestore de 1 MiB.

## Dan Post

`dan-post-cronograma-2026.json`: 11 entregables y 87 actividades, actualizado al 14/12/2026. Selecciona **Limpieza de Datos SAP – Dan Post**; si el titulo real difiere, usa su ID real en `project.id` o ajusta el titulo del archivo. No se consulta ni modifica produccion al generar este archivo.

E01 conserva el 07/12 como fecha original. E04 conserva el 16/12 como fecha del listado y deja el cierre sin fecha. E05 propone Alexis como principal para revision manual y mantiene a Roberto en observaciones. E06-E11 conservan areas propuestas sin asignaciones ficticias. Los estados no especificados se presentan como Planeado para revision; no se afirman avances. Las actividades existentes con nombre distinto requieren ajustar el JSON para que coincidan antes de confirmar. Los datos reales no se han consultado.

## Desarrollo y pruebas

Ejecuta `node --test tests/schedule-import.test.mjs`. Las pruebas usan objetos locales, sin conexion a Firebase. Para probar visualmente abre `index.html` desde un servidor HTTP local o la instalacion habitual. No se han ejecutado escrituras productivas, pruebas autenticadas contra Firebase ni despliegues.

Modulos: `schedule-core.mjs` valida y calcula cambios; `schedule-import.js` implementa el asistente; `app.js` integra permisos/transaccion; `styles.css`, `index.html` y `service-worker.js` integran interfaz y cache. `prompt-cronograma.txt` contiene el prompt reutilizable.

`schedule-store.mjs` contiene la transaccion con adaptadores para probar permisos, concurrencia, recibos e interrupciones sin Firebase. Resultado: 11 pruebas automaticas aprobadas. Prueba de navegador con Edge y datos simulados aprobada en 1366x900 y 390x844: recorrido de cinco pasos, JSON invalido, cancelacion sin escritura, confirmacion obligatoria, fallo de conexion, reintento y resumen. Se revisaron capturas y se corrigieron fondo/contraste del modal. Las vistas Gantt, Kanban e indicadores conservan su actualizacion por el listener existente `onSnapshot`; no se ha probado ese listener con una importacion autenticada real.

El importador usa exclusivamente el equipo del proyecto para resolver responsables y lo revalida al guardar. No consulta la lista de cuentas `users`; solo comprueba el perfil del usuario que realiza la importacion para respetar sus permisos. No se amplian permisos ni se modifican reglas.

## Verificacion del resultado (v36)

Despues de la transaccion se lee el documento con `getDocFromServer` y se comprueban los entregables y el recibo. Solo entonces se muestra **Importacion completada** con el total verificado. Se selecciona el proyecto importado, se limpian los filtros y la busqueda, y se vuelve a la tabla. Si el servidor acepto el guardado pero falla la lectura de verificacion, se informa esa diferencia y se bloquea el reintento desde el asistente para evitar repetir una escritura ya aceptada.

Resultado actualizado: 14 pruebas automaticas aprobadas. Prueba de app completa con SDK Firebase simulado: transaccion, lectura de verificacion, refresco sin evento de listener, filtros limpios, tabla/actividades, Gantt, Kanban, indicadores y persistencia tras recarga aprobados. No se ejecutaron importaciones productivas.

En v37 la referencia de concurrencia se obtiene de los datos originales almacenados, antes de normalizar, con orden estable de propiedades. Evita falsos cambios por fechas internas generadas al leer registros antiguos; una modificacion real de entregables o actividades sigue bloqueando la importacion. Resultado: 16 pruebas automaticas aprobadas y prueba de app completa aprobada sobre un proyecto con entregables antiguos sin `createdAt`.
