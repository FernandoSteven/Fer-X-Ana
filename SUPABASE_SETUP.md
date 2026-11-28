# Conectar los recuerdos compartidos

El diario, las dedicatorias, la música, la galería y el cachorro compartido usan Supabase para guardar contenido entre dispositivos. La página necesita un proyecto Supabase antes de que estas funciones se activen en Vercel.

## 1. Crear el proyecto

1. Entra a [Supabase](https://supabase.com/) y crea una cuenta o inicia sesión.
2. Crea un proyecto nuevo y guarda la contraseña de la base de datos en un lugar seguro.
3. Espera a que el proyecto termine de prepararse.

## 2. Crear la tabla y el espacio para fotos

1. Abre **SQL Editor** en el panel de Supabase y crea una consulta nueva.
2. Copia y ejecuta todo el contenido de [`supabase/setup.sql`](supabase/setup.sql).
3. Confirma que la consulta termine sin errores. Crea o actualiza la tabla `memories` y el bucket `shared-memories`.

Si Supabase ya estaba conectado, ejecuta [`supabase/enable-public-dedications-edits.sql`](supabase/enable-public-dedications-edits.sql) para activar las dedicatorias con foto y los permisos de editar y borrar. También puedes volver a ejecutar `setup.sql`; actualiza las políticas y conserva los recuerdos guardados.

## 3. Conectar la página

1. En Supabase abre **Project Settings > API Keys**.
2. Copia la **Project URL** y la clave **publishable** que comienza con `sb_publishable_`.
3. En `config.js`, completa estos dos campos:

```js
window.APP_CONFIG = {
    supabaseUrl: "https://TU-PROYECTO.supabase.co",
    supabasePublishableKey: "sb_publishable_TU_CLAVE_PUBLICABLE"
};
```

4. Guarda y publica los cambios del repositorio GitHub conectado a Vercel. Vercel desplegará la página con la conexión configurada.

La clave `sb_publishable_` está pensada para usarse en la página. **Nunca** pegues una clave `sb_secret_`, `service_role` ni la contraseña de la base de datos en `config.js` o en el repositorio.

## Acceso público

- Cualquier visitante puede leer, agregar, editar y borrar registros del diario, poemas, canciones y elementos de la galería.
- Cualquier visitante puede cambiar el nombre, la ropa, las respuestas, la comida y los cuidados del cachorro compartido.
- Los visitantes pueden subir fotos JPEG para canciones y dedicatorias; la galería admite fotos y videos MP4, WebM y MOV de hasta 50 MB.
- Las fotos se reducen en el navegador y el bucket limita cada imagen a 1 MB.
- No hay cuentas, contraseña ni CAPTCHA: los permisos de escritura, edición y borrado son abiertos para todos, tal como se solicitó.
- Las fotos y videos de la galería quedan en almacenamiento público. Al borrar una publicación, la página también intenta borrar su archivo.

Los registros que quedaron en el almacenamiento local de un dispositivo no se copiarán automáticamente a la base de datos; seguirán en ese navegador. Las publicaciones nuevas sí se compartirán con todos cuando el proyecto esté conectado y desplegado.

## Activar la galería y el cachorro

Después de ejecutar setup.sql, abre otra consulta en Supabase SQL Editor y ejecuta completo el archivo supabase/add-gallery-and-pet.sql. Este paso crea la galería compartida, el bucket público para sus fotos y videos, y el cachorro compartido. Cualquier visitante puede agregar, editar y borrar recuerdos de la galería y cambiar los cuidados del cachorro.

El límite de los videos es 50 MB por archivo. Las fotos se optimizan antes de subirlas. Cada día aparecen cinco preguntas tomadas de más de 5,000 combinaciones. Cada pregunta admite dos respuestas con el nombre de quien responde, y al completarlas se agrega una porción de comida al cachorro.

## Activar el historial de respuestas del cachorro

Después de ejecutar supabase/add-gallery-and-pet.sql, ejecuta supabase/add-pet-answer-history.sql en Supabase SQL Editor. Para activar las cinco preguntas diarias y las dos respuestas de cada una, ejecuta luego supabase/expand-pet-daily-questions.sql. La página conserva las respuestas anteriores y las muestra en el historial; cada pregunta completada por ambos entrega una porción de comida, hasta cinco por día, pero el cachorro puede comer todas las porciones acumuladas sin límite de comidas diarias. Cada respuesta pide el nombre de quien respondió, pero el sitio no puede verificar la identidad sin cuentas.

Para activar el traje de estudioso en una base de datos existente, ejecuta supabase/add-pet-scholar-outfit.sql en Supabase SQL Editor. Para el botón de ejercicio diario y el peso sin límite máximo, ejecuta también supabase/add-pet-exercise-and-weight-range.sql. La mascota pierde un poquito de peso por cada ejercicio y solo puede ejercitarse una vez al día. Su globo cambia de frase cada cuatro horas entre 7,920 combinaciones cariñosas; al superar 20 kg o bajar de 3 kg, muestra una alerta amorosa, sin limitar su peso. Al comer o ejercitarse, se anima durante cinco segundos. Para habilitar Maid kawaii, pañuelito, orejitas de gato, smoking, berenjena, Pou y siete escenarios compartidos, ejecuta supabase/add-pet-outfits-and-scenes.sql. Cada atuendo y escenario se guarda para ambos.


## Jardín y casa virtual

Al terminar las migraciones de recuerdos, galería e historial del cachorro, ejecuta una vez `supabase/add-virtual-garden-house.sql` en Supabase SQL Editor. Activa las reacciones del diario, el jardín compartido, la casa virtual y el nuevo escenario de atardecer.

Para habilitar el riego compartido, ejecuta también `supabase/add-garden-watering.sql`. La programación independiente de las flores se activa con `supabase/add-independent-flower-watering.sql`, después de la migración de la tienda descrita abajo.

- Cada entrada nueva del diario planta una flor. La pala permite quitar una flor y restaurar la última retirada; también se plantan flores para entradas anteriores.
- Seleccionar una flor y pulsar **Mostrar mensaje** abre la entrada del diario que la hizo crecer. **Dar agua** riega las flores que lo están pidiendo.
- El jardín reproduce música ambiental suave cuando se toca su botón. Los botones tienen tres sonidos cortos, y su interruptor permite apagarlos en cada dispositivo.
- La casa incluye 35,840 combinaciones de decoración (35 objetos ilustrados, 16 estilos, 16 colores y 4 acabados), con categorías para recorrer la cocina, la sala, el dormitorio, el baño, el estudio, el comedor, el jardín y entretenimiento. Las habitaciones permiten guardar planes y comidas favoritas dentro del JSON compartido de `virtual_house.decorations`; no se necesita una columna nueva.
- El segundo piso abre al colocar 12 objetos en la planta baja; el tercero requiere 12 objetos en cada piso anterior. El contenido de la casa y el jardín es compartido.
- Cualquier visitante puede reaccionar a publicaciones del diario y cualquiera puede administrar las flores y la casa, con el acceso público que eligieron para el sitio.

### Tienda, monedas y decoración movible

Después de `supabase/add-shared-store.sql`, ejecuta `supabase/add-pet-store-expansion.sql` y luego `supabase/add-independent-flower-watering.sql` en Supabase SQL Editor. La tienda agrega seis trajes creativos, seis nuevos accesorios, cinco escenarios comprables y la cadena de corazón gratis. Incluye la cadena XO estilo The Weeknd y el collar SIX SEVEN. Cada flor recibe un horario aleatorio e independiente; varias pueden pedir agua a la vez y cada riego suma una moneda compartida. Los escenarios comprados se guardan con la mascota y se pueden volver a elegir desde la tienda. Una compra exitosa toca una melodía breve. El saldo y los artículos comprados se comparten entre visitantes.

En la casa, entren a una habitación y mantengan presionada una decoración para arrastrarla por el espacio; también pueden enfocarla y moverla con las flechas del teclado. Las posiciones quedan guardadas en `virtual_house.decorations`, por lo que no se requiere otra migración.
