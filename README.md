# SIYS Sync

Platform Architecture V2 está completa: identidades, estructura física y
releases independientes. SIYS Sync Web `0.20.0-beta.5` (en `main`, beta) rediseña
el modo oscuro (tema G3 · Barra de marca) y hace que las tarjetas del mes
escalen con el zoom; la versión estable vigente es `0.19.1`, que promueve la beta certificada
`0.19.1-beta.1`, con correcciones compatibles para acceso a Configuración/Ayuda
en móvil horizontal y rendimiento de catálogos de filtros grandes. Conserva la
confirmación por generación, protección de salida interactiva y respaldo manual
recuperable de `0.19.0`; el reset destructivo permanece bloqueado si
`flushSave()` falla.
La beta anterior `0.19.0-beta.1` agregó búsqueda temporal en los filtros.
Calendary CLI permanece independiente en `0.18.0-beta.1`.

| Producto | Autoridad | Tag | Distribución |
| --- | --- | --- | --- |
| SIYS Sync Web | `apps/web/package.json` + `WEB_VERSION` | `web-v<version>` | GitHub Pages: raíz stable y `/beta/` desde main |
| Calendary CLI | `apps/cli/package.json` + `CLI_VERSION` | `cli-v<version>` | GitHub Release con ZIP autónomo y SHA-256 |
| Platform | `packages/platform`, privado `0.0.0` | Sin tags propios | Runtime compartido interno |

La raíz privada no tiene versión: orquesta npm workspaces, scripts, bin y
Node >=20. `npm run cli` y los comandos habituales siguen funcionando.
Supabase permanece como backend compartido, sin cambios.

Los tags históricos son inmutables. El tag certificado `web-v0.19.1` identifica
la release Web estable y `stable-version.txt` lo señala. La raíz estable y
`/beta/` sirven `0.19.1` hasta que se publique `0.20.0-beta.5`. No se crea una
GitHub Release para Web.

Para instalar CLI, descargue `calendary-cli-0.18.0-beta.1.zip` de su
[GitHub Release](https://github.com/yuliamrg/calendario-hvac-siys/releases),
extraiga y, con Node.js >=20, ejecute desde la carpeta:

```powershell
node bin/calendary.js --version
node bin/calendary.js --help
```

El ZIP incluye Platform y no requiere clonar ni instalar workspaces. La
primera publicación se realizó con `cli-v0.18.0-beta.1`; su GitHub Release se
conserva sin cambios en esta promoción de Web. `main` ya incluye cambios de CLI
sin publicar (`cloud export-backup`, de solo lectura), pendientes de la
siguiente versión de la CLI; constan en `[Unreleased]` de
[CHANGELOG.md](CHANGELOG.md). Consulte [CLI](docs/CLI.md) y
[build y release](docs/BUILD_RELEASE.md).

`document.appVersion` es metadato legado opaco; la compatibilidad del documento
la determina `schemaVersion` y la del respaldo, `formatVersion`.

Herramienta para programar servicios HVAC en un calendario mensual. El
entregable listo para usar es:

`dist/calendario-hvac-siys.html`

El archivo abierto con doble clic conserva un modo local sin instalación y
guarda la información mediante IndexedDB. La publicación HTTP construida con
las variables de Supabase usa Auth, PostgREST y la base compartida del proyecto
cloud; el frontend sigue siendo un artefacto estático que puede servirse desde
GitHub Pages o desde el VPS.

El HTML servido en `localhost`, `127.0.0.1` o `::1` también se identifica como
canal local: conserva IndexedDB y hereda la interfaz visual aprobada de la beta.
Sólo las rutas pública estable y beta activan Supabase.

Web estática y CLI son clientes distintos del mismo backend Supabase. La CLI
`calendary` corre localmente bajo Node.js >=20 desde `apps/cli/bin/calendary.js`;
no está incluida en el HTML ni servida por GitHub Pages.

El repositorio también incluye la CLI `calendary`. Para operar el calendario
exige `--source cloud`: Supabase es la única autoridad y la CLI lee o muta el
documento cloud mediante la misma operación atómica de persistencia, sin
acceder directamente a IndexedDB. Los archivos JSON sólo entran como operando
(`--backup-file`, `--payload-file`) o salida (`--csv-output`). Consulte la
[guía de la CLI](docs/CLI.md), el
[contrato compartido](docs/CONTRATO_CALENDARIO.md) y el
[runbook de respaldos](docs/OPERACION_RESPALDOS_JSON.md).

La Web también puede abrirse desde GitHub Pages. El workflow de Pages construye con
Supabase y los datos dejan de depender del navegador. El archivo local sigue
usando IndexedDB para conservar una ruta offline y de recuperación; la opción
**Descargar copia del cronograma** permite trasladar una programación local al
entorno cloud mediante **Recuperar una copia**.

GitHub Pages ofrece dos canales:

- estable: `https://yuliamrg.github.io/calendario-hvac-siys/`;
- beta: `https://yuliamrg.github.io/calendario-hvac-siys/beta/`.

Stable y beta usan la base administrada de Supabase con calendarios lógicos
separados: `calendario-hvac-siys` para la raíz estable y
`calendario-hvac-siys-beta` para `/beta/`. Probar la beta no reemplaza el
cronograma operativo. En la primera apertura de stable, los datos heredados de
su IndexedDB se trasladan una sola vez si el calendario cloud está vacío; la
copia local se conserva y un cloud con datos nunca se sobrescribe.

## Primer uso

1. Abra `dist/calendario-hvac-siys.html`.
2. Abra **Gestionar > Actualizar base operativa** y seleccione
   `Base_operativa_HVAC_SIYS.xlsx`.
3. Revise la vista previa y confirme la importación.
4. Arrastre una sede desde el banco a un día o haga clic en el fondo del día.
5. Complete la tarjeta y guárdela.
6. Use **Descargar copia del cronograma** al terminar una carga importante.

La importación sólo lee clientes, sedes, ciudades, responsables y pistas
operativas permitidas. No elimina registros locales, no reemplaza campos
personalizados y no importa cédulas, NIT, correos ni contactos.

## Operación

- El calendario empieza en lunes y muestra domingos y festivos colombianos.
- Una tarjeta admite varios responsables, separados entre nómina y
  contratistas.
- Los tipos incluyen Preventivo, Correctivo, Emergencia, Diagnóstico, Garantía
  y Administrativo; los estados incluyen Programada, Confirmada, En ejecución,
  Terminada, No ejecutada, Cancelada y Por programar.
- La pestaña **Pendiente** funciona como bandeja de actividades sin fecha.
  Son actividades por programar: permite crear, enviar o arrastrar una tarjeta
  desde el calendario, asignar fecha o arrastrarla al calendario; una
  actividad multifecha puede independizarse por día o convertirse completa con
  confirmación y Deshacer.
- Puede seleccionar varias tarjetas con su casilla o con `Ctrl`/`Cmd`, moverlas
  juntas o cambiarles el estado.
- Un día muestra hasta tres tarjetas. Si hay más, aparece una pila visual con
  miniaturas de las tarjetas adicionales, códigos de servicio y estados; al
  pulsarla se abre la agenda completa del día. Las tarjetas del mismo día se
  pueden reordenar arrastrando desde el calendario o desde la agenda del día,
  o con los controles Primera, Anterior, Siguiente y Última; el orden se conserva
  al recargar.
- Con teclado, entre al calendario con `Tab` y recorra las fechas con las
  flechas; `Enter` abre una nueva actividad en la fecha enfocada.
- Un servicio de varios días crea tarjetas independientes vinculadas. Después
  puede editar una fecha, las fechas futuras o toda la serie.
- Al arrastrar una tarjeta a otro día puede **Mover**, **Duplicar** o
  **Ampliar**. Ampliar conserva tarjetas diarias independientes, pero enlaza
  sus datos comunes. Soltar en otra tarjeta del mismo día permite reordenarla.
- **Compartir** permite descargar el CSV de pendientes, imágenes de pendientes,
  de un día específico y del calendario con la información de las tarjetas y su
  leyenda. **Descargar imagen del día** pregunta la fecha antes de generar el PNG.
- En teléfono y tablet vertical, la agenda diaria es la vista principal.
  **Ver mes** abre un selector superpuesto y **Más** agrupa Banco, Gestionar,
  Compartir y Configuración. El detalle ofrece alternativas táctiles para Mover, Duplicar,
  Ampliar, Editar y Cambiar estado sin depender del arrastre.
- En tablet horizontal y escritorio se conserva el tablero completo; los temas
  Claro, Oscuro y Sistema funcionan en todos los tamaños.
- El banco se puede ocultar y tiene desplazamiento propio.
- Domingos y festivos se excluyen inicialmente de los rangos; la vista previa
  permite incluir fechas específicas.
- Los cierres manuales y las excepciones laborales se administran con el botón
  **Festivos y ajustes** (símbolo `◉`).
- **Compartir > Descargar listado del mes** genera la programación del mes visible con columnas
  separadas para personal de nómina y contratistas.
- **Compartir > Descargar listado de pendientes** genera un CSV independiente
  compatible con Excel; las actividades sin fecha no entran en el listado mensual.
- **Compartir > Descargar imagen del día** pide una fecha y genera sólo las
  actividades visibles de ese día, respetando la búsqueda y los filtros activos.
- **Filtros** combina varias ciudades, clientes, sedes, responsables, servicios
  y estados; Cliente, Sede y Responsable cuentan con un buscador temporal de
  opciones dentro del diálogo. **PNG** descarga exactamente esa vista.
- **Plantilla** e **Importar programación** permiten una carga masiva Excel con
  validación previa, columna opcional `Bandeja`, detección de duplicados y una
  sola operación deshacible.

## Persistencia cloud y copias de seguridad

El proyecto Supabase `toxeasjfwxbniuuwfimz` es compartido por los canales stable
y beta: los builds de GitHub Pages apuntan a él. Su nombre en Supabase,
`calendario-hvac-siys-dev`, es un nombre heredado y no indica un entorno
separado de desarrollo. La migración se aplica con:

```powershell
npx supabase link --project-ref toxeasjfwxbniuuwfimz
npx supabase db push --linked
```

La aplicación publicada pide una cuenta de Supabase y guarda el documento JSON
en `public.calendar_documents`, protegido por RLS y asociado a un calendario y
a su membresía. La autenticación no convierte el calendario en un archivo
privado por usuario: antes de cargar información sensible deben revisarse las
políticas RLS y el alcance de las membresías del proyecto. Sólo se debe incluir
en el frontend la URL y la clave `publishable`; nunca la `service_role` ni la
contraseña de Postgres. El archivo local continúa usando IndexedDB y no necesita
autenticación.

El workflow de Pages necesita las variables de repositorio
`SIYS_SUPABASE_URL` y `SIYS_SUPABASE_PUBLISHABLE_KEY`. La URL de Auth ya permite
los canales estable y BETA de GitHub Pages. Si el VPS usa otro dominio, debe
añadirse como redirect URL en la configuración de Auth antes de publicar allí.

Cada cuenta Auth recibe un calendario lógico vacío por canal (stable y beta) al
crearse; el primer acceso inicializa su documento JSON sin modificar otros
cronogramas. Las cuentas existentes también se completan mediante una
migración idempotente. Para abrir un cronograma desde otro equipo, inicia
sesión con la cuenta correspondiente; los cronogramas de todos los propietarios
del canal se pueden seleccionar en modo de solo lectura. En el mismo origen,
la sesión se reutiliza entre stable y beta, pero los calendarios lógicos siguen
separados.

La lista se actualiza al recuperar el foco, volver a la pestaña, cada 30
segundos o al pulsar **Actualizar lista de cronogramas**. Después de aplicar una
migración, comprueba el estado con `npx supabase migration list --linked` y
`npx supabase db push --linked --dry-run`; ambos deben quedar alineados y el
segundo debe indicar que la base está actualizada.

## Persistencia local y copias de seguridad

El archivo local permanece únicamente en el navegador y equipo donde se usó.
Borrar los datos del navegador, cambiar de perfil o usar otro equipo no traslada
la programación local. El modo cloud no sustituye las copias JSON: permiten
recuperar una base local, revisar cambios y migrar datos entre entornos.

Use **Gestionar > Descargar copia del cronograma** regularmente y guárdela en
una carpeta sincronizada o protegida. La copia incluye el nombre del cronograma,
coordinador, revisión, versión y origen de exportación. **Recuperar una copia**
valida el archivo, advierte si su revisión es anterior o igual y conserva una
copia de recuperación local. Los respaldos creados con `v0.1.0` se migran
automáticamente.

Para trasladar un respaldo entre la interfaz y una CLI, use siempre el
procedimiento de [Operación de respaldos JSON](docs/OPERACION_RESPALDOS_JSON.md).
Como ejemplo, la carpeta canónica del equipo de coordinación es
`C:\Users\CoordServicio\OneDrive - Siys\cronogramas\Respaldo` (la ruta
depende del usuario de Windows de cada equipo). El respaldo
original no se sobrescribe: se descarga uno nuevo, se genera un archivo
modificado con nombre distinto y se verifica un respaldo final en el mismo
canal y perfil del navegador.

**Borrar y empezar de cero** descarga primero una copia y exige escribir
`REINICIAR`. La operación limpia el cronograma y su recuperación en ese
navegador, sin afectar otros perfiles u orígenes.

**Recuperar una copia del cronograma** reemplaza el documento completo.
**Combinar otra copia** combina catálogos, actividades, series y excepciones sin eliminar
registros ausentes. El registro con `updatedAt` más reciente gana; en empate se
conserva el actual y la vista previa informa el conflicto.

La sección **Datos locales del navegador** indica si el navegador concedió
persistencia al origen. Esta protección reduce el riesgo de liberación
automática por falta de espacio, pero no reemplaza los respaldos JSON.

En el modo local, sólo una pestaña puede editar a la vez. Las demás abren en
modo de lectura y pueden consultar, filtrar y exportar. **Tomar control**
transfiere la edición a la pestaña actual; si la pestaña editora se cierra o
deja de responder, otra recupera el control después de aproximadamente 15
segundos. En cloud no se usa este bloqueo entre pestañas: la escritura es
optimista y un cambio concurrente puede producir un conflicto de revisión que
requiere recargar y revisar antes de continuar.

## Nombre del cronograma y edición múltiple

**Configuración > Nombre del cronograma** permite asignar un nombre y coordinador. La
revisión aumenta con cada cambio operativo; navegar entre meses o aplicar
filtros no la incrementa.

Al seleccionar varias tarjetas se puede:

- moverlas conservando la distancia relativa o reunirlas en una fecha;
- cambiar el estado;
- reemplazar el servicio;
- reemplazar, agregar o quitar responsables;
- reemplazar o vaciar la ciudad;
- reemplazar, agregar o vaciar observaciones;
- eliminarlas con confirmación.

Las operaciones múltiples son atómicas: si alguna tarjeta quedaría inválida,
no cambia ninguna. La última operación se puede deshacer.

## Actualizar el catálogo

La Base Operativa se puede importar nuevamente cuando cambien clientes, sedes o
responsables. Antes de aplicar, la herramienta muestra los registros nuevos,
actualizados, sin cambios y ausentes. Los ausentes no se borran
automáticamente.

## Desarrollo y verificación

Requiere Node.js 20 o superior para reconstruir el entregable o usar la CLI:

```powershell
npm test
npm run build
npm run audit
npm run goal:check
```

`npm run build` exige `SIYS_SUPABASE_URL` y `SIYS_SUPABASE_PUBLISHABLE_KEY`; sin
ellas falla para no sobrescribir `dist/`. Para una compilación local sin nube
use `npm run build -- --allow-no-cloud` (escribe en `dist-nocloud/`); detalles
en [Build y release](docs/BUILD_RELEASE.md).

La matriz y la ruta e2e de la CLI están documentadas en
[Pruebas CLI](docs/PRUEBAS_CLI.md).

El HTML incorpora localmente SheetJS Community Edition 0.20.3 para leer
archivos Excel. Su licencia y aviso se encuentran en `apps/web/vendor/` y
también están incluidos dentro del HTML generado. La librería se evalúa sólo la
primera vez que se importa o se descarga una plantilla Excel (no al arrancar) y
no requiere red.

Documentación:

- [Mapa de documentación por audiencia](docs/README.md)
- [Arquitectura de productos: Web / CLI / shared / backend](docs/ARQUITECTURA_PRODUCTOS.md)
- [Arquitectura y fases de refactorización](docs/ARQUITECTURA.md)
- [Manual completo](docs/MANUAL_DE_USO.md)
- [Guía de Base Operativa](docs/BASE_OPERATIVA.md)
- [Criterios de diseño y promoción beta](docs/CRITERIOS_DE_DISENO.md)
- [Reglas de versionamiento](docs/VERSIONAMIENTO.md)
- [Guía de la CLI](docs/CLI.md)
- [Contrato compartido](docs/CONTRATO_CALENDARIO.md)
- [Pruebas CLI](docs/PRUEBAS_CLI.md)
- [Operación de respaldos JSON](docs/OPERACION_RESPALDOS_JSON.md)
- [Historial de cambios](CHANGELOG.md)
- [Distribución y GitHub Pages](docs/DISTRIBUCION.md)
- [Referencias de diseño](docs/design/README.md)
