---
title: "Biometría en el control de acceso: qué cambia con la nueva guía de la AEPD"
titleSeo: "Guía AEPD de biometría en control de acceso 2026"
subtitle: "La AEPD ya no dice «no»: dice «justifícalo». Qué exige en el ámbito laboral y qué revisar si usas huella o rostro."
description: "La AEPD publicó el 3 de diciembre de 2026 su nueva guía sobre biometría en el control de acceso físico. Resumimos qué cambia, qué exige para fichar con huella o rostro y qué revisar si ya usas estos sistemas."
descriptionSeo: "La AEPD publica su nueva guía de biometría en el control de acceso: qué exige para fichar con huella o rostro, la EIPD y qué revisar si ya la usas."
date: 2026-12-03T09:00:00.000Z
category: cumplimiento
tags: [aepd, biometria, rgpd, eipd, control-de-acceso, registro-de-jornada]
image: blog-guia-aepd-biometria-control-acceso
author: ISN Labs
draft: false
---

Fichar con la huella o entrar a la oficina con reconocimiento facial vuelve a ser posible en España, pero con condiciones. La Agencia Española de Protección de Datos (AEPD) publicó el 3 de diciembre de 2026 su **Guía sobre tratamientos de datos biométricos en sistemas de control de acceso físico**, que sustituye a la de 2023.

**En resumen:** la biometría deja de estar prácticamente descartada y pasa a ser una opción que el responsable debe **justificar, documentar y proteger**. La guía pide un juicio de necesidad por escrito, una base jurídica válida (convenio, norma con rango de ley o consentimiento explícito), una alternativa no biométrica real y una evaluación de impacto (EIPD) previa.

El mensaje de fondo cambia. En este artículo resumimos qué dice la guía, a quién afecta y qué conviene revisar si tu organización ya usa estos sistemas o se plantea implantarlos.

## Por qué hay una nueva guía de la AEPD sobre biometría

La guía anterior, de noviembre de 2023, trataba el control de presencia con biometría como un tratamiento de alto riesgo y dejaba muy poco margen para usarlo. La Audiencia Nacional anuló aquel documento en su Sentencia 367/2026, de 30 de junio, y la AEPD ha elaborado uno nuevo.

La nueva guía es un documento orientador, no una norma. Aun así, recoge los criterios con los que la Agencia valorará estos tratamientos, de modo que en la práctica marca el listón para empresas y administraciones. Según la nota de prensa de la AEPD, incorpora aportaciones de administraciones públicas, organizaciones empresariales y sindicales y asociaciones profesionales.

## El cambio de fondo: de «no» a «justifícalo»

Los datos biométricos usados para identificar a una persona siguen siendo una categoría especial de datos del artículo 9 del Reglamento General de Protección de Datos (RGPD). Eso no cambia. Lo que cambia es cómo se aplica el principio de necesidad.

Que exista una tarjeta o un código como alternativa ya no convierte automáticamente la biometría en innecesaria. El responsable tiene que comprobar si hay una opción menos intrusiva que cumpla la misma finalidad con una eficacia equivalente, y dejar esa comprobación por escrito. Es responsabilidad proactiva en sentido estricto: no basta con haberlo pensado, hay que poder demostrarlo.

### Identificación (1:N) y autenticación (1:1)

La guía distingue además dos tipos de sistema, que no se valoran igual:

- **Identificación (1:N):** la muestra se compara con todas las referencias almacenadas para averiguar quién es la persona.
- **Autenticación o verificación (1:1):** la muestra se compara con una sola referencia para confirmar que la persona es quien dice ser.

Cada sistema se valora según su finalidad, su diseño y sus garantías. La AEPD propone definir métricas sobre los objetivos del control de acceso, lo que ayuda a sostener con datos el juicio de idoneidad, necesidad y proporcionalidad.

## Biometría y registro de jornada: consentimiento y base jurídica

Aquí está la parte que más preguntas va a generar en recursos humanos.

### El consentimiento es posible, pero exigente

La guía admite el consentimiento explícito de la persona trabajadora (artículo 9.2.a del RGPD) siempre que sea realmente libre. Para eso tiene que existir una alternativa no biométrica «real, cierta y razonablemente accesible». No hace falta que sea idéntica: puede ser más lenta o menos cómoda. Lo que no puede es estar diseñada para que nadie la elija, ni suponer consecuencias negativas para quien rechace la biometría o retire su consentimiento más adelante.

### El registro de jornada no tiene habilitación legal propia

Registrar la jornada es una obligación legal, pero eso solo cubre la base jurídica general. Para tratar datos biométricos hace falta además una excepción del artículo 9. La guía señala que los artículos 20.3 y 34.9 del Estatuto de los Trabajadores y el 54.2 del Estatuto Básico del Empleado Público (TREBEP) no sirven para ello, porque no prevén el tratamiento de categorías especiales de datos.

En la práctica quedan dos vías:

1. Una norma con rango de ley o un convenio colectivo (o acuerdo equivalente en el sector público) que regule expresamente el tratamiento biométrico y sus garantías.
2. El consentimiento explícito, con las condiciones anteriores.

La guía trata también los casos de subcontratación, relevantes cuando el personal de una contrata accede a instalaciones del cliente con el sistema de este.

## EIPD obligatoria y riesgo ligado al diseño

La evaluación de impacto en protección de datos (EIPD) es obligatoria y debe hacerse antes de poner el sistema en marcha. En ella se documenta el triple juicio de idoneidad, necesidad y proporcionalidad. Si después de aplicar las medidas el riesgo sigue siendo alto, procede la consulta previa a la AEPD (artículo 36 del RGPD). Es el tipo de trabajo que cubre un servicio de [gobierno, riesgo y cumplimiento (GRC)](/soluciones/grc/).

Lo interesante para los equipos de seguridad es que la guía vincula el nivel de riesgo con decisiones concretas de arquitectura. El riesgo que cuenta es el residual, el que queda una vez aplicadas las medidas.

| Decisión de diseño | Menor riesgo | Mayor riesgo |
|---|---|---|
| Dónde se guardan las plantillas | En un dispositivo bajo control de la persona (tarjeta, móvil) | En una base de datos centralizada del responsable |
| Tipo de plantilla | Revocable y renovable | Reversible, vinculable o imposible de sustituir |
| Dónde se hace la comparación | En local | En remoto o sin supervisión |
| Alcance | Colectivo acotado | Tratamiento masivo o con terceros implicados |

Una contraseña filtrada se cambia. Una huella no. Por eso la revocabilidad de la plantilla y el lugar donde se almacena pesan tanto en la valoración.

La guía pide también que el sistema no capte datos de quien no está sujeto al control, por ejemplo con puntos de lectura señalizados y separados. Y advierte de que la inteligencia artificial amplía los riesgos, porque permite extraer de los datos biométricos inferencias que van más allá de la finalidad de acceso.

## Escenarios de brecha que hay que analizar en un sistema biométrico

Un lector biométrico es un sistema de información más, con su base de datos, sus comunicaciones y sus proveedores. La guía recomienda analizar, entre otros, estos escenarios de brecha:

- Filtración, pérdida o uso malicioso de las referencias biométricas.
- Intrusión en el sistema biométrico o manipulación de sus resultados.
- Interceptación de las comunicaciones entre el lector y el resto de sistemas.
- Ataques de denegación de servicio.
- Interrupción de servicios propios o de terceros de los que depende el sistema.

Los dos últimos tienen una consecuencia operativa directa: si el control de acceso cae, hay que seguir pudiendo entrar y fichar. La alternativa no biométrica que exige la guía por motivos de consentimiento sirve también como plan de continuidad.

La AEPD plantea además una revisión continua. Si aparecen brechas o vulnerabilidades en la tecnología que usas, la evaluación debe actualizarse. Para detectar y responder a esos incidentes hace falta monitorización continua, como la de un [centro de operaciones de seguridad (SOC)](/blog/que-es-un-soc-en-ciberseguridad/).

## Qué revisar si ya usas biometría: lista de comprobación

Si tu organización tiene lectores de huella, rostro o iris en accesos o fichaje, estas son las comprobaciones que recomendamos, por orden:

1. **Inventario.** Qué sistemas biométricos hay, quién los gestiona y si son de identificación (1:N) o de autenticación (1:1).
2. **Juicio de necesidad documentado.** Qué alternativas menos intrusivas se han valorado y por qué no ofrecen una eficacia equivalente.
3. **Base jurídica y excepción del artículo 9.** Convenio o norma que lo regule expresamente, o consentimiento explícito.
4. **Alternativa no biométrica.** Que exista, que funcione y que elegirla no penalice a nadie.
5. **EIPD previa y actualizada.** Con el riesgo residual valorado y, si sigue siendo alto, consulta previa a la AEPD.
6. **Arquitectura.** Dónde se almacenan las plantillas, si son revocables y si la comparación se hace en local.
7. **Brechas.** Escenarios analizados, medidas técnicas aplicadas y procedimiento de notificación probado.
8. **Proveedores.** Contratos de encargo de tratamiento con el fabricante o el mantenedor del sistema.

## Lo que queda abierto

Dos cuestiones siguen sin cerrarse. La primera es legislativa: la AEPD pide al legislador que establezca habilitaciones y garantías precisas para los sectores donde el consentimiento no basta. La segunda es europea: la propuesta Digital Omnibus de la Comisión incluye una excepción para la verificación biométrica cuando los datos permanecen bajo el control exclusivo de la persona. La Agencia la valora de forma favorable y ha anunciado que actualizará la guía si la reforma final cambia el marco. Hoy es una propuesta, no una norma en vigor.

## Preguntas frecuentes sobre la guía de la AEPD

### ¿Se puede fichar con huella o reconocimiento facial en España?

Sí, pero con condiciones. La biometría vuelve a ser una opción que el responsable debe justificar, documentar y proteger: juicio de necesidad por escrito, excepción del artículo 9 del RGPD, alternativa no biométrica y EIPD previa.

### ¿Es vinculante la guía de la AEPD?

No es una norma, es un documento orientador. Recoge los criterios con los que la Agencia valorará estos tratamientos, por lo que en la práctica marca el listón para empresas y administraciones.

### ¿Basta el consentimiento de la persona trabajadora?

Puede bastar, si es explícito (artículo 9.2.a del RGPD) y realmente libre. Para ello debe existir una alternativa no biométrica real, cierta y razonablemente accesible, y rechazar la biometría o retirar el consentimiento no puede tener consecuencias negativas.

### ¿Puede el Estatuto de los Trabajadores justificar la huella para el registro de jornada?

No. Según la guía, los artículos 20.3 y 34.9 del Estatuto de los Trabajadores y el 54.2 del TREBEP no sirven como excepción del artículo 9, porque no prevén el tratamiento de categorías especiales de datos. Quedan dos vías: una norma con rango de ley o un convenio colectivo, o el consentimiento explícito.

### ¿Es obligatoria la EIPD en un sistema biométrico de control de acceso?

Sí, y debe hacerse antes de poner el sistema en marcha. Si tras aplicar las medidas el riesgo residual sigue siendo alto, procede la consulta previa a la AEPD (artículo 36 del RGPD).

### ¿Qué diferencia hay entre identificación (1:N) y autenticación (1:1)?

En la identificación la muestra se compara con todas las referencias almacenadas para saber quién es la persona; en la autenticación se compara con una sola referencia para confirmar que es quien dice ser. La guía no los valora igual.

## Conclusión: biometría con análisis jurídico y técnico

La biometría en el control de acceso vuelve a ser viable, pero no es una decisión que pueda tomar solo quien compra el lector. Necesita un análisis jurídico (base legal, consentimiento, convenio) y uno técnico (arquitectura, plantillas, brechas) que se sostengan mutuamente. El cumplimiento sin operación es papel, y aquí se nota especialmente.

En ISN Labs trabajamos las dos partes con un mismo equipo: [GRC](/soluciones/grc/) para la EIPD y el juicio de necesidad, y [seguridad gestionada (MSSP)](/soluciones/mssp/) para el diseño y la protección del sistema. Si te preocupa cómo encaja tu control de acceso en la nueva guía, [contacta con nosotros](/contacto/) y lo revisamos contigo.

## Fuentes

- [Guía sobre tratamientos de datos biométricos en sistemas de control de acceso físico, AEPD, diciembre de 2026](https://www.aepd.es/guias/guia-tratamientos-datos-biometricos-control-acceso.pdf)
- [Nota de prensa de la AEPD, 3 de diciembre de 2026](https://www.aepd.es/prensa-y-comunicacion/notas-de-prensa/aepd-publica-nueva-guia-trataimento-datos-biometricos-controlar-acceso-instalaciones)
- [Nota de prensa de la AEPD sobre la guía de 2023, 23 de noviembre de 2023](https://www.aepd.es/prensa-y-comunicacion/notas-de-prensa/la-aepd-publica-una-guia-sobre-la-utilizacion-de-datos)
