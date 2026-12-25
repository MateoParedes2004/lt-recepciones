-- Títulos y descripciones de las 10 fotos de la galería: los productos y los
-- colores que se ven en cada una. El mismo archivo sirve para probar y para
-- producción.
--
-- Antes de correrlo, la base tiene que tener la columna "description":
--   en tu computadora se agrega con  npm run db:deploy
--   en producción la agrega Render cuando se publica esta versión
--
-- En DBeaver: abrir este archivo con la conexión elegida y ejecutar todo (Alt+X).
-- Al final muestra una fila por foto: tienen que ser 10. Si no sale ninguna, no
-- cambió nada: el archivo no se abrió como UTF-8 y los acentos irían rotos.
--
-- Se puede correr más de una vez, no pisa nada escrito a mano:
--   el título solo cambia si sigue siendo "Evento LT Recepciones" (o está vacío)
--   la descripción solo se completa si está vacía
-- Si la base no tiene ninguna de estas fotos (una de prueba vacía), las carga.
--
-- Todas quedan como "Todo tipo de eventos", que en la base es no tener tipo. La
-- primera versión de este archivo le ponía uno propio a dos fotos (la columna
-- tipo_viejo): si ya la corriste, esta se lo saca.

BEGIN;

WITH datos (orden, archivo, tipo_viejo, titulo, descripcion) AS (
  VALUES
  (1, 'v1771351939/lt_recepciones/gallery/ieikbrookanjk6kw3lww.png', NULL,
   'Mesa con servilletas rosas, copas verdes y posaplatos dorados',
   'Fiesta en salón con cubremantel blanco de encaje sobre mantel verde, servilletas de tela rosas, copas barrocas verdes y posaplatos dorados. Sillas Tiffany doradas con almohadón blanco y un centro de mesa alto con flores y caireles de cristal.'),
  (2, 'v1771351941/lt_recepciones/gallery/m5philwnhvrf3j6yd5jv.png', 'Cumpleaños de 15',
   'Mesa de 15 años con mantel azul y blanco y copas ámbar',
   'Cumpleaños de 15 con mantel azul y cubremantel blanco de encaje, posaplatos dorados, servilletas de tela color crema y copas barrocas ámbar con vasos de vidrio transparente. Cubiertos con mango de madera, sillas Tiffany doradas con almohadón blanco y centro de mesa con flores blancas.'),
  (3, 'v1771351943/lt_recepciones/gallery/cpyxv3cahz8z62bxqfwj.png', NULL,
   'Detalle de mesa con copas labradas y posaplatos de rattan',
   'Puesto de mesa con plato blanco de borde dorado sobre posaplato de rattan, servilleta de tela beige y juego de copas transparentes labradas. Mantel blanco de encaje, centro de mesa con rosas rosadas y flores blancas, y sillas Tiffany doradas de fondo.'),
  (4, 'v1771351944/lt_recepciones/gallery/rqtarvzztpqhddbt8ctn.png', NULL,
   'Salón con sillas Tiffany doradas y manteles blancos de encaje',
   'Salón montado con sillas Tiffany doradas con almohadón blanco y mesas cuadradas con mantel blanco de encaje sobre base beige. Posaplatos de rattan, servilletas beige, copas transparentes y centros de mesa con flores en tonos blanco y rosa.'),
  (5, 'v1771352132/lt_recepciones/gallery/jhjhy7kryr3j5ps55shh.jpg', NULL,
   'Carpa con luces cálidas, manteles de encaje y sillas de madera',
   'Evento nocturno en carpa con guirnaldas de luces cálidas. Mesas cuadradas con cubremantel blanco de encaje sobre mantel marrón, sillas de madera con almohadón beige, copas transparentes y centros de mesa con flores blancas en cajones de madera.'),
  (6, 'v1771352134/lt_recepciones/gallery/baj7xoq7uvfhtmijoewq.jpg', NULL,
   'Mesas en jardín con manteles de encaje y sillas de madera',
   'Montaje sobre césped con manteles blancos de encaje, servilletas de tela color crema dobladas en cono, platos blancos y copas transparentes. Sillas de madera plegables con almohadón beige y faroles de madera con flores como centro de mesa.'),
  (7, 'v1771352144/lt_recepciones/gallery/ax0eerffqbppnlsgwm4x.jpg', NULL,
   'Mesas al aire libre con copas ámbar y sillas de madera',
   'Evento en jardín con manteles blancos de encaje sobre base beige, servilletas beige, platos redondos blancos y posaplatos de rattan. Copas barrocas ámbar junto a copas de vino transparentes, sillas de madera con almohadón y centro de mesa rústico con flores blancas sobre una rodaja de madera.'),
  (8, 'v1771352147/lt_recepciones/gallery/xx6eihvgolsm7jqgb2td.jpg', NULL,
   'Mesa campestre con copas verdes y posaplatos de rattan',
   'Ambientación campestre con mantel color crudo y caminero de hojas verdes, servilletas verde oliva, copas barrocas verdes y platos redondos blancos sobre posaplatos de rattan. Cubiertos con mango de madera y sillas de madera, frente a una mesa temática con fardos de heno y ruedas de carreta.'),
  (9, 'v1785003064/lt_recepciones/gallery/q5w80mwhjq2rvvsjqyp7.jpg', 'Cumpleaños',
   'Mesa larga con caminero fucsia y copas violetas',
   'Mesa larga con mantel blanco, caminero y servilletas de tela fucsia, copas barrocas color violeta y copas transparentes. Platos blancos con relieve sobre posaplatos de rattan, cubiertos de acero inoxidable y sillas Tiffany doradas, con rosas, gerberas y florcitas blancas en frascos de vidrio.'),
  (10, 'v1785003103/lt_recepciones/gallery/yqbmqup7kgxdovyohhgi.jpg', NULL,
   'Mesa con mantel negro, servilletas fucsia y sillas Tiffany doradas',
   'Montaje de noche con mantel negro, servilletas de tela fucsia, platos blancos de borde dorado sobre posaplatos dorados y copas barrocas color violeta. Sillas Tiffany doradas con almohadón blanco y centro de mesa con claveles y velas flotantes.')
),
-- Leída con otra codificación, la eñe llega como dos letras.
fotos AS (
  SELECT * FROM datos WHERE length('ñ') = 1
),
completadas AS (
  UPDATE "GalleryImage" g
  SET "title"       = CASE WHEN COALESCE(g."title", '') IN ('', 'Evento LT Recepciones') THEN f.titulo ELSE g."title" END,
      "description" = COALESCE(g."description", f.descripcion),
      "eventType"   = NULLIF(g."eventType", f.tipo_viejo),
      "updatedAt"   = timezone('UTC', now())
  FROM fotos f
  WHERE g."imageUrl" = 'https://res.cloudinary.com/dssdylr3b/image/upload/' || f.archivo
  RETURNING g."id", 'completada' AS resultado, COALESCE(g."eventType", 'Todo tipo de eventos') AS tipo, g."title", g."description"
),
cargadas AS (
  INSERT INTO "GalleryImage" ("imageUrl", "title", "description", "updatedAt")
  SELECT 'https://res.cloudinary.com/dssdylr3b/image/upload/' || f.archivo, f.titulo, f.descripcion, timezone('UTC', now())
  FROM fotos f
  WHERE NOT EXISTS (
    SELECT 1 FROM "GalleryImage" g JOIN fotos x
      ON g."imageUrl" = 'https://res.cloudinary.com/dssdylr3b/image/upload/' || x.archivo
  )
  ORDER BY f.orden
  RETURNING "id", 'cargada' AS resultado, 'Todo tipo de eventos' AS tipo, "title", "description"
)
SELECT * FROM completadas
UNION ALL
SELECT * FROM cargadas
ORDER BY 1 DESC;

COMMIT;
