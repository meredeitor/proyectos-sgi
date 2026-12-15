# Gantt: dependencias, hitos y ruta critica (v44)

La etapa 3 agrega dependencias fin a inicio, hitos explicitos y analisis de ruta critica al borrador de fechas de la etapa 2. No se publican cambios ni se escriben datos productivos automaticamente.

Desde v44 existe una sola pestaña Gantt. Se retiro la vista sencilla anterior y se conservaron las funciones de planificacion de la vista avanzada, ahora denominada Gantt.

## Uso

1. Abre Gantt y pulsa **Planificar tareas** o el lapiz de una fila pendiente. El selector incluye registros sin fecha.
2. Captura inicio y fin. La duracion es inclusiva, en dias calendario: viernes a domingo son tres dias. Modificar duracion calcula fin si existe inicio, o inicio si solo existe fin. Se permiten campos pendientes; no se inventan fechas.
3. **Aplicar al borrador** actualiza el diagrama, sin escribir en Firestore. Las barras de registros pendientes se pueden desplazar; las que tienen inicio explicito permiten ajustar su extremo derecho. Los hitos sin inicio desplazan solamente el compromiso.
4. **Revisar cambios** muestra fechas anteriores y nuevas. Marca la confirmacion y pulsa **Confirmar y guardar**.
5. **Descartar borrador** vuelve a las fechas del proyecto. Los borradores se mantienen en memoria por proyecto al cambiar de seleccion; se pierden al recargar o cerrar sesion.

## Reglas

- Los registros concluidos y las actividades de un entregable concluido no se reprograman.
- Las barras de proyecto y entregables con hijos son agrupaciones de fechas conocidas. No se arrastran para mover sus hijos. El lapiz cambia el compromiso propio del entregable pendiente sin alterar sus actividades.
- `due` sigue siendo el compromiso final. `plannedStart` agrega inicio y `durationDays` almacena la duracion calculada, o null con fechas incompletas. El diagrama calcula el rango a partir de las fechas.
- No se modifican estado, avance, prioridad, responsables, comentarios ni evidencias. Las actividades editadas sin ID reciben uno al guardar; el borrador no migra registros.
- Si una actividad termina despues del compromiso del entregable, se conserva la diferencia: esta etapa no ajusta automaticamente la fecha del padre. Debe revisarse al confirmar.
- Las predecesoras se eligen entre actividades y entregables sin actividades. Solo se admiten relaciones fin a inicio, sin desfase. Se rechazan ciclos, autorreferencias, agrupaciones y referencias inexistentes.
- `isMilestone: true` define un hito con una sola fecha y duracion cero. Una tarea de un dia no se considera hito automaticamente. Los hitos no se redimensionan y no completan actividades relacionadas.
- `predecessors` guarda referencias `{deliverableId, activityId}` o `{deliverableId}` para entregables sin actividades. Los indices solo se usan temporalmente en el borrador, protegido por la referencia de concurrencia. Al guardar se asigna ID a cualquier actividad referenciada que no lo tenga, aunque este concluida: solo cambia su identidad tecnica, no su historia ni sus fechas.
- Las flechas son visuales. No se desplazan sucesoras ni se cambian estados automaticamente. Una relacion con fechas incumplidas se advierte en la revision y deshabilita el calculo critico hasta corregir la programacion.
- No hay calendario laboral ni reprogramacion en cascada en esta etapa.

## Ruta critica de la red

El boton **Ruta critica** resalta tareas y enlaces criticos; el panel inferior muestra holguras y duracion minima de la red. **Ajustar** encuadra las fechas del proyecto. El calculo no equivale a una prediccion del cierre real: usa duraciones y dependencias, sin fechas impuestas, calendarios laborales ni restricciones de recursos.

Se reutilizan `GanttMaster.computeCriticalPath` y `Task.setLatest` del proveedor sobre una red plana de tareas finales. Los hitos tienen duracion cero en esa red, evitando la limitacion del calculo original sobre tareas de calendario. Las agrupaciones se excluyen. No se ejecuta el motor nativo de reprogramacion al cargar enlaces.

No se presenta un resultado como valido si faltan fechas, hay ciclos, referencias incorrectas o relaciones incumplidas. Se limita el calculo interactivo a 300 tareas y 100000 recorridos de sucesoras para evitar bloqueos con redes excesivamente complejas. Si se elimina una predecesora desde otra vista, la referencia se marca como invalida; debe desmarcarse en el editor antes de volver a analizar.

## Guardado y concurrencia

`advanced-gantt-store.mjs` usa una transaccion sobre `projects/{id}`, comprueba el perfil activo admin o leader asignado y compara los datos originales contra la referencia del borrador. Un cambio concurrente bloquea el guardado. Las reglas Firestore existentes no se modifican.

La misma escritura registra `scheduleHistory` con usuario, fecha y antes/despues; conserva los ultimos 30 guardados. Se verifica el resultado con `getDocFromServer` antes de mostrar exito y refrescar las vistas. Si el guardado se acepta pero falla la verificacion, se informa y se bloquea el reintento hasta revisar/recargar. Se rechazan documentos estimados mayores de 850 KB.

## Aislamiento y dependencias

`advanced-gantt.js` mantiene borrador y modales en Projects. El iframe no recibe credenciales Firebase y solo solicita cambios de fechas con proyecto, tarea y token de sesion. El contenedor valida origen, ventana emisora, permisos, registro y fechas. Los controles nativos de edicion del proveedor siguen deshabilitados; los gestos propios solo proponen cambios al borrador.

El iframe comparte origen y no es una frontera frente a codigo malicioso del mismo origen. Se sirven recursos locales de confianza y se escapan nombres y responsables. Al cerrar sesion se eliminan iframe y borradores.

jQueryGantt proviene de la carpeta local jQueryGantt-master, de Roberto Bicchierai / Silvia Chelazzi, Open Lab / Twproject. Licencia MIT preservada en `vendor/jquery-gantt/license.txt` y cabeceras. Las adaptaciones estan en `viewer.*`; el motor se conserva sin editar. jQuery 3.7.1 y jQuery UI 1.13.3 se sirven localmente con sus licencias. `advanced-gantt-assets.js` enumera los recursos PWA.

## Pruebas

Ejecuta `node --test tests/advanced-gantt-network.test.mjs tests/advanced-gantt-plan.test.mjs tests/advanced-gantt.test.mjs tests/schedule-import.test.mjs`.

Resultado: 35 pruebas automaticas aprobadas, incluido el CPM original con bifurcacion, holgura y un hito de duracion cero. Tambien se prueban ciclos, autorreferencias, referencias eliminadas, IDs tras reordenar, proteccion de concluidas, permisos y concurrencia. En navegador con Firebase simulado se comprobaron crear/quitar dependencias, convertir a hito, historial, guardar/recargar, flechas SVG, resaltado critico, rechazo de ciclo, recalculo del borrador, escritorio y movil. No se realizaron escrituras productivas ni publicacion de esta etapa.
