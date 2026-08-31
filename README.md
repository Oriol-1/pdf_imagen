# Pliego

Aplicación web para convertir páginas de un PDF en imágenes PNG sin subir el documento a un servidor.

## Funciones

- Selección de todas las páginas, páginas pares, impares o páginas concretas.
- Intervalos escritos como `1, 3, 5-8`.
- Imagen vertical con las páginas seleccionadas en el orden original.
- Imágenes independientes descargadas en un archivo ZIP.
- Tres niveles de resolución.

## Desarrollo

```bash
npm install
npm run dev
```

Para generar la versión de producción:

```bash
npm run build
```
