# Política de seguridad

## Cómo comunicar una vulnerabilidad

Escribe a **info@secnorthlabs.eu** con el asunto «Vulnerabilidad». Si puedes,
incluye:

- la URL o el componente afectado (por ejemplo, `/api/contact`);
- qué has observado y los pasos para reproducirlo;
- el impacto que crees que tiene.

Por favor, **no abras una incidencia pública** en GitHub con los detalles de una
vulnerabilidad antes de que se haya corregido.

## Qué está dentro del alcance

El sitio `https://secnorthlabs.eu` y el código de este repositorio: las páginas
estáticas, las funciones de `site/netlify/functions/` (formulario de contacto,
calculadora y receptor de informes CSP) y el CI de `.github/`.

## Qué no hacer

- No accedas a datos de otras personas ni los conserves. Si encuentras datos
  personales o de clientes, para y avísanos.
- No hagas pruebas de denegación de servicio ni envíes volúmenes altos de
  peticiones al formulario: cada envío válido genera un correo real.
- No uses ingeniería social contra el equipo ni los proveedores.

## Qué no hay

No hay programa de recompensas. Reconoceremos tu aviso si lo deseas.

## Para quien mantiene el repositorio

- `site/public/.well-known/security.txt` **caduca** (campo `Expires`, máximo un año
  según RFC 9116). Renuévalo antes de esa fecha; una prueba del repositorio falla
  si ya ha caducado.
- Si se activa el reporte privado de vulnerabilidades de GitHub
  (Settings → Code security), añádelo aquí como canal preferente.
