# STC Projects

<img src="stc-emblem.png" alt="Emblema STC" width="80" height="80">

Aplicación de **STC Suite** para gestionar proyectos, entregables, actividades y cronogramas. Incluye seguimiento de avance, responsables, prioridades, reportes y planificación mediante Gantt.

**Versión publicada: v59.**

**[Abrir STC Projects](https://meredeitor.github.io/proyectos-sgi/)**

## Funciones principales

- Proyectos con objetivo, cliente o área, líder y equipo de trabajo.
- Entregables y actividades con responsable, vencimiento, prioridad y estado.
- Vistas **Tabla principal**, **Gantt** y **Kanban**.
- Ribbon compacto con botones de iconos y tooltips, selector de proyecto e indicadores.
- Búsqueda y filtros por estado, prioridad, responsable y riesgo. En móvil, los filtros son plegables.
- Edición de actividades desde la tabla y desde el formulario del entregable.
- Importación de cronogramas JSON con validación, vista previa y confirmación.
- Gantt con fechas planificadas, dependencias, hitos, ruta crítica y pantalla completa.
- Reporte ejecutivo para impresión/PDF y reporte detallado para Excel.
- Autenticación, administración de usuarios y acceso por rol.
- Instalación como PWA y caché de los recursos de la aplicación.

El apartado **Mi trabajo** está temporalmente oculto; su código y funcionamiento se conservan.

## Flujo de trabajo

1. Inicia sesión con una cuenta activa.
2. Crea o selecciona el proyecto y captura su equipo.
3. Agrega entregables y sus actividades, o importa un cronograma.
4. Asigna responsables, fechas y prioridades.
5. Actualiza las actividades y consulta el avance en las distintas vistas.
6. Revisa la planificación en Gantt y genera los reportes.

Los responsables se capturan en el equipo de cada proyecto: **no necesitan una cuenta de acceso** a la aplicación.

Al editar una actividad desde **Editar entregable**, los cambios se mantienen en el borrador del formulario y se guardan al pulsar **Guardar** en el entregable. Cancelar ese formulario descarta esos cambios. La edición de una actividad desde la tabla utiliza su propio botón **Guardar actividad**.

## Cálculo de avance

El porcentaje de cada entregable corresponde a sus actividades completadas respecto del total. Un entregable sin actividades muestra 0%.

El avance del proyecto es el **promedio aritmético de los porcentajes de todos sus entregables**, con el mismo peso para cada uno, sin importar cuántas actividades contenga.

```text
Avance del proyecto = suma de los porcentajes de los entregables / número de entregables
```

Por ejemplo, entregables con 10%, 50% y 0% producen un avance de proyecto de **20%**. El resultado se redondea a un porcentaje entero; un proyecto sin entregables muestra 0%.

El cálculo considera todo el proyecto, aunque se apliquen filtros, y se comparte con los reportes PDF y Excel. El indicador de entregables completados se mantiene independiente.

## Importar un cronograma

1. Selecciona el proyecto destino y pulsa el icono **Importar cronograma**.
2. Carga un archivo JSON o pega su contenido.
3. Revisa la validación, los responsables y la vista previa.
4. Elige agregar únicamente nuevos, agregar y actualizar existentes, o seleccionar cambios individualmente.
5. Confirma los cambios y espera la verificación del guardado en el servidor.

Recursos disponibles:

- [Plantilla de cronograma JSON](imports/plantilla-cronograma.json).
- [Prompt para preparar un cronograma con IA](imports/prompt-cronograma.txt).

El formato de importación es JSON; los archivos Excel no se importan directamente.

## Planificación Gantt

- Planificación de inicio, compromiso y duración en días calendario.
- Borrador de cambios con revisión y confirmación antes de guardar.
- Desplazamiento y ajuste de barras de tareas pendientes.
- Dependencias fin a inicio, hitos explícitos y análisis de ruta crítica con holguras.
- Controles para expandir, contraer, ajustar, hacer zoom y entrar en pantalla completa.
- Historial de reprogramación y comprobación de cambios concurrentes.

No hay calendario laboral ni reprogramación automática en cascada. Los registros concluidos están protegidos frente a la reprogramación. La ruta crítica requiere una red válida y fechas suficientes.

Consulta las reglas, limitaciones y detalles técnicos en [Documentación del Gantt](ADVANCED-GANTT.md).

## Acceso y datos

La aplicación utiliza **Firebase Authentication** con correo y contraseña y **Cloud Firestore** para los datos.

Los perfiles se guardan en `users` con los campos `email`, `name`, `role` y `status`.

| Rol | Acceso |
| --- | --- |
| `admin` | Administración de usuarios y acceso a todos los proyectos. |
| `leader` | Acceso a los proyectos cuyo `leaderEmail` coincide con su correo. |

Estados de cuenta: `pending`, `active` y `disabled`. Una cuenta nueva queda pendiente de autorización. Para el primer acceso administrativo, activa el perfil y asigna `role: "admin"` desde Firebase Console.

Los proyectos se guardan en `projects`, con sus entregables y actividades. La configuración Firebase está en `app.js`; los dominios autorizados y las reglas de Firestore se administran en Firebase. No se deben abrir las reglas a acceso público para resolver problemas de permisos.

La PWA almacena recursos de la interfaz, pero **no garantiza la edición y el guardado sin conexión**. La autenticación y las operaciones verificadas contra el servidor requieren conectividad.

## Ejecución local

Es una aplicación estática con módulos JavaScript, sin proceso de compilación. Debe servirse por HTTP; no abrir `index.html` mediante `file://`.

Con Node.js y npm disponibles:

```powershell
npx http-server . -p 4173 -c-1
```

Abre [http://localhost:4173](http://localhost:4173). Si el puerto está ocupado, utiliza otro. La primera ejecución puede descargar `http-server`.

Para usar otra instancia de Firebase, configura `app.js`, habilita correo/contraseña en Authentication, autoriza el dominio de desarrollo y configura Firestore y sus reglas.

## Pruebas

Ejecuta con Node.js 18 o posterior:

```powershell
node --test tests/project-progress.test.mjs tests/advanced-gantt-network.test.mjs tests/advanced-gantt-plan.test.mjs tests/advanced-gantt.test.mjs tests/schedule-import.test.mjs
```

La v59 se publicó con **40 pruebas automáticas aprobadas**, además de revisión en navegador de escritorio y móvil con Firebase simulado, sin escrituras sobre datos productivos.

## Publicación

GitHub Pages publica desde la rama **main**, carpeta raíz del repositorio. Los cambios confirmados y enviados a esa rama disparan el despliegue.

Al cambiar código o recursos de la app, actualiza las versiones correspondientes en `index.html`, las importaciones y el listado de recursos y nombre del caché en `service-worker.js`. Los cambios exclusivos de documentación no requieren incrementar la versión de la aplicación.

Después del despliegue, verifica la versión visible. Si se muestra una anterior, recarga con **Ctrl + F5**.

## Tecnologías y licencias

- HTML, CSS y JavaScript con módulos ES.
- Firebase Authentication y Cloud Firestore.
- Service Worker y manifiesto PWA.
- jQueryGantt, jQuery y jQuery UI, servidos localmente: [licencia de jQueryGantt](vendor/jquery-gantt/license.txt) y avisos en los archivos del proveedor.
- Iconos Lucide, servidos localmente: [licencia](vendor/lucide-LICENSE).



