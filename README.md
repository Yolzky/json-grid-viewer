# JSON Grid Viewer

Visualizador ligero de JSON a tablas, desarrollado con HTML, CSS y JavaScript sin dependencias.

## Uso

Abre `index.html` en un navegador moderno. Pega o escribe JSON en el panel izquierdo y pulsa **Construir tabla**. El análisis se ejecuta en un Web Worker para que el editor siga respondiendo y puede detenerse en cualquier momento con el botón **Detener**.

Los datos grandes se muestran en páginas de 200 elementos. Los objetos y arreglos aparecen plegados y su contenido solo se solicita al abrirlos, evitando crear una grilla masiva de golpe. Pueden abrirse o cerrarse individualmente y mediante los controles de expandir/contraer.

También puedes:

- Abrir un archivo `.json`.
- Formatear el documento.
- Ver colores de sintaxis en el editor y hacer clic en una fila para resaltar su ubicación en el JSON. Si editas el documento, vuelve a construir la tabla antes de seleccionar una fila.
- Restaurar los datos de ejemplo.
- Arrastrar el separador entre los paneles para cambiar su ancho. También puedes enfocarlo y usar las flechas del teclado.
- Desplazarte horizontal y verticalmente dentro de cada panel sin superar la pantalla.
- Usar la aplicación en pantallas móviles.
- Buscar con `Ctrl+F` dentro del editor o de la tabla según el panel que tenga el foco. Usa `Enter`/`Shift+Enter` para recorrer resultados y `Escape` para cerrar.
