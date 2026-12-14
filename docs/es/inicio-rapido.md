# Inicio rápido (cinco minutos)

NgLaunch diagnostica espacios de trabajo Angular y Nx a partir de manifiestos, lockfiles y
configuración. El análisis funciona sin conexión y sin instalar ni ejecutar el proyecto.
Omite rutas sensibles como `.env`. Revisa los informes antes de compartirlos.

Para comparar requisitos con hechos de tu compilación, consulta la [guía de observaciones opcionales](../guides/observations.md). NgLaunch no ejecuta las tareas ni acredita la procedencia de sus informes.

## 1. Instalar

Instala [Community desde npm](https://www.npmjs.com/package/@nglaunch/cli) con Node.js 22.12 o posterior.

```sh
npm install --global @nglaunch/cli
nglaunch --version
```

Si usas la versión 1.0.0, conserva el [aviso de licencia de Yarn](../../NOTICE-1.0.0.md) con esa copia.

### Opción para instalar sin conexión

Para crear un paquete que puedas instalar sin conexión, descarga [Community desde GitHub](https://github.com/NobleciasDaniel/nglaunch-community) y ejecuta estos comandos en la carpeta del proyecto con npm 10.

```sh
npm ci --ignore-scripts
npm run build
npm run smoke
npm install --global --offline --ignore-scripts ./release/nglaunch-cli-1.2.0.tgz
nglaunch --version
```

La instalación inicial de dependencias normalmente requiere conexión. El diagnóstico funciona sin conexión.

## 2. Analizar un workspace

```sh
cd ruta/a/tu/workspace
nglaunch doctor
```

Cada hallazgo indica severidad, id de regla (por ejemplo `NGL-D001`), la evidencia exacta
(archivo y puntero JSON o entrada del lockfile), cómo corregirlo, el nivel de confianza y una
huella estable. Usa `-v` para ver toda la evidencia.

## 3. Entender un hallazgo

```sh
nglaunch explain --rule NGL-D001
nglaunch dependencies --package rxjs     # por qué está instalado rxjs y quién lo requiere
```

## 4. Usarlo en CI

```sh
nglaunch doctor --fail-on high           # código de salida 1 si hay hallazgos high o critical
```

Códigos de salida: 0 correcto, 1 violación de política, 2 error de uso/configuración,
3 evidencia requerida incompleta, 4 error interno.

## 5. Conectarlo a tu agente de IA (MCP)

```sh
claude mcp add --transport stdio nglaunch -- nglaunch mcp --workspace "$PWD"
codex mcp add nglaunch -- nglaunch mcp --workspace "$PWD"
```

Configuración para Cursor y VS Code: [guides/mcp.md](../guides/mcp.md) (en inglés).
