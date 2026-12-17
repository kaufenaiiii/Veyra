![Veyra – Edita sin complicaciones. Edición de vídeo para Windows.](docs/assets/veyra-banner-es.png)

<p align="center">
  <a href="README.md">English</a> · <a href="README.de.md">Deutsch</a> · <strong>Español</strong>
</p>

<p align="center">
  <a href="#descargar"><strong>Descargar</strong></a>
  &nbsp;·&nbsp;
  <a href="#qué-puede-hacer-veyra">Funciones</a>
  &nbsp;·&nbsp;
  <a href="#así-se-ve-veyra">Capturas</a>
  &nbsp;·&nbsp;
  <a href="#ejecutar-desde-el-código-fuente">Empezar</a>
  &nbsp;·&nbsp;
  <a href="https://github.com/kaufenaiiii/Veyra/issues/new/choose">Informar de un error</a>
  &nbsp;·&nbsp;
  <a href="CONTRIBUTING.md">Colaborar</a>
</p>

## Descargar

### **[⬇ Descargar Veyra](https://github.com/kaufenaiiii/Veyra/releases/download/v1.3.0/Veyra-Setup-1.3.0.exe)**

Versión 1.3.0 para Windows 10/11 (64 bits), 166 MB. Abre el archivo y sigue
los pasos; después Veyra aparecerá en el menú Inicio.

Windows muestra un aviso la primera vez porque Veyra no tiene firma digital:
**«Más información» → «Ejecutar de todas formas»**. Es una versión de prueba
temprana: cuenta con errores y haz copia de seguridad de los proyectos importantes.
[Todos los archivos, sumas de comprobación y fuentes](https://github.com/kaufenaiiii/Veyra/releases/tag/v1.3.0)

Veyra es un editor de vídeo para Windows. Corta grabaciones largas, monta
momentos destacados de tus partidas y dale estilo a tus clips con efectos,
transiciones y textos.

La interfaz está disponible en **español, inglés y alemán**. Veyra usa
automáticamente el idioma de Windows; puedes cambiarlo cuando quieras en
**Ajustes → Idioma**.

## Así se ve Veyra

![El editor de Veyra con biblioteca de medios, vista previa, ajustes del proyecto y línea de tiempo.](docs/assets/screenshots/veyra-editor-es.png)

*El editor con un proyecto de prueba vacío, listo para tus vídeos, música e imágenes.*

<table>
  <tr>
    <th>Pantalla de inicio</th>
    <th>Nuevo proyecto</th>
  </tr>
  <tr>
    <td width="56%" valign="top">
      <img src="docs/assets/screenshots/veyra-start-es.png" alt="Pantalla de inicio de Veyra con elección de formato y proyectos recientes." width="100%">
    </td>
    <td width="44%" valign="top">
      <img src="docs/assets/screenshots/veyra-new-project-es.png" alt="Crear un proyecto con nombre, ubicación, formato de imagen, resolución y fotogramas por segundo." width="100%">
    </td>
  </tr>
</table>

Capturas reales de Veyra **1.3.0**.
[Notas sobre las capturas](docs/assets/screenshots/README.md) (en alemán)

## Qué puede hacer Veyra

| Área | Funciones |
| --- | --- |
| **Edición** | Varias pistas de vídeo y audio, dividir, recortar, mover, imán y deshacer |
| **Imagen** | 28 efectos, encuadre, posición, opacidad y fotogramas clave animados |
| **Transiciones** | 28 transiciones con vista previa directamente en la biblioteca |
| **Texto y subtítulos** | Plantillas de texto, 10 animaciones de texto y subtítulos generados automáticamente |
| **Audio** | Formas de onda, medidor estéreo, volumen, aparición y desvanecimiento |
| **Velocidad y salida** | Cambios de velocidad y rampas, formato vertical y horizontal, exportación de vídeo |

Los datos se refieren a Veyra **1.3.0**.

## Ejecutar desde el código fuente

Necesitas **Windows x64**, **Git** y **Node.js con npm**.

```powershell
git clone https://github.com/kaufenaiiii/Veyra.git
Set-Location Veyra
npm.cmd ci
powershell -ExecutionPolicy Bypass -File scripts/get-ffmpeg.ps1
powershell -ExecutionPolicy Bypass -File scripts/get-whisper.ps1
npm.cmd run dev
```

Los dos scripts descargan FFmpeg y el motor de reconocimiento de voz y
comprueban sumas de verificación fijas. FFmpeg es una compilación ligera
propia que se genera a partir de [`scripts/ffmpeg-build`](scripts/ffmpeg-build)
en GitHub Actions. Los modelos adicionales para subtítulos y para quitar el
fondo se descargan dentro de Veyra cuando hacen falta.

<details>
<summary><strong>Compilación, pruebas y notas técnicas</strong></summary>

### Comprobar y compilar

```powershell
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
npm.cmd run licenses
```

Para la 1.3.0 se ejecutaron la comprobación de TypeScript y las 399 pruebas
en el PC de desarrollo. Para la 1.2.4 también se comprobó una instalación
limpia de las dependencias en una carpeta aparte. Todavía falta una prueba
en un segundo PC.

Hasta ahora las pruebas prácticas se hicieron con una tarjeta gráfica AMD
(Radeon RX 9060 XT). La codificación por hardware depende de la tarjeta
gráfica y del controlador. Veyra aún no se ha probado con gráficos NVIDIA o Intel.

### Traducciones

El texto en alemán es la clave de cada traducción. Los textos en inglés y
español están en [`src/shared/i18n`](src/shared/i18n).
`node scripts/i18n-check.cjs` muestra los textos que faltan o que ya no se
usan, y las pruebas fallan si falta una traducción.

### Instalador y versión sin instalación

`npm.cmd run dist:public` crea el instalador y el archivo ZIP sin instalación
en la carpeta `release`, tal como se publican en GitHub. La compilación se
detiene si una ruta local del proyecto acabara dentro del programa o si
FFmpeg no coincide con la compilación documentada.

Las fuentes completas del FFmpeg incluido y de la `ffmpeg.dll` de Electron
están en cada versión publicada. Los detalles están en
[Fuentes y comprobantes](docs/QUELLEN-UND-NACHWEISE.md) (en alemán).

El instalador y el programa no tienen firma digital. Por eso Windows
SmartScreen muestra un aviso la primera vez («Más información» →
«Ejecutar de todas formas»). Las sumas SHA-256 están en la versión publicada.

### Actualizaciones

Desde la 1.2.5, Veyra pregunta a GitHub poco después de iniciarse si hay una
versión más reciente. GitHub ve la dirección IP; no se envía nada más. Si hay
una versión nueva, aparece arriba a la derecha el botón «Actualizar». Un clic
descarga el instalador, lo comprueba con la suma SHA-256 que GitHub indica
para el archivo y lo instala al cerrar. En la versión sin instalación, el
botón abre la página de descarga. La búsqueda automática se puede desactivar
en Ajustes → Más; entonces «Buscar actualizaciones» en el menú solo pregunta
cuando tú quieras. `npm.cmd run dist` sigue creando una versión con una
carpeta de actualizaciones local para el desarrollo propio.

</details>

## Para orientarte rápido

| Acción | Cómo |
| --- | --- |
| Dividir clip | **S** |
| Deshacer | **Ctrl + Z** |
| Desplazarte por las pistas | **Rueda del ratón** |
| Zoom en el puntero | **Ctrl + rueda del ratón** |
| Mostrar otro tramo de tiempo | Arrastra la zona visible en la barra de vista general |

## Mejorarlo entre todos

**¿Has encontrado un error?** Usa la
[plantilla para informar de errores](https://github.com/kaufenaiiii/Veyra/issues/new/choose).
Ayudan la versión de Veyra, tu versión de Windows y los pasos con los que se
repite el problema. Puedes escribir en español, inglés o alemán.

**¿Quieres colaborar?** En [CONTRIBUTING.md](CONTRIBUTING.md) hay indicaciones
para desarrollar, probar y enviar cambios.

Comparte solo material que puedas publicar. Quita los datos personales de
capturas y registros.

## Licencia

El código propio de Veyra está bajo la **GNU GPL versión 3** con un
**permiso adicional específico para DirectML**.

[GPLv3](LICENSE) · [Permiso adicional para DirectML](LICENSE-DIRECTML-EXCEPTION.txt) ·
[Terceros y fuentes tipográficas](docs/LIZENZEN.md) (en alemán)

Los componentes de terceros conservan sus propias licencias.

Copyright © 2026 kaufenaiiii y otros colaboradores de Veyra.
