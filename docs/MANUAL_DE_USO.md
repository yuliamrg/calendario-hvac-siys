# Manual de uso — SIYS Sync

## 1. Abrir y reconocer el cronograma

Abra `dist/calendario-hvac-siys.html` en Chrome o Microsoft Edge. La aplicación
funciona sin servidor y sin conexión. En **Configuración > Nombre del cronograma** registre el nombre
del cronograma y el coordinador; estos datos aparecerán en los respaldos y en
las imágenes exportadas.

La revisión aumenta con los cambios operativos. Cambiar de mes, buscar o filtrar
no cambia la revisión.

## 2. Cargar la base operativa

1. Abra **Gestionar > Actualizar base operativa**.
2. Seleccione `Base_operativa_HVAC_SIYS.xlsx`.
3. Revise nuevos, actualizados, ausentes y advertencias.
4. Confirme la importación.

Si no tiene un libro base, use **Gestionar > Descargar plantilla de Base Operativa**.
El archivo incluye las hojas obligatorias, la hoja opcional de pistas de equipos y
una hoja de instrucciones. Es una plantilla vacía: no reemplaza la fuente vigente
ni contiene datos operativos actuales.

La aplicación sólo lee campos permitidos de clientes, sedes, ciudades,
responsables y pistas de cobertura. No modifica el Excel, no borra registros
locales ausentes y excluye documentos, teléfonos, correos y otros datos
personales. Consulte [BASE_OPERATIVA.md](BASE_OPERATIVA.md) para el esquema.

## 3. Crear y administrar actividades

Arrastre un cliente o sede a una fecha, haga clic en el fondo del día o pulse
**Nueva actividad**. La tarjeta contiene fecha, cliente, sede, ciudad, uno o
varios responsables, tipo de servicio, estado y observaciones.

En **Cliente**, **Sede** y **Buscar responsable** se puede escribir el valor
completo o elegir una sugerencia. Si un nombre no existe, la aplicación crea el
registro manual necesario junto con la actividad en una sola operación; para
responsables nuevos se debe indicar si son de nómina o contratistas.

Los servicios disponibles son mantenimiento preventivo, mantenimiento
correctivo, llamada de emergencia, diagnóstico, garantía y administrativo. En la
vista mensual, la tarjeta conserva una altura fija: la primera línea reúne el
código corto (`MP`, `MC`, `EM`, `DG`, `GA` o `AD`), el cliente y un resumen de
responsables; la segunda muestra la sede o ciudad. Cuando hay varios técnicos se
muestran iniciales y un contador (`+N`) para mantener la lectura compacta. El
nombre completo del cliente, sede y técnicos se conserva en el detalle y la
información accesible de la tarjeta. La tooltip de la tarjeta muestra únicamente
las observaciones. Los estados son: Programada,
Confirmada, En ejecución, Terminada, No ejecutada, Cancelada y Por programar.
Una actividad confirmada exige al menos un responsable. El indicador `↪` junto
al código de servicio identifica una tarjeta reprogramada.

### Bandeja Pendiente

La tercera pestaña del banco es **Pendiente** y reúne actividades por programar.
Use **Nuevo pendiente** para crear una tarjeta sin fecha o, desde el detalle de
una actividad Programada o Confirmada, pulse **Enviar a Pendiente**. También
puede arrastrar una tarjeta del calendario hasta la zona donde aparecen las
tarjetas Pendiente. Las actividades En
ejecución, Terminadas, No ejecutadas y Canceladas no pueden enviarse allí.

En una actividad multifecha puede enviar sólo ese día (la tarjeta queda
independiente) o **Toda la actividad**. Esta última opción conserva una tarjeta
representante, elimina las demás fechas y requiere confirmación; ambas
operaciones se pueden **Deshacer**. Una tarjeta Pendiente siempre tiene
`date: null`, no conserva `seriesId` y muestra el estado Por programar.

Para devolverla al calendario, use **Asignar fecha** o arrástrela a un día.
Domingos y festivos requieren una confirmación adicional. Al asignar fecha la
tarjeta vuelve automáticamente a Programada y queda como actividad de una sola
fecha.
Una actividad confirmada exige al menos un responsable.

Un rango genera tarjetas independientes enlazadas. Los domingos y festivos
colombianos se omiten inicialmente; la vista previa permite incluirlos. Cada
tarjeta se puede mover o editar después sin alterar las demás. El estado puede
aplicarse al día, desde ese día en adelante o a toda la actividad.

Las tarjetas terminadas se muestran opacas. Nómina, contratistas y equipos
mixtos tienen estilos distintos.

### Varias tarjetas en un mismo día

El calendario muestra hasta tres tarjetas por día. Si existen más, conserva las
tres primeras y muestra una pila visual con miniaturas de las tarjetas
adicionales, su código de servicio y su estado. Pulse la pila para abrir la
agenda completa del día. La agenda respeta los filtros activos y el mismo orden
del calendario; en teléfono la agenda diaria muestra todas las tarjetas.

Con edición habilitada puede arrastrar una tarjeta sobre otra para insertarla antes
o después, tanto en el calendario como dentro de la agenda completa del día. El
orden queda guardado en el almacenamiento del canal: IndexedDB en modo local o
Supabase en stable/beta cloud. En el detalle de la tarjeta también están
disponibles **Primera**, **Anterior**, **Siguiente** y **Última** para teclado o
táctil. Si hay filtros activos, quítelos antes de reordenar para no ocultar parte
del grupo.

## 4. Selección y edición múltiple

Marque las casillas de las tarjetas o use `Ctrl`/`Cmd` al hacer clic.

- **Mover:** conserva las distancias relativas o reúne todo en una fecha.
- **Cambiar estado:** modifica sólo las tarjetas seleccionadas.
- **Editar campo:** cambia servicio, estado, responsables, ciudad u
  observaciones. Los responsables se pueden reemplazar, agregar o quitar; las
  observaciones se pueden reemplazar, anexar o vaciar.
- **Eliminar:** exige confirmación y permite deshacer una vez.

Cada operación es atómica: si una tarjeta quedaría inválida, no cambia ninguna.

### Mover, duplicar o ampliar al arrastrar

Al soltar una tarjeta en otra fecha, SIYS Sync pregunta qué operación realizar:

- **Mover:** conserva la misma tarjeta y cambia su fecha.
- **Duplicar:** crea una copia independiente con estado Programada.
- **Ampliar:** crea otro día de la misma actividad. Cada día conserva un ID
  propio y puede moverse por separado, pero queda vinculado a los demás.
- **Cancelar:** no realiza cambios.

Al editar una actividad ampliada se puede aplicar cliente, sede, ciudad,
responsables, servicio y observaciones sólo al día o a toda la actividad. La
fecha siempre pertenece a una tarjeta concreta y el estado conserva su alcance
independiente. **Ampliar** abre la fecha de ampliación y una fecha final
opcional: si se deja vacía se conserva la ampliación de un solo día; si se
completa, se aplica el rango, se conservan las fechas existentes y se puede
elegir entre ampliar la misma serie o duplicar tarjetas independientes.
Ampliar sólo está disponible al arrastrar una tarjeta. Soltarla en su fecha
actual no abre el diálogo ni genera historial.

Si se intenta mover o editar una tarjeta de una actividad ampliada hacia otra
fecha ya ocupada por esa misma actividad, la operación se rechaza sin cambios y
se muestra el conflicto.

## 5. Filtros y exportaciones

La búsqueda libre revisa cliente, sede, ciudad, servicio, estado, bandeja,
observaciones y responsables. **Filtros** permite seleccionar varias ciudades,
clientes, sedes, responsables, servicios, estados y bandejas. Dentro de una categoría se
acepta cualquiera de los valores; entre categorías deben cumplirse todos.
Las categorías Cliente, Sede y Responsable incluyen un buscador propio dentro del
diálogo que filtra en vivo las opciones visibles. Es temporal: se vacía al cerrar
el diálogo y no altera los filtros ya seleccionados, que permanecen marcados aunque
la búsqueda los oculte.

Los chips muestran los filtros activos y permiten retirarlos individualmente.
El bloque **Rango de fechas** permite elegir un día exacto usando la misma fecha
en ambos campos o un intervalo inclusivo.
Las opciones sin resultados bajo los demás filtros quedan deshabilitadas.

- **CSV:** descarga todas las actividades fechadas de la bandeja Calendario del
  mes seleccionado, sin aplicar la búsqueda ni los filtros visibles. Incluye
  todos los estados; las actividades Pendiente se descargan por separado. Si
  el mes no tiene filas, el archivo conserva los encabezados.
- **CSV de pendientes:** descarga por separado las actividades sin fecha para
  revisarlas en Excel; el listado mensual nunca incluye estas tarjetas.
- **Imagen de pendientes:** crea un resumen visual de las tarjetas pendientes
  visibles, con contador, nombres completos de técnicos, estado y convención de
  códigos.
- **Imagen del día:** desde la agenda diaria o el detalle completo de un día,
  descarga sólo las actividades visibles de esa fecha y muestra los nombres
  completos de los técnicos. También está disponible en **Compartir > Descargar
  imagen del día**, donde se elige la fecha antes de descargar. Respeta los
  filtros activos.
- **PNG:** crea una imagen horizontal a escala 2 con nombre, coordinador, mes,
  filtros, festivos, la información operativa de las tarjetas y una leyenda de
  servicios, estados y convenciones, incluso en días densos.
- **Descargar copia del cronograma:** crea la copia portable completa
  (internamente es un archivo JSON).

En **Gestionar > Normalizar textos visibles** se pueden seleccionar actividades,
catálogos y datos de identificación. Sólo se cambia texto visible a mayúscula
inicial y resto en minúscula; identificadores, fechas, códigos, estados, tipos e
historial permanecen protegidos. La operación queda registrada y se puede deshacer.

## 6. Importar programación con plantilla

1. Pulse **Descargar plantilla de programación** y abra
   `plantilla_programacion_SIYS-Sync.xlsx`.
2. Conserve las hojas `Programacion`, `Catalogos` e `Instrucciones`.
3. Reemplace la fila de ejemplo y guarde el archivo.
4. Pulse **Cargar programación desde Excel** y revise la vista previa.
5. Corrija las filas con error. Las filas válidas se pueden importar en una
   sola operación con opción de deshacer.

Columnas de `Programacion`:

| Columna | Regla |
| --- | --- |
| `FechaInicio` | Obligatoria, fecha inicial |
| `FechaFin` | Opcional; vacía equivale a un día |
| `Bandeja` | Opcional para compatibilidad; `Calendario` o `Pendiente` |
| `Cliente` | Coincidencia exacta; opcional sólo en Administrativo |
| `Sede` | Coincidencia exacta dentro del cliente; opcional sólo en Administrativo |
| `Ciudad` | Obligatoria para servicios operativos; se completa desde la sede si está vacía |
| `Responsables` | Nombres exactos separados por `;` |
| `TipoServicio` | Uno de los seis tipos admitidos |
| `Estado` | Uno de los siete estados admitidos |
| `Observaciones` | Texto opcional |
| `IncluirNoLaborables` | `Sí` o `No` |

Si `Bandeja` se omite, la fila se interpreta como Calendario. Una fila
Pendiente debe venir sin FechaInicio ni FechaFin y con estado Por programar;
una fila Calendario debe tener fecha y no puede usar Por programar.

La importación no crea clientes, sedes ni responsables faltantes. Reporta
ambigüedades, duplicados y fechas no laborables omitidas. Los duplicados se
omiten por defecto y se pueden incluir expresamente.

## 7. Persistencia, pestañas y copias de seguridad

El archivo local usa IndexedDB dentro del perfil del navegador y del origen.
Las publicaciones de GitHub Pages guardan el documento autenticado en
Supabase:

- el archivo local, estable y beta tienen almacenamientos separados;
- Chrome y Edge no comparten datos;
- dos perfiles del mismo navegador no comparten datos;
- copiar la carpeta HTML no copia la programación local;
- stable usa `calendario-hvac-siys` y beta usa `calendario-hvac-siys-beta` dentro
  del mismo proyecto Supabase.

### Primer acceso cloud

En stable o beta, cuando aparezca **Conectar con SIYS Sync**:

1. Para una cuenta existente, escriba correo y contraseña y pulse **Iniciar
   sesión**.
2. Para un acceso nuevo, pulse **Crear una cuenta**, registre el nombre visible,
   correo y una contraseña de al menos seis caracteres. Si la instalación pide
   confirmar el correo, hágalo y después inicie sesión.
3. Seleccione el cronograma en **Cronograma**. El botón **Actualizar lista de
   cronogramas** vuelve a consultar los cronogramas disponibles.
4. Con la sesión iniciada, **Cambiar contraseña** permite actualizar la clave:
   escriba la contraseña actual, la nueva y su confirmación. La nueva debe tener
   al menos seis caracteres y ser diferente de la actual.
5. Use **Cerrar sesión** al terminar en un equipo compartido.

El cambio de contraseña requiere recordar la contraseña actual. Si se olvidó y
no es posible iniciar sesión, todavía no existe recuperación automática por
correo; la coordinación debe reiniciarla desde la administración de Supabase.

La autenticación permite acceder al canal, pero no debe interpretarse como
confidencialidad por usuario. No cargue información sensible sin confirmar las
políticas de acceso del proyecto cloud.

**Proteger almacenamiento** solicita persistencia al navegador. La concesión
reduce la posibilidad de liberación automática, pero no garantiza una copia de
seguridad. Use **Descargar copia del cronograma** regularmente y guárdela fuera
de la carpeta temporal.

En el modo local, sólo una pestaña edita. Las demás quedan en lectura y pueden
filtrar, imprimir y exportar. **Tomar control** transfiere la edición. Si la
pestaña editora se cierra o falla, otra recupera el control tras unos 15
segundos. En stable/beta cloud no hay este bloqueo entre pestañas: dos cambios
simultáneos se controlan mediante la revisión remota. Si aparece un conflicto,
recarga el cronograma, revisa la versión más reciente y vuelve a aplicar sólo
los cambios necesarios.

Al restaurar se muestran cronograma, coordinador, revisión y antigüedad. La
restauración reemplaza el documento, no mezcla versiones, y conserva una copia
de recuperación local. Se aceptan respaldos heredados de `v0.1.0`.

### Añadir sin reemplazar

**Gestionar > Combinar otra copia** prepara una combinación y muestra nuevos,
actualizados, registros idénticos y conflictos antes de guardar. La operación:

- conserva el nombre, coordinador, filtros y mes del cronograma actual;
- remapea clientes, sedes, responsables y series equivalentes;
- nunca elimina registros porque no aparezcan en el archivo;
- usa `updatedAt`: gana el más reciente y en empate se conserva el actual;
- se guarda como una sola revisión y permite Deshacer.

El respaldo identifica su canal `local`, `stable` o `beta`. Si se añade en otro
canal, SIYS Sync muestra una advertencia, pero el archivo sigue siendo portable.

### Colores de tarjetas

En **Configuración > Colores de tarjetas** elige qué representa el color de cada
tarjeta: tipo de responsable (la opción de siempre), tipo de servicio, estado,
responsable o cliente. Cada valor tiene un color de una gama de 10; el selector
funciona con teclado (flechas) y cada muestra tiene su nombre. Los cambios se
aplican al instante, se guardan en este navegador (no en el cronograma ni en las
copias) y **Restablecer colores** vuelve al estado original. Una tarjeta con
varios responsables se parte con los colores de los dos primeros; el gris se
reserva para "sin responsable". Las imágenes PNG (mes, día y
pendientes) usan los mismos colores, también en tema oscuro, y su sección
**Convenciones** lleva muestras de color del modo activo, sin truncar: en orden
fijo (servicio MP a AD, estados, personas y clientes por nombre; el gris al
final) y sólo con los valores presentes en lo exportado. La leyenda de **Ayuda**
y el catálogo (puntos de Responsables y muestras de Clientes) siguen el mismo
modo. En Responsable y Cliente, cada valor recibe la primera vez que se usa el
color menos usado del cronograma actual y esa asignación se guarda en este
navegador, así que agregar gente no cambia los colores ya asignados. La
impresión siempre usa los colores claros.

La preferencia es **por navegador**: no viaja en las copias de respaldo ni en
Combinar/Recuperar, no se comparte entre equipos y se borra con "Borrar y
empezar de cero" si se marca *Restablecer también las preferencias visuales*.

### Estable y beta

La raíz de GitHub Pages y `/beta/` sirven Web `0.19.1` hasta que se publique
la beta `0.20.0-beta.5`, que rediseña el modo oscuro y hace que las tarjetas del
mes escalen con el zoom del navegador.
Ambos usan Supabase Auth y la base cloud compartida, con calendarios lógicos
independientes.
La versión visible y el `channel` del respaldo deben comprobarse antes de
trasladar datos. Los datos
locales no se copian a un calendario cloud que ya tenga datos: deben exportarse
como JSON y recuperarse dentro del canal autorizado, salvo la migración inicial
protegida descrita a continuación.

Al actualizar la stable por primera vez, SIYS Sync puede trasladar
automáticamente su documento IndexedDB anterior si el calendario Supabase está
vacío. Conserva la copia local, no reemplaza un calendario cloud que ya tenga
datos y no repite la migración después de **Borrar y empezar de cero**.

### Reiniciar el navegador

En **Gestionar > Borrar y empezar de cero**, escriba `REINICIAR`. SIYS Sync
descarga una copia y después elimina el documento activo y su recuperación en ese
origen. La opción adicional restablece preferencias visuales como el estado del
banco. Las demás pestañas reciben una notificación y recargan el documento
vacío para no reintroducir información anterior.

## 8. Apariencia

En **Configuración > Tema** puede cambiar directamente entre **Sistema**,
**Claro** y **Oscuro** con cada clic; la preferencia se conserva por canal.
La primera apertura usa Sistema. Después se recuerda la elección. Sistema sigue
la preferencia de Chrome, Edge o Windows y reacciona si esta
cambia mientras la aplicación está abierta. La elección se guarda únicamente
como preferencia visual del canal actual: no aumenta la revisión, no entra en
respaldos JSON y no se mezcla entre local, estable y beta.

La exportación PNG respeta el tema que esté activo. La impresión siempre usa
una presentación clara para conservar legibilidad y ahorrar tinta, aunque la
interfaz esté en modo oscuro.

## 9. Teléfonos y tabletas

En pantallas de hasta 899 px de ancho, SIYS Sync usa una agenda diaria como
vista principal. Use **Anterior**, **Hoy** y **Siguiente** para cambiar de fecha
y **Nueva actividad** para crear en el día mostrado. **Ver mes** abre un
selector mensual superpuesto; tocar una fecha cierra el selector y muestra su
agenda sin abrir el formulario. **Más** agrupa Banco, Gestionar, Compartir y
Configuración.

El Banco abre el catálogo como panel lateral. Como alternativas táctiles, las
tarjetas de la agenda abren el detalle, donde están **Editar tarjeta**,
**Mover · Duplicar · Ampliar**,
**Actualizar estado**, **Descargar imagen** y **Eliminar**. El botón de descarga
genera la imagen del día seleccionado con los nombres completos de los técnicos.
Al organizar una actividad se elige la
fecha y luego una acción independiente: no es necesario arrastrar. Mover y
Ampliar se deshabilitan si se elige el mismo día; Duplicar sigue disponible.

En tablet horizontal y escritorio se conserva el tablero completo de siete
columnas. En pantallas bajas, el calendario y la agenda tienen desplazamiento
propio. La exportación CSV, PNG, JSON y la impresión no cambian por el tamaño
de pantalla.

## 10. Solución de problemas

Los nombres descargados permiten reconocer el contenido sin conocer su formato:

- `YYYY-MM-DD_HH-mm-ss_respaldo-cronograma_<nombre>.json`;
- `YYYY-MM_programacion_<nombre>.csv`;
- `YYYY-MM_cronograma_<nombre>.png`;
- `YYYY-MM-DD_actividades_<nombre>.png`;
- `plantilla_programacion_SIYS-Sync.xlsx`.

- **No guarda:** descargue JSON inmediatamente, compruebe que IndexedDB esté
  habilitado y que el navegador tenga espacio.
- **Sólo lectura:** cierre la pestaña editora o use **Tomar control** después de
  confirmar que nadie esté ingresando datos.
- **Cliente o responsable no aparece:** reimporte la Base Operativa o actívelo
  desde el catálogo.
- **Excel rechazado:** descargue una plantilla nueva y no cambie encabezados ni
  nombres de hojas.
- **PNG sin una tarjeta esperada:** revise chips y búsqueda; la imagen respeta
  la vista filtrada.
- **Cambio de equipo o navegador:** exporte JSON en el origen anterior y
  restáurelo en el nuevo.
